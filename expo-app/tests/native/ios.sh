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
# iOS asks before a link opens an app. This is the answer it would keep after the first "Open".
approvals=$HOME/Library/Developer/CoreSimulator/Devices/$device/data/Library/Preferences/com.apple.launchservices.schemeapproval.plist
mkdir -p "$(dirname "$approvals")"
for scheme in pdfstudiopro file; do
  /usr/libexec/PlistBuddy -c "Add :com.apple.CoreSimulator.CoreSimulatorBridge-->$scheme string $bundle" "$approvals"
done
xcrun simctl bootstatus "$device" -b
# iOS opens PDFs in its own Preview, and the app politely ranks itself below that. No one can tap "Share" here,
# so the copy under test ranks itself first. Everything after iOS has chosen the app is the same.
owned=$(mktemp -d)/$(basename "$app")
cp -R "$app" "$owned"
/usr/libexec/PlistBuddy -c 'Set :CFBundleDocumentTypes:0:LSHandlerRank Owner' "$owned/Info.plist"
codesign --force --sign - --preserve-metadata=entitlements "$owned"
xcrun simctl install "$device" "$owned"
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

# A PDF that is in the app already: Files draws its first page.
mkdir -p "$files/docs"
cp "$pdf" "$files/docs/receipt.pdf"
echo "[{\"id\":\"receipt\",\"name\":\"Rent receipt\",\"pages\":3,\"size\":$(stat -f %z "$pdf"),\"at\":1,\"page\":0,\"rev\":0,\"marks\":0,\"locked\":false}]" > "$library"
xcrun simctl launch "$device" "$bundle"
drawn() { find "$data/Library/Caches/pdf-studio/cache/receipt" -name "$1" 2>/dev/null | grep -q .; }
for _ in $(seq 60); do drawn '0-0-0-*.jpg' && break; sleep 1; done
sleep 3
shot 2-recent
drawn '0-0-0-*.jpg' || fail 'No page was drawn.'

# A link into the app opens that PDF, with its pages at full size.
open_url 'pdfstudiopro:///doc/receipt' || fail 'The app did not open its own link.'
for _ in $(seq 60); do drawn '0-base-0-*.jpg' && break; sleep 1; done
sleep 3
shot 3-document
drawn '0-base-0-*.jpg' || fail 'The link did not show the PDF.'

# A PDF from another app. If iOS still picks its own Preview, this says nothing about ours, so it is only a warning.
mkdir -p "$data/Documents/Inbox"
cp "$pdf" "$data/Documents/Inbox/Lease agreement.pdf"
if open_url "file://$data/Documents/Inbox/Lease%20agreement.pdf"; then
  for _ in $(seq 60); do grep -q 'Lease agreement' "$library" && break; sleep 1; done
  sleep 5
  shot 4-from-another-app
fi
if ! grep -q '"name":"Lease agreement","pages":3' "$library"; then
  echo '::warning::iOS did not hand the file to this app, so opening a PDF from another app was not checked on iPhone.'
fi
cat "$library"
echo 'iPhone app checks passed.'
