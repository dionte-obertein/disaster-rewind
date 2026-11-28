#!/usr/bin/env bash
# Installs everything the pipeline needs on a fresh machine. Safe to re-run.
set -e
cd "$(dirname "$0")/.."
pip install --break-system-packages -q kokoro-onnx soundfile scipy playwright numpy 2>/dev/null || pip install -q kokoro-onnx soundfile scipy playwright numpy
[ -d node_modules/three ] || npm install --silent
mkdir -p models
[ -s models/kokoro-v1.0.onnx ] || curl -sSL -o models/kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
[ -s models/voices-v1.0.bin ] || curl -sSL -o models/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
if [ ! -x /usr/bin/google-chrome ] && [ ! -x /usr/bin/chromium ]; then python3 -m playwright install --with-deps chromium; fi
command -v ffmpeg >/dev/null || (apt-get update -qq && apt-get install -y -qq ffmpeg)
echo "setup ok"
