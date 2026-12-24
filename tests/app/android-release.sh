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
adb install release-test.apk
adb logcat -c
adb shell am start -W -n "$app/.MainActivity"
sleep 12
adb exec-out screencap -p > "$2/5-release.png"
adb shell pidof "$app" || { adb logcat -d -t 400; exit 1; }
adb shell dumpsys window | grep mCurrentFocus | grep "$app"
echo "Android release build starts."
