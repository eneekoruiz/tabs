#!/bin/sh
# Prepara lo que usa la app para quitar la voz (assets/voice):
#   sh scripts/voice/build.sh spleeter_vocals.onnx
# La red está en huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems. Hacen falta clang con wasm32,
# wasm-ld y un Python con numpy y onnx (PYTHON=…). Sin argumento solo se compila el codificador MP3.
set -e
cd "$(dirname "$0")/../.."
FLAGS="--target=wasm32 -O3 -msimd128 -nostdlib -Wall -Wextra -Wl,--no-entry -Wl,--strip-all"
mkdir -p assets/voice

if [ -n "$1" ]; then
  SIZES=$("${PYTHON:-python3}" -I scripts/voice/weights.py "$1" assets/voice/voice.bin)
  clang $FLAGS -ffast-math -fno-builtin $SIZES -Wl,-z,stack-size=65536 -o assets/voice/voice.wasm scripts/voice/voice.c
fi

SHINE=$(mktemp -d)
trap 'rm -rf "$SHINE"' EXIT
tar xzf scripts/voice/shine.tar.gz -C "$SHINE"
# Sin -fno-builtin, el compilador podría convertir memset en una llamada a sí misma.
clang --target=wasm32 -O3 -msimd128 -Wall -Wextra -fno-builtin -Iscripts/voice/libc -c -o "$SHINE/libc.o" scripts/voice/libc/libc.c
clang $FLAGS -w -fsigned-char -DSHINE_NO_ENVIRONMENT -Iscripts/voice/libc -I"$SHINE/shine/src/lib" -Wl,-z,stack-size=262144 \
  -o assets/voice/mp3.wasm scripts/voice/mp3.c "$SHINE/libc.o" "$SHINE"/shine/src/lib/*.c
ls -l assets/voice
