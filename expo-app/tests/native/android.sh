#!/usr/bin/env bash
# Checks the store build on a running emulator: it starts, opens a PDF from another app and keeps it.
# Usage: android.sh <app.apk> <file.pdf> <folder for screenshots>
set -euo pipefail
apk=$1 pdf=$2 out=$3
app=com.simpleappslab.pdfstudiopro.app
mkdir -p "$out"
shot() { adb exec-out screencap -p > "$out/$1.png"; }
# A slow emulator's own launcher can stop responding, and its dialog would cover the app.
adb shell settings put global hide_error_dialogs 1
adb root && adb wait-for-device
adb install -r "$apk"
adb shell dumpsys package "$app" | grep -q 'android.permission.CAMERA' || { echo 'The scanner has no camera permission.'; exit 1; }
if adb shell dumpsys package "$app" | sed -n '/requested permissions/,/install permissions/p' | grep -E 'SYSTEM_ALERT_WINDOW|RECORD_AUDIO|EXTERNAL_STORAGE'; then echo 'The app asks for a permission it does not need.'; exit 1; fi

adb logcat -c
adb shell am start -W -n "$app/.MainActivity"
sleep 15
shot 1-files

for _ in $(seq 60); do adb push "$pdf" '/sdcard/Download/Lease agreement.pdf' && break; sleep 1; done
adb shell content call --uri content://media --method scan_volume --arg external_primary
id=$(adb shell "content query --uri content://media/external/file --projection _id --where \"_display_name='Lease agreement.pdf'\"" | sed -n 's/.*_id=\([0-9]*\).*/\1/p' | head -1)
# Android lets no app read a file on root's word, so the file is handed over as the ordinary shell user.
adb shell su shell am start -W -a android.intent.action.VIEW -t application/pdf -d "content://media/external/file/$id" --grant-read-uri-permission "$app"
data=/data/data/$app
for _ in $(seq 60); do adb shell "cat $data/files/pdf-studio/library.json 2>/dev/null" | grep -q '"pages":3' && break; sleep 1; done
sleep 6
shot 2-document
adb shell uiautomator dump /sdcard/screen.xml
words=$(adb shell cat /sdcard/screen.xml | grep -o 'text="[^"]\+"' || true)
library=$(adb shell "cat $data/files/pdf-studio/library.json" || true)
files=$(adb shell "ls -lR $data/cache/pdf-studio" || true)
printf '%s\n' "On screen: $words" "Library: $library" "Cache: $files"
fail() {
  echo "$1"
  adb logcat -d -t 6000 | grep -iE "ReactNative|expo|chromium|AndroidRuntime|UriGrants|$app" | tail -120 || true
  exit 1
}
grep -q '"name":"Lease agreement".*"pages":3' <<< "$library" || fail 'The PDF was not added.'
grep -q 'Page 1 of 3' <<< "$words" || fail 'The PDF is not on screen.'
# Its first page was drawn, and the picture is in the cache.
grep -q '\.jpg' <<< "$files" || fail 'No page was drawn.'
adb shell pidof "$app"
echo 'Android app checks passed.'
