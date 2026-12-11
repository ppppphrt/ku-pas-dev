"""Start the verified model on the macOS host via the pinned llama.cpp build."""

import os
from hashlib import file_digest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / "downloads/typhoon2.5-qwen3-4b-q4_k_m.gguf"
EXPECTED = "b365302922688f3a3c9ac8e3c00ab97a152cac0cdbf4eb5a734ecb483ae3e511"
with MODEL.open("rb") as source:
    if file_digest(source, "sha256").hexdigest() != EXPECTED:
        raise SystemExit("Incomplete or unverified model. Run download-model.py first.")
environment = dict(line.split("=", 1) for line in (ROOT / ".env.demo").read_text().splitlines())
runtime = ROOT / "runtime/llama-b13141/llama-server"
os.execve(runtime, [
    str(runtime), "--model", str(MODEL), "--alias", "typhoon-local",
    "--host", "127.0.0.1", "--port", "8189", "--ctx-size", "4096", "--parallel", "1",
    "--reasoning", "off",
], {**os.environ, "LLAMA_API_KEY": environment["LOCAL_TYPHOON_KEY"]})
