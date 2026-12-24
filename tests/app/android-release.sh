#!/usr/bin/env bash
# Checks that the app people download starts. It is the same app as the debug build, which android.mjs tests
# in full, but it cannot be inspected from outside. Usage: android-release.sh <unsigned.apk> <evidence folder>
set -euo pipefail
app=com.simpleappslab.pdfstudiopro
key=$(mktemp -d)/key.p12
keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass pdfstudiopro -alias app -keyalg RSA -keysize 2048 -validity 2 -dname CN=test
"$(dirname "$0")/../../mobile/sign-apk.sh" "$1" release-test.apk "$key"
# Another signature, so the debug app has to go first. That is why the published key must never change.
adb uninstall "$app"
# See android.mjs: web view 113 keeps a font from Google Play services open.
adb shell "echo '_ --disable-features=AndroidDownloadableFontsMatching' > /data/local/tmp/webview-command-line"
adb logcat -b all -c
adb install release-test.apk
adb shell am start -W -n "$app/.MainActivity"
sleep 6
# Google Play services updates itself in the background, and that must not close the app.
adb shell am force-stop com.google.android.gms
sleep 6
adb exec-out screencap -p > "$2/5-release.png"
if ! adb shell pidof "$app" || ! adb shell dumpsys window | grep mCurrentFocus | grep "$app"; then
  # Android keeps the reason for every exit.
  adb shell dumpsys activity exit-info "$app"
  adb logcat -d -b all | grep -E "$app|AndroidRuntime|FATAL|Killing" | tail -120
  exit 1
fi
echo "Android release build starts."
