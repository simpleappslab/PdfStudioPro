#!/usr/bin/env bash
# Checks the simulator build: it starts, reads a PDF it has, and opens one from another app.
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
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
files=$data/Documents/pdf-studio library=$data/Documents/pdf-studio/library.json
# A small copy in the log shows the screen without downloading anything.
shot() {
  xcrun simctl io "$device" screenshot "$out/$1.png"
  sips -Z 700 -s format jpeg -s formatOptions 50 "$out/$1.png" --out "$out/$1.jpg" > /dev/null
  echo "screen $1: $(base64 -i "$out/$1.jpg")"
}
# The simulator is slow to answer just after it has started.
open_url() {
  for _ in 1 2 3; do
    xcrun simctl openurl "$device" "$1" && return
    sleep 10
  done
  return 1
}
fail() {
  echo "$1"
  cat "$library" || true
  find "$data/Library/Caches/pdf-studio" "$data/Documents" -type f || true
  xcrun simctl spawn "$device" log show --last 5m --style compact --predicate 'process == "PDFStudioPro"' | grep -iE 'error|javascript|exception|linking' | tail -80 || true
  exit 1
}

xcrun simctl launch "$device" "$bundle"
sleep 15
shot 1-files
xcrun simctl terminate "$device" "$bundle"

# A PDF that is in the app already, opened by a link into the app.
mkdir -p "$files/docs"
cp "$pdf" "$files/docs/receipt.pdf"
echo "[{\"id\":\"receipt\",\"name\":\"Rent receipt\",\"pages\":3,\"size\":$(stat -f %z "$pdf"),\"at\":1,\"page\":0,\"rev\":0,\"marks\":0,\"locked\":false}]" > "$library"
open_url 'pdfstudiopro:///doc/receipt' || fail 'The app did not open its own link.'
pictures() { find "$data/Library/Caches/pdf-studio/cache/receipt" -name '*.jpg' 2>/dev/null | grep -q .; }
for _ in $(seq 60); do pictures && break; sleep 1; done
sleep 5
shot 2-document
pictures || fail 'No page was drawn.'

# A PDF from another app. Some simulators refuse to hand files over at all, which says nothing about the app.
mkdir -p "$data/Documents/Inbox"
cp "$pdf" "$data/Documents/Inbox/Lease agreement.pdf"
if open_url "file://$data/Documents/Inbox/Lease%20agreement.pdf"; then
  for _ in $(seq 60); do grep -q 'Lease agreement' "$library" && break; sleep 1; done
  sleep 5
  shot 3-from-another-app
  grep -q '"name":"Lease agreement","pages":3' "$library" || fail 'The PDF from another app was not added.'
else
  echo '::warning::This simulator did not hand over a file, so opening a PDF from another app was not checked on iPhone.'
fi
cat "$library"
echo 'iPhone app checks passed.'
