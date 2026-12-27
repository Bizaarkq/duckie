#!/usr/bin/env bash
# Installs what Duckie needs to listen and talk, and one voice:
#   setup.sh [voice] [language] [filter]
# With no voice: one already here that speaks the language (en when not given),
# else its lightest. The first run downloads about 500 MB, more with a bigger
# voice: they go from 25 to 350 MB. With `filter`, also the 27 MB model that
# tells the owner's voice from others.
# Everything goes under ~/.local/share/duckie: remove that folder to uninstall.
set -euo pipefail

voice="${1:-}"
language="${2:-en}"
filter="${3:-}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
home="${DUCKIE_HOME:-$HOME/.local/share/duckie}"
release=https://github.com/k2-fsa/sherpa-onnx/releases/download

if [ -n "$voice" ] && ! [[ "$voice" =~ ^([a-z]{2,3}_[A-Z]{2}|supertonic|kokoro)-[A-Za-z0-9_-]+$ ]]; then
  echo "Not a voice name: $voice" >&2
  exit 1
fi

for tool in node npm curl tar bzip2 sha256sum arecord aplay; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool" >&2; exit 1; }
done

if [ -z "$voice" ]; then
  voice="$(node "$here/catalog.mjs" choose "$language")"
fi

mkdir -p "$home/models/voices" "$home/runtime"
work="$(mktemp -d "$home/download.XXXXXX")"
trap 'rm -rf "$work"' EXIT

fetch() { # url, file, sha256
  curl -fsSL --retry 3 -o "$2" "$1"
  echo "$3  $2" | sha256sum -c --quiet
}

unpack() { # url, folder, sha256
  fetch "$1" "$work/archive.tar.bz2" "$3"
  mkdir "$work/unpacked"
  tar -xjf "$work/archive.tar.bz2" -C "$work/unpacked" --strip-components=1
  # Moved whole, so a cut download never looks installed.
  mv "$work/unpacked" "$2"
  rm "$work/archive.tar.bz2"
}

if [ ! -d "$home/runtime/node_modules/sherpa-onnx-node" ]; then
  # 2.x dropped the phonemizer that Piper voices need.
  echo '{"private":true}' > "$home/runtime/package.json"
  npm install --prefix "$home/runtime" --ignore-scripts --no-audit --no-fund \
    --silent sherpa-onnx-node@1.13.8
fi

if [ ! -f "$home/models/silero_vad.onnx" ]; then
  fetch "$release/asr-models/silero_vad.onnx" "$work/vad.onnx" \
    9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6
  mv "$work/vad.onnx" "$home/models/silero_vad.onnx"
fi

if [ ! -d "$home/models/ears" ]; then
  unpack "$release/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2" \
    "$home/models/ears" \
    45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d
fi

if ! node "$here/catalog.mjs" installed | grep -qxF -- "$voice"; then
  found="$(node "$here/catalog.mjs" resolve "$voice")"
  read -r folder url sha <<< "$found"
  unpack "$url" "$home/models/voices/$folder" "$sha"
fi

speaker=wespeaker_en_voxceleb_resnet34_LM.onnx
if [ "$filter" = filter ] && [ ! -f "$home/models/$speaker" ]; then
  # The release name is spelled that way.
  fetch "$release/speaker-recongition-models/$speaker" "$work/speaker.onnx" \
    ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b
  mv "$work/speaker.onnx" "$home/models/$speaker"
fi

echo "Ready: $voice"
