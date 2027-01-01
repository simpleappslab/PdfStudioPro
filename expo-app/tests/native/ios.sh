#!/usr/bin/env bash
# Checks the simulator build: it starts, opens a PDF from another app and keeps it.
# Usage: ios.sh <App.app> <file.pdf> <folder for screenshots>
set -euo pipefail
app=$1 pdf=$2 out=$3
bundle=com.simpleappslab.pdfstudiopro.app
mkdir -p "$out"
device=$(xcrun simctl list devices available -j | node -e '
  const {devices} = JSON.parse(require("fs").readFileSync(0));
  const phones = Object.keys(devices).filter(key => key.includes(".iOS-")).sort((a, b) => b.localeCompare(a, "en", {numeric: true})).flatMap(key => devices[key]).filter(device => device.name.startsWith("iPhone"));
  console.log(phones[0].udid);')
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" "$bundle"
sleep 15
xcrun simctl io "$device" screenshot "$out/1-files.png"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
mkdir -p "$data/Documents/Inbox"
cp "$pdf" "$data/Documents/Inbox/Lease agreement.pdf"
xcrun simctl openurl "$device" "file://$data/Documents/Inbox/Lease%20agreement.pdf"
library=$data/Documents/pdf-studio/library.json
for _ in $(seq 60); do grep -q '"pages":3' "$library" 2>/dev/null && break; sleep 1; done
sleep 6
xcrun simctl io "$device" screenshot "$out/2-document.png"
if ! grep -q '"name":"Lease agreement".*"pages":3' "$library"; then
  cat "$library" || true
  xcrun simctl spawn "$device" log show --last 3m --style compact --predicate 'process == "PDFStudioPro"' | grep -iE 'error|javascript|exception' | tail -60 || true
  exit 1
fi
cat "$library"
# The first page was drawn and its picture is in the cache.
find "$data/Library/Caches/pdf-studio" -name '*.jpg' | grep .
# A small copy in the log shows the screen without downloading anything.
sips -Z 700 -s format jpeg -s formatOptions 50 "$out/2-document.png" --out "$out/small.jpg" > /dev/null
echo "screen: $(base64 -i "$out/small.jpg")"
echo 'iPhone app checks passed.'
