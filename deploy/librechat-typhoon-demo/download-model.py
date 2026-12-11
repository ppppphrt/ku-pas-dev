"""Fetch and verify official Typhoon GGUF using resumable byte-range chunks."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from argparse import ArgumentParser
from hashlib import file_digest
from pathlib import Path
from shutil import copyfileobj
from subprocess import DEVNULL, run
from time import time_ns

BLOCK = 8 * 1024 * 1024
DIRECTORY = Path(__file__).with_name("downloads")
ASSETS = {
    "typhoon": (
        "typhoon2.5-qwen3-4b-q4_k_m.gguf",
        "https://huggingface.co/typhoon-ai/typhoon2.5-qwen3-4b-gguf/resolve/main/",
        2497276128, "sha256",
        "b365302922688f3a3c9ac8e3c00ab97a152cac0cdbf4eb5a734ecb483ae3e511",
        "gguf-parts",
    ),
    "alpine": (
        "alpine-3.24.4-aarch64-cloudinit-r0.qcow2",
        "https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/",
        192020480, "sha512",
        "a30a4f096adcdc193f27f15b3b6f3e84ec42aa1bc2b98042baa36f48bd9ae9b3175b4f18b8825992eea18304ed90e92d25f74fa6584d4267a4f5bcf8d6defb0d",
        "alpine-parts",
    ),
}


def fetch(start, existing_bytes):
    size = min(BLOCK, SIZE - start)
    part = PARTS / str(start)
    if part.exists() and part.stat().st_size == size:
        return part
    if start + size <= existing_bytes:
        with TARGET.open("rb") as model:
            model.seek(start)
            part.write_bytes(model.read(size))
        return part
    segment = part.with_suffix(".segment")
    headers = part.with_suffix(".headers")
    for _ in range(10):
        offset = part.stat().st_size if part.exists() else 0
        if offset == size:
            return part
        remaining = size - offset
        if remaining < 0:
            raise OSError(f"Invalid chunk at byte {start}")
        run([
            "curl", "-fLsS", "--connect-timeout", "12", "--max-time", "85",
            "--range", f"{start + offset}-{start + size - 1}", "--max-filesize", str(remaining),
            "--dump-header", str(headers), "--output", str(segment),
            URL + f"?download=true&offset={start + offset}&nonce={time_ns()}",
        ], stderr=DEVNULL, check=False)
        expected_range = f"content-range: bytes {start + offset}-{start + size - 1}/{SIZE}"
        if (
            headers.exists() and segment.exists() and 0 < segment.stat().st_size <= remaining
            and expected_range in headers.read_text(encoding="latin-1").lower()
        ):
            with segment.open("rb") as source, part.open("ab") as destination:
                copyfileobj(source, destination)
        segment.unlink(missing_ok=True)
        headers.unlink(missing_ok=True)
        if part.exists() and part.stat().st_size == size:
            return part
    raise OSError(f"Download failed at byte {start}. Retry to keep verified-size chunks.")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("asset", choices=ASSETS, nargs="?", default="typhoon")
    parser.add_argument("--workers", type=int, default=12)
    args = parser.parse_args()
    if not 1 <= args.workers <= 24:
        parser.error("--workers must be between 1 and 24")
    name, origin, SIZE, algorithm, expected, part_directory = ASSETS[args.asset]
    URL = origin + name
    TARGET = DIRECTORY / name
    PARTS = DIRECTORY / part_directory
    PARTS.mkdir(parents=True, exist_ok=True)
    starts = range(0, SIZE, BLOCK)
    existing_bytes = TARGET.stat().st_size if TARGET.exists() else 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        pending = [pool.submit(fetch, start, existing_bytes) for start in starts]
        failures = []
        for count, task in enumerate(as_completed(pending), 1):
            try:
                task.result()
            except OSError as error:
                failures.append(str(error))
            if count % 24 == 0:
                print(f"{count}/{len(starts)} parts", flush=True)
    if failures:
        raise SystemExit(f"{len(failures)} parts incomplete. {failures[0]}")
    temporary = TARGET.with_suffix(".verified")
    with temporary.open("wb") as output:
        for start in starts:
            with (PARTS / str(start)).open("rb") as source:
                copyfileobj(source, output)
    with temporary.open("rb") as model:
        if file_digest(model, algorithm).hexdigest() != expected:
            raise ValueError(f"{name} checksum did not match")
    temporary.replace(TARGET)
    print(f"Verified {SIZE} bytes with {algorithm}", flush=True)
