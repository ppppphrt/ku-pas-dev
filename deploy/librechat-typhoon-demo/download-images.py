"""Build a verified Docker-load archive from the pinned public OCI images."""

import argparse
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.client import IncompleteRead
from pathlib import Path
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).with_name("downloads") / "images"
REGISTRY = "https://ghcr.io"
IMAGES = {
    "librechat": (
        "librechat-ai/librechat", "v0.8.9",
        "sha256:4a3967a47031c1fdba8302a6a341be7671101e40b617f7934ba25aac69fcea2b",
    ),
    "store": (
        "ferretdb/ferretdb-eval", "2.7.0",
        "sha256:1bf47a449dd65839aabfc1a535d1370c98326f8a90de20437eda0aeb30bd8dd5",
    ),
}
CHUNK = 8 * 2**20
ACCEPT = "application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json"


class PublicRegistryRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, *args):
        redirected = super().redirect_request(request, *args)
        if redirected and redirected.host != request.host:
            redirected.remove_header("Authorization")
        return redirected


OPENER = build_opener(PublicRegistryRedirect())


def fetch(url, token=None, byte_range=None, timeout=25):
    headers = {"Accept": ACCEPT, "User-Agent": "ku-pas-local-demo"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if byte_range:
        headers["Range"] = f"bytes={byte_range[0]}-{byte_range[1]}"
    return OPENER.open(Request(url, headers=headers), timeout=timeout)


def verified(raw, digest):
    if "sha256:" + hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("OCI digest did not match")
    return json.loads(raw)


def load_image(image):
    repository, tag, digest = IMAGES[image]
    api = f"{REGISTRY}/v2/{repository}"
    with fetch(f"{REGISTRY}/token?service=ghcr.io&scope=repository:{repository}:pull") as response:
        token = json.load(response)["token"]
    with fetch(f"{api}/manifests/{digest}", token) as response:
        index = verified(response.read(), digest)
    arm = next(
        row["digest"] for row in index["manifests"]
        if row["platform"].get("architecture") == "arm64" and row["platform"].get("os") == "linux"
    )
    with fetch(f"{api}/manifests/{arm}", token) as response:
        manifest = verified(response.read(), arm)
    return api, token, repository + ":" + tag, manifest


def chunk(base, token, layer, root, start):
    digest, size = layer["digest"], layer["size"]
    limit = min(size, start + CHUNK)
    part = root / (digest[7:] + "." + str(start))
    for _ in range(10):
        offset = part.stat().st_size if part.exists() else 0
        if start + offset == limit:
            return part
        try:
            with fetch(f"{base}/blobs/{digest}", token, (start + offset, limit - 1)) as response:
                expected = f"bytes {start + offset}-{limit - 1}/{size}"
                if response.headers.get("Content-Range") != expected:
                    if start == 0 and offset == 0 and limit == size and response.headers.get("Content-Length") == str(size):
                        pass
                    else:
                        raise OSError("Registry returned a different range")
                remaining = limit - start - offset
                with part.open("ab") as out:
                    while remaining:
                        data = response.read(min(remaining, 128 * 1024))
                        if not data:
                            break
                        out.write(data)
                        remaining -= len(data)
        except (OSError, IncompleteRead):
            continue
    raise OSError(f"Incomplete OCI blob {digest[:19]} at byte {start}")


def assemble(layer, root):
    digest, size = layer["digest"], layer["size"]
    target = root / digest[7:]
    if target.exists() and target.stat().st_size == size:
        with target.open("rb") as existing:
            if "sha256:" + hashlib.file_digest(existing, "sha256").hexdigest() == digest:
                return target.name
    temporary = target.with_suffix(".partial")
    hasher = hashlib.sha256()
    with temporary.open("wb") as out:
        for start in range(0, size, CHUNK):
            data = (root / (target.name + "." + str(start))).read_bytes()
            hasher.update(data)
            out.write(data)
    if "sha256:" + hasher.hexdigest() != digest:
        raise ValueError(f"Incorrect OCI blob {digest[:19]}")
    temporary.replace(target)
    return target.name


def main(which, workers):
    api, token, tag, manifest = load_image(which)
    directory = ROOT / which
    directory.mkdir(parents=True, exist_ok=True)
    layers = manifest["layers"]
    files = {row["digest"]: row for row in [manifest["config"], *layers]}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        jobs = [
            pool.submit(chunk, api, token, item, directory, start)
            for item in files.values() for start in range(0, item["size"], CHUNK)
        ]
        failures = []
        for count, future in enumerate(as_completed(jobs), 1):
            try:
                future.result()
            except OSError as error:
                failures.append(str(error))
            if count % 12 == 0:
                print(which, count, "/", len(jobs), "chunks", flush=True)
        if failures:
            raise SystemExit(f"{which}: {len(failures)} incomplete chunks. {failures[0]}")
    paths = {digest: assemble(row, directory) for digest, row in files.items()}
    result = [{
        "RepoTags": [f"ghcr.io/{tag}"],
        "Config": paths[manifest["config"]["digest"]],
        "Layers": [paths[row["digest"]] for row in layers],
    }]
    (directory / "manifest.json").write_text(json.dumps(result))
    print(which, "verified", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", choices=IMAGES)
    parser.add_argument("--workers", type=int, default=12)
    args = parser.parse_args()
    main(args.image, args.workers)
