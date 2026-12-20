#!/usr/bin/env bash
# Build the dependency-free ARM64 C runtime for the 53 KB en-hfc-26k cartridge.
#   zig cc (cross-compile from any host) or a native aarch64 gcc.
set -euo pipefail
cd "$(dirname "$0")"

if command -v zig >/dev/null 2>&1; then
  zig cc -target aarch64-linux-musl -O3 -static -s snt_tiny.c snt_tiny_cli.c -lm -o snt_tiny_aarch64
elif command -v aarch64-linux-gnu-gcc >/dev/null 2>&1; then
  aarch64-linux-gnu-gcc -O3 -static -s snt_tiny.c snt_tiny_cli.c -lm -o snt_tiny_aarch64
elif command -v gcc >/dev/null 2>&1 && [ "$(uname -m)" = "aarch64" ]; then
  gcc -O3 -static -s snt_tiny.c snt_tiny_cli.c -lm -o snt_tiny_aarch64
else
  echo "no aarch64 compiler found (need zig, aarch64-linux-gnu-gcc, or native aarch64 gcc)" >&2
  exit 1
fi

strip snt_tiny_aarch64 2>/dev/null || true
ls -lh snt_tiny_aarch64
