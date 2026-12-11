"""Run the packaged demo against the bundled catalog and no external services."""

import os
import sys
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory

from uvicorn import run


def main():
    prefixes = ("KU_", "KUEDU_", "LLM_", "CHAT_", "FEEDBACK_", "SEMANTIC_")
    external = {"DATABASE_URL", "POSTGRES_URL", "VERCEL", "VERCEL_ENV", "GE_DATA_PATH", "CATALOG_PATH"}
    for name in tuple(os.environ):
        if name.startswith(prefixes) or name in external:
            os.environ.pop(name)
    os.environ["CORS_ORIGINS"] = "http://127.0.0.1:5182"
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

    app = import_module("app").app
    chat_llm = import_module("chat_llm")

    with TemporaryDirectory(prefix="kupas-qa-") as directory:
        chat_llm.CONFIG_PATH = Path(directory) / "chat.local.toml"
        run(app, host="127.0.0.1", port=8209)


if __name__ == "__main__":
    main()
