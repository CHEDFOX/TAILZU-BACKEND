#!/bin/bash
# Writes into $SNAP_DIR (status.txt, frames/<id>/), which train/engagement.py reads. One id and its Download_link per line:
#   SNAP_DIR=data/snap xargs -P 8 -L 1 bash -c 'train/fetch_snap.sh "$0" "$1"' < ids_and_links.txt
# one video: download; 8 frames spread through it; its length; its loudness (mean and peak) and how much of it is silent; delete it
id="$1"; url="$2"; d="${SNAP_DIR:?set SNAP_DIR}"
f="$d/tmp_$id.mp4"
code=$(curl -s --proto =https -o "$f" -w "%{http_code}" --max-time 40 "$url")
if [ "$code" != "200" ]; then rm -f "$f"; echo "$id dead" >> "$d/status.txt"; exit 0; fi
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f" 2>/dev/null)
if [ -z "$dur" ]; then rm -f "$f"; echo "$id bad" >> "$d/status.txt"; exit 0; fi
mkdir -p "$d/frames/$id"
for k in 0 1 2 3 4 5 6 7; do
  t=$(python3 -c "print($dur*(0.06+0.88*$k/7))")
  ffmpeg -v error -ss "$t" -i "$f" -frames:v 1 -vf "scale=224:224:force_original_aspect_ratio=increase,crop=224:224" "$d/frames/$id/f$k.jpg" -y
done
vol=$(ffmpeg -hide_banner -nostats -i "$f" -af volumedetect -vn -f null - 2>&1 | grep -E "mean_volume|max_volume" | awk '{print $5}' | tr '\n' ' ')
sil=$(ffmpeg -hide_banner -nostats -i "$f" -af silencedetect=n=-45dB:d=0.4 -vn -f null - 2>&1 | grep -o "silence_duration: [0-9.]*" | awk '{s+=$2} END {print s+0}')
rm -f "$f"
echo "$id ok $dur ${vol:-none none} $sil" >> "$d/status.txt"
