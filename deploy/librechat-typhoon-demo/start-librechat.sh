#!/bin/sh
set -eu

cd "$(dirname "$0")"
root="$PWD"
export LIMA_HOME="$root/runtime/lima"
limactl="${DEMO_LIMACTL:-limactl}"
if ! command -v "$limactl" >/dev/null 2>&1; then
    printf '%s\n' "Install Lima or set DEMO_LIMACTL to its executable." >&2
    exit 1
fi
export DEMO_LIMACTL="$limactl"
mkdir -p runtime
if ! mkdir runtime/librechat-start.lock 2>/dev/null; then
    printf '%s\n' "LibreChat startup is already running."
    exit 0
fi
trap 'rmdir runtime/librechat-start.lock' EXIT
image="$root/downloads/alpine-3.24.4-aarch64-cloudinit-r0.qcow2"
checksum=a30a4f096adcdc193f27f15b3b6f3e84ec42aa1bc2b98042baa36f48bd9ae9b3175b4f18b8825992eea18304ed90e92d25f74fa6584d4267a4f5bcf8d6defb0d
vm="${DEMO_VM:-ar}"

if [ ! -f "$LIMA_HOME/$vm/lima.yaml" ]; then
    printf '%s  %s\n' "$checksum" "$image" | shasum -a 512 -c
    cat > runtime/alpine-local.yaml <<EOF
vmType: vz
images:
  - location: "$image"
    arch: aarch64
    digest: "sha512:$checksum"
mounts: []
cpus: 2
memory: 3GiB
disk: 16GiB
containerd:
  system: false
  user: false
EOF
    "$limactl" start --tty=false --name="$vm" runtime/alpine-local.yaml
else
    "$limactl" start --tty=false "$vm"
fi

"$limactl" shell --workdir / "$vm" sudo apk add --no-cache docker docker-cli-compose
"$limactl" shell --workdir / "$vm" sudo rc-service docker start
tar -cf - compose.yaml librechat.yaml .env.demo |
    "$limactl" shell --workdir / "$vm" sh -c 'umask 077; mkdir -p /tmp/kupas-demo; tar -xf - -C /tmp/kupas-demo; chmod 0644 /tmp/kupas-demo/librechat.yaml'
if [ -s downloads/images/librechat/manifest.json ] && [ -s downloads/images/store/manifest.json ]; then
    DEMO_VM="$vm" sh load-verified-images.sh
else
    "$limactl" shell --workdir /tmp/kupas-demo "$vm" sudo docker compose --env-file .env.demo up -d
fi
"$limactl" shell --workdir /tmp/kupas-demo "$vm" sudo docker compose --env-file .env.demo ps
