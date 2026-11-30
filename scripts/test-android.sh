#!/usr/bin/env bash
set -euo pipefail
adb shell input keyevent 82
adb install app-debug.apk
adb shell airplane-mode enable || adb shell cmd connectivity airplane-mode enable
adb shell am start -W -n com.simpleappslab.pdfstudiopro/.MainActivity
for attempt in {1..12}; do
  adb shell uiautomator dump /sdcard/workspace.xml
  adb pull /sdcard/workspace.xml workspace.xml
  if grep -q 'Choose PDF' workspace.xml; then break; fi
  sleep 2
done
grep -q 'Choose PDF' workspace.xml
adb exec-out screencap -p > android-workspace.png
python3 - <<'PY'
import re
import subprocess
import xml.etree.ElementTree as ET
tree = ET.parse('workspace.xml')
button = next(node for node in tree.iter('node') if 'Choose PDF' in (node.get('text'), node.get('content-desc')))
x1, y1, x2, y2 = map(int, re.findall(r'\d+', button.get('bounds')))
subprocess.run(['adb', 'shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2)], check=True)
PY
for attempt in {1..10}; do
  adb shell dumpsys activity activities > activities.txt
  if grep -Ei 'topResumedActivity.*documentsui|ResumedActivity.*documentsui' activities.txt; then
    adb exec-out screencap -p > android-file-picker.png
    exit 0
  fi
  sleep 2
done
exit 1
