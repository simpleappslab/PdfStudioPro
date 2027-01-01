#!/usr/bin/env bash
# Checks the store build on a running emulator: it starts, opens a PDF from another app and keeps it.
# Usage: android.sh <app.apk> <file.pdf> <folder for screenshots>
set -euo pipefail
apk=$1 pdf=$2 out=$3
app=com.simpleappslab.pagebrisk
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

# The app lock, with a PIN on the emulator.
# What a screen reader finds on screen. Without "compressed", it would also list parts the app hides from it.
screen() { adb shell "rm -f /sdcard/screen.xml; uiautomator dump --compressed /sdcard/screen.xml > /dev/null 2>&1; cat /sdcard/screen.xml 2>/dev/null" || true; }
# A small picture of the screen, kept in the log.
small=$(cd "$(dirname "$0")/../.." && pwd)/node_modules/jimp-compact
picture() {
  shot "$1"
  node -e 'require(process.argv[1]).read(process.argv[2]).then(image => image.resize(360, -1).quality(60).writeAsync(process.argv[3]))' "$small" "$out/$1.png" "$out/$1.jpg" \
    && echo "screen $1: $(base64 -w0 "$out/$1.jpg")" || echo "No small picture of $1."
}
# Words at the start of something on screen.
seen() { for _ in $(seq 20); do grep -q "=\"$1" <<< "$(screen)" && return; sleep 1; done; return 1; }
lock_fail() {
  set +e
  echo "$1"
  picture failed
  grep -oE '(text|content-desc)="[^"]+"' <<< "$(screen)" || true
  adb logcat -b crash -d | tail -40
  adb logcat -b events -d | grep -E 'wm_(create|resume|pause|stop|finish|destroy|restart|set_resumed|focused|task)|am_(anr|crash|kill|proc_(start|died))|input_focus' | tail -60
  adb logcat -d | grep -E 'ActivityTaskManager|ActivityManager|ReactNativeJS|BiometricService|Lens' | tail -60
  exit 1
}
# Taps the middle of the part that has these words.
tap() {
  local now box
  for _ in $(seq 20); do now=$(screen); grep -q "=\"$1" <<< "$now" && break; now=; sleep 1; done
  [ "$now" ] || lock_fail "\"$1\" is not on screen."
  box=$(sed 's/></>\n</g' <<< "$now" | sed -n "/=\"$1/{p;q;}" | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  read -r left top right bottom <<< "$box"
  echo "Tapping $1 at $box in $(grep -o 'package="[^"]*"' <<< "$now" | head -1)"
  adb shell input tap $(((left + right) / 2)) $(((top + bottom) / 2))
}
pin() { seen "$1" || lock_fail "The phone did not ask \"$1\"."; sleep 2; adb shell input text 1234; adb shell input keyevent ENTER; }
saved_lock() { for _ in $(seq 20); do grep -q "\"lock\":$1" <<< "$(adb shell "cat $data/files/pdf-studio/settings.json 2>/dev/null")" && return; sleep 1; done; lock_fail "The lock setting is not $1."; }
adb shell locksettings set-pin 1234
adb shell am force-stop "$app"
adb shell am start -W -n "$app/.MainActivity"
tap Settings
tap 'Signing and lock'
tap 'Lock the app'
pin 'Lock your PDFs'
saved_lock true

# The list of open apps, as a small picture in the log: it must not show the pages. Opened straight from the app, Android
# shows the app itself there and not its kept picture, so this goes to the home screen first.
adb shell input keyevent HOME
sleep 3
adb shell input keyevent APP_SWITCH
sleep 4
picture 3-open-apps

# Coming back asks again. "Back" leaves it locked, and nothing underneath can be read.
adb shell input keyevent HOME
sleep 3
adb shell am start -W -n "$app/.MainActivity"
seen 'Open your PDFs' || lock_fail 'The app did not ask when it came back.'
# The first "Back" may only close the keyboard of Android's question.
for _ in 1 2 3; do adb shell input keyevent BACK; sleep 3; ! grep -q 'Your files are locked' <<< "$(screen)" || break; done
seen 'Your files are locked' || lock_fail 'The app is not locked.'
! grep -qE 'Lease agreement|Lock the app|Signatures, app lock' <<< "$(screen)" || lock_fail 'Parts of the app can be read while it is locked.'
tap Unlock
pin 'Open your PDFs'
seen 'Lock the app' || lock_fail 'The PIN did not open the app.'

# So does starting it fresh, and a PDF from another app waits behind the lock.
adb shell am force-stop "$app"
adb shell su shell am start -W -a android.intent.action.VIEW -t application/pdf -d "content://media/external/file/$id" --grant-read-uri-permission "$app"
seen 'Open your PDFs' || lock_fail 'The app did not ask when it started.'
! grep -q 'Page 1 of 3' <<< "$(screen)" || lock_fail 'The PDF can be read while the app is locked.'
pin 'Open your PDFs'
seen 'Page 1 of 3' || lock_fail 'The PDF did not open after the PIN.'

# A phone that no longer has a PIN cannot ask for it, so the lock turns itself off.
adb shell locksettings clear --old 1234
adb shell am force-stop "$app"
adb shell am start -W -n "$app/.MainActivity"
saved_lock false
seen 'Lease agreement' || lock_fail 'The files are out of reach without a PIN.'
echo 'App lock checks passed.'

# The camera: after "Don't allow", Scan asks again. Once Android lets no app ask any more, it leads to the settings.
adb shell pm clear-permission-flags "$app" android.permission.CAMERA user-set user-fixed || true
tap 'Scan"'
tap 'Don.t allow"'
seen 'Use the camera' || lock_fail 'Scan does not explain why it needs the camera.'
tap 'Close scanner'
tap 'Scan"'
tap 'Don.t allow'
seen 'Open phone settings' || lock_fail 'Scan does not lead to the settings when it may not ask.'
tap 'Open phone settings'
sleep 3
adb shell pm grant "$app" android.permission.CAMERA
adb shell am start -W -n "$app/.MainActivity"
for _ in $(seq 20); do now=$(screen); grep -q "package=\"$app\"" <<< "$now" && ! grep -q 'Open phone settings' <<< "$now" && break; now=; sleep 1; done
[ "$now" ] || lock_fail 'Scan did not notice that the camera was turned on.'
picture 4-scan
echo 'Camera checks passed.'
echo 'Android app checks passed.'
