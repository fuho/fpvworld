#!/usr/bin/env bash
# Fetch real-world CC-licensed idle + rev-up engine recordings from Wikimedia Commons
# (exact matching engine families for our 3 trucks!) and decode to 44.1 kHz mono WAV
# for spectral analysis & synth parameter fitting by tools/audio/fit_truck_audio.py.
# Reference clips live in tools/audio/refs/ (gitignored).
set -euo pipefail
mkdir -p tools/audio/refs

fetch_commons() {
  local name="$1"
  local file_title="$2"
  local out="tools/audio/refs/${name}.wav"
  if [ -f "$out" ]; then
    echo "[fetch] already have $out"
    return 0
  fi
  echo "[fetch] resolving Wikimedia Commons audio: $file_title ..."
  local encoded
  encoded=$(python3 -c "import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1]))" "$file_title")
  local url
  url=$(curl -sLA "FPVSimAudioTool/1.0 (https://github.com/fpvsim)" \
    "https://commons.wikimedia.org/w/api.php?action=query&titles=${encoded}&prop=imageinfo&iiprop=url&format=json" \
    | python3 -c "import sys,json; pages=json.load(sys.stdin)['query']['pages']; p=next(iter(pages.values())); print(p.get('imageinfo',[{}])[0].get('url',''))")
  if [ -z "$url" ]; then
    echo "[fetch] ERROR: could not resolve URL for $file_title" >&2
    return 1
  fi
  echo "[fetch] downloading $url -> $out"
  curl -sLA "FPVSimAudioTool/1.0 (https://github.com/fpvsim)" "$url" -o "tools/audio/refs/${name}.opus"
  ffmpeg -y -loglevel error -i "tools/audio/refs/${name}.opus" -ac 1 -ar 44100 "$out"
  rm -f "tools/audio/refs/${name}.opus"
}

# 1) 1979 Ford Bronco Dentside V8 (exact 70s Ford truck V8 idle + rev)
fetch_commons "ford_f350_460" "File:Ford Bronco (1979) - engine and exhaust sound (YouTube h49p3ivoHYI).opus"
# 2) Nissan 240SX 2.4L KA24 I4 (exact Nissan D21 Hardbody 2.4L engine family idle + rev)
fetch_commons "nissan_hardbody_24" "File:Nissan 240SX - engine and exhaust sound (YouTube AaN9Gc2NTvE).opus"
# 3) Chevrolet Tahoe 5.3L Vortec LS V8 (exact GMT800 GMC Sierra 1500 5.3L engine idle + rev)
fetch_commons "gmc_sierra_53" "File:Chevrolet Tahoe - engine and exhaust sound (YouTube FuORsRUyW30).opus"

echo "[fetch] All 3 real-world engine reference WAVs ready!"
ls -lh tools/audio/refs/*.wav
