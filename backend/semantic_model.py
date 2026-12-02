"""Pinned multilingual SBERT encoder shared by the indexer and the search API."""

import argparse
import hashlib
import os
import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
MODEL_REVISION = "e8f8c211226b894fcb81acc59f3b34ba3efd5f42"
MODEL_DIR = Path(__file__).parent / "models" / "sbert"
DIMENSION = 384
ASSETS = {
    "model.onnx": (
        "onnx/model_quint8_avx2.onnx",
        "98a01d88b7de996cdea58c32ca71208c09968d143798814b2ea09d3439dc334f",
    ),
    "tokenizer.json": (
        "tokenizer.json",
        "2c3387be76557bd40970cec13153b3bbf80407865484b209e655e5e4729076b8",
    ),
}


def file_checksum(path):
    sha = hashlib.sha256()
    with path.open("rb") as content:
        for block in iter(lambda: content.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def download_assets(directory=MODEL_DIR):
    directory.mkdir(parents=True, exist_ok=True)
    for name, (remote_path, checksum) in ASSETS.items():
        path = directory / name
        if path.is_file() and file_checksum(path) == checksum:
            continue
        url = f"https://huggingface.co/{MODEL_NAME}/resolve/{MODEL_REVISION}/{remote_path}?download=true"
        with NamedTemporaryFile(dir=directory, prefix=f".{name}.", delete=False) as target:
            temporary = Path(target.name)
        try:
            with urlopen(url, timeout=60) as source, temporary.open("wb") as output:
                shutil.copyfileobj(source, output)
            if file_checksum(temporary) != checksum:
                raise ValueError(f"Model checksum mismatch for {name}")
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


class SbertEncoder:
    def __init__(self, directory=MODEL_DIR, threads=2):
        import onnxruntime
        from tokenizers import Tokenizer

        if not all((directory / name).is_file() for name in ASSETS):
            raise FileNotFoundError("SBERT assets are missing")
        self.tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=128)
        self.tokenizer.enable_padding(pad_id=self.tokenizer.token_to_id("<pad>"), pad_token="<pad>")
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        self.session = onnxruntime.InferenceSession(
            str(directory / "model.onnx"), sess_options=options,
            providers=["CPUExecutionProvider"],
        )
        self.inputs = {value.name for value in self.session.get_inputs()}

    def encode(self, texts):
        import numpy as np

        tokens = self.tokenizer.encode_batch(texts)
        mask = np.asarray([row.attention_mask for row in tokens], dtype=np.int64)
        inputs = {
            "input_ids": np.asarray([row.ids for row in tokens], dtype=np.int64),
            "attention_mask": mask,
        }
        if "token_type_ids" in self.inputs:
            inputs["token_type_ids"] = np.asarray([row.type_ids for row in tokens], dtype=np.int64)
        hidden = self.session.run(["last_hidden_state"], inputs)[0]
        pooled = (hidden * mask[..., None].astype(np.float32)).sum(axis=1) / mask.sum(axis=1, keepdims=True)
        norms = np.linalg.norm(pooled, axis=1, keepdims=True)
        if pooled.shape != (len(texts), DIMENSION) or not np.all(np.isfinite(norms) & (norms > 0)):
            raise RuntimeError("SBERT returned invalid embeddings")
        return (pooled / norms).astype(np.float32)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--if-configured", action="store_true", help="Download only when pgvector search is enabled")
    args = parser.parse_args()
    configured = (
        bool(os.getenv("KU_SEMANTIC_INDEX_DSN"))
        or os.getenv("KU_SEMANTIC_ENABLED", "false").lower() == "true"
    )
    if configured or not args.if_configured:
        download_assets()
