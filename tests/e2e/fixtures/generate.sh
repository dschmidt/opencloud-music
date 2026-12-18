#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

cover=$(mktemp --suffix .jpg)
trap 'rm -f "$cover"' EXIT
ffmpeg -v error -y -f lavfi -i color=c=0x20434f:s=300x300 -frames:v 1 "$cover"

track() {
  ffmpeg -v error -y -f lavfi -i "sine=frequency=$3:duration=20:sample_rate=22050" -i "$cover" \
    -map 0:a -map 1:v -c:v copy -disposition:v attached_pic -ac 1 "${@:5}" \
    -metadata title="$2" -metadata track="$1" -metadata artist="Test Artist" \
    -metadata album_artist="Test Artist" -metadata album="Test Album" \
    -metadata genre="Test Genre" -metadata date=2026 "$4"
}

track 1 "First Tone" 220 01-first.mp3 -b:a 24k -id3v2_version 3
track 2 "Second Tone" 330 02-second.mp3 -b:a 24k -id3v2_version 3
track 3 "Third Tone" 440 03-third.flac -sample_fmt s16

# bare TITLE ARTIST ALBUM FILE [OPTIONS]: a song without track number, and
# without cover unless OPTIONS add it
bare() {
  ffmpeg -v error -y -f lavfi -i "sine=frequency=550:duration=5:sample_rate=22050" "${@:5}" -ac 1 -b:a 24k \
    -id3v2_version 3 -metadata title="$1" -metadata artist="$2" -metadata album="$3" "$4"
}

bare "No Cover" "Bare Artist" "Bare Album" bare-no-cover.mp3
bare "Also Bare" "Bare Artist" "Bare Album" bare-second.mp3
bare "Quoted Song" '"Weird Al" Tester' "Quoted Album" bare-quotes.mp3
bare "Star Song" "*Star" "Star Album" bare-star.mp3
bare "Plain Song" "Star" "Plain Album" bare-plain.mp3 \
  -i "$cover" -map 0:a -map 1:v -c:v copy -disposition:v attached_pic

# no song: it has no artist
ffmpeg -v error -y -f lavfi -i "sine=frequency=660:duration=5:sample_rate=22050" -ac 1 -b:a 24k \
  -id3v2_version 3 -metadata title="Voice Memo" -metadata album="Memos" recording.mp3
