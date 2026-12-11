#!/bin/sh
set -eu

cd "$(dirname "$0")"
export LIMA_HOME="$PWD/runtime/lima"
limactl="${DEMO_LIMACTL:-limactl}"
python="${PYTHON_BIN:-python3}"
vm="${DEMO_VM:-ar}"

for name in librechat store; do
    "$python" - "$name" <<'PY' |
from pathlib import Path
import json
import sys
import tarfile

root = Path("downloads/images") / sys.argv[1]
metadata = json.loads((root / "manifest.json").read_text())
members = dict.fromkeys(
    ["manifest.json", *(entry["Config"] for entry in metadata),
     *(layer for entry in metadata for layer in entry["Layers"])]
)
with tarfile.open(fileobj=sys.stdout.buffer, mode="w|") as archive:
    for member in members:
        archive.add(root / member, arcname=member)
PY
        "$limactl" shell --workdir / "$vm" sudo docker load
done

"$limactl" shell --workdir / "$vm" sh -c 'umask 077; cat > /tmp/kupas-demo/compose.cached.yaml' <<'YAML'
services:
  librechat:
    image: ghcr.io/librechat-ai/librechat:v0.8.9
    pull_policy: never
  store:
    image: ghcr.io/ferretdb/ferretdb-eval:2.7.0
    pull_policy: never
YAML
"$limactl" shell --workdir /tmp/kupas-demo "$vm" sudo docker compose \
    --env-file .env.demo -f compose.yaml -f compose.cached.yaml up -d
