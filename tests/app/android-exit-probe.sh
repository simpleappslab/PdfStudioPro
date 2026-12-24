#!/usr/bin/env bash
# Temporary, see android-exit-probe.yml. Rounds 1-8 repeat the release test; 9 and 10 stop Google Play services on purpose.
set -uo pipefail
app=com.simpleappslab.pdfstudiopro
keytool -genkeypair -keystore probe.p12 -storetype PKCS12 -storepass pdfstudiopro -alias app -keyalg RSA -keysize 2048 -validity 2 -dname CN=test
mobile/sign-apk.sh "$1" probe.apk probe.p12
for round in 1 2 3 4 5 6 7 8 9 10; do
  adb uninstall "$app"
  adb logcat -b all -c
  adb install "--$2" probe.apk
  adb shell am start -W -n "$app/.MainActivity" | grep TotalTime
  first=$(adb shell pidof "$app")
  sleep 4
  [ "$round" -lt 9 ] || adb shell am force-stop com.google.android.gms
  sleep 8
  now=$(adb shell pidof "$app")
  if [ -n "$now" ] && [ "$now" = "$first" ]; then echo "PROBE $2 $round: running"; continue; fi
  echo "PROBE $2 $round: STOPPED (was '$first', now '$now')"
  adb shell dumpsys activity exit-info "$app" | sed 's/^/EXIT /'
  adb logcat -d -b all | grep -E "$app|AndroidRuntime|FATAL|lmkd|am_(kill|proc_died|crash|anr|low_memory)|Killing|Force stop" | tail -80 | sed 's/^/LOG /'
done
