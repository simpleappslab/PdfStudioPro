#!/usr/bin/env bash
# Checks the simulator app: opens a PDF, turns a page, saves it into the Files app and takes screenshots.
# Usage: tests/app/ios.sh <App.app> <folder for screenshots>
set -euo pipefail
app=$1 out=$2
here=$(cd "$(dirname "$0")" && pwd)
bundle=com.simpleappslab.pdfstudiopro
mkdir -p "$out"
out=$(cd "$out" && pwd)
node "$here/make-pdf.mjs" "$out/Lease agreement.pdf"
{
  printf 'void '
  sed '/^\/\//d' "$here/in-app.js"
  printf '.then(result => Capacitor.Plugins.Filesystem.writeFile({path: "test-result.json", directory: "DOCUMENTS", encoding: "utf8", data: JSON.stringify(result)}));\n'
} > "$out/script.js"
device=$(xcrun simctl list devices available -j | node -e '
  const {devices} = JSON.parse(require("fs").readFileSync(0));
  const phones = Object.keys(devices).filter(key => key.includes(".iOS-")).sort((a, b) => b.localeCompare(a, "en", {numeric: true})).flatMap(key => devices[key]).filter(device => device.name.startsWith("iPhone"));
  console.log(phones[0].udid);')
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" "$bundle"
sleep 12
xcrun simctl io "$device" screenshot "$out/1-home.png"
xcrun simctl terminate "$device" "$bundle"
SIMCTL_CHILD_PDFSTUDIO_OPEN="$out/Lease agreement.pdf" SIMCTL_CHILD_PDFSTUDIO_SCRIPT="$out/script.js" xcrun simctl launch "$device" "$bundle"
documents=$(xcrun simctl get_app_container "$device" "$bundle" data)/Documents
for _ in $(seq 60); do
  [ -f "$documents/test-result.json" ] && break
  sleep 1
done
xcrun simctl io "$device" screenshot "$out/2-document.png"
ls -l "$documents"
if ! grep -q '"ok":true' "$documents/test-result.json"; then
  xcrun simctl spawn "$device" log show --last 3m --style compact --predicate 'process == "App"' | grep -iE 'PDF Studio|Capacitor|JS Eval|\[error\]|\[log\]|⚡|exception' | tail -60 || true
fi
cat "$documents/test-result.json"
test -f "$documents/Lease agreement.pdf"
node -e '
  const assert = require("node:assert/strict");
  const result = JSON.parse(require("fs").readFileSync(process.argv[1]));
  assert.ok(result.ok, result.error);
  assert.equal(result.name, "Lease agreement.pdf");
  assert.equal(result.pages, 3);
  assert.equal(result.platform, "ios");
  assert.equal(result.frame.overflow, 0);
' "$documents/test-result.json"
echo "iPhone app checks passed."
