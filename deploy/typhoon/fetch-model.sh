#!/bin/sh
set -eu
cd "$(dirname "$0")"

filename=typhoon2.5-qwen3-4b-q4_k_m.gguf
digest=b365302922688f3a3c9ac8e3c00ab97a152cac0cdbf4eb5a734ecb483ae3e511
url="https://huggingface.co/typhoon-ai/typhoon2.5-qwen3-4b-gguf/resolve/main/$filename"
mkdir -p models
cd models

verify() {
    printf '%s  %s\n' "$digest" "$1" | sha256sum -c -
}

if [ -f "$filename" ]; then
    verify "$filename"
    exit
fi

partial="$filename.partial"
if [ ! -f "$partial" ] || [ "$(wc -c < "$partial" | tr -d ' ')" != 2497276128 ]; then
    curl --fail --location --retry 3 --connect-timeout 15 \
        --continue-at - --output "$partial" "$url"
fi
if ! verify "$partial"; then
    rm -f "$partial"
    exit 1
fi
mv "$partial" "$filename"
