#!/usr/bin/env bash
# Signs an APK with a PKCS12 key file and checks the result. Usage: sign-apk.sh <unsigned.apk> <signed.apk> <key.p12>
# The key file itself is the secret; the password only satisfies the format.
set -euo pipefail
apksigner=$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
"$apksigner" sign --ks "$3" --ks-type PKCS12 --ks-pass pass:pdfstudiopro --out "$2" "$1"
"$apksigner" verify --print-certs "$2"
