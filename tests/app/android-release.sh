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
# Several fresh installs, because a fault at the start may not show every time. Android keeps the reason for
# every exit, so a failure says whether the app crashed or the phone closed it.
failed=0
for round in 1 2 3 4 5; do
  adb logcat -c
  adb install release-test.apk
  adb shell am start -W -n "$app/.MainActivity"
  sleep 12
  adb exec-out screencap -p > "$2/5-release-$round.png"
  if adb shell pidof "$app" && adb shell dumpsys window | grep mCurrentFocus | grep "$app"; then
    echo "Start $round: running"
  else
    failed=1
    echo "Start $round: NOT RUNNING"
    adb shell dumpsys activity exit-info "$app"
    adb logcat -d -b main,system,crash,events | grep -E "$app|AndroidRuntime|FATAL|lmkd|lowmemory|am_(kill|proc_died|crash|anr|proc_start|low_memory)|wm_(finish|destroy)|installd|PackageManager" | tail -120 || true
  fi
  adb uninstall "$app"
done
[ "$failed" = 0 ]
echo "Android release build starts."
