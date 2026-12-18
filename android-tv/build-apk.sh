#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/opt/android-sdk}}"
PLATFORM_DIR="${SDK_ROOT}/platforms/android-35"
BUILD_TOOLS_DIR="${SDK_ROOT}/build-tools/35.0.0"

if [[ -z "${APP_URL:-}" ]]; then
  echo "ERROR: APP_URL environment variable is required (e.g. APP_URL=https://example.com)" >&2
  exit 1
fi

ALLOWED_HOST="$(python3 -c '
import os, urllib.parse
u = urllib.parse.urlparse(os.environ["APP_URL"])
if u.scheme != "https" or not u.hostname:
    raise SystemExit("APP_URL must be an https:// URL with a valid host")
print(u.hostname.lower())
')"

ANDROID_JAR="${PLATFORM_DIR}/android.jar"
AAPT2="${BUILD_TOOLS_DIR}/aapt2"
D8="${BUILD_TOOLS_DIR}/d8"
ZIPALIGN="${BUILD_TOOLS_DIR}/zipalign"
APKSIGNER="${BUILD_TOOLS_DIR}/apksigner"

for bin in "${ANDROID_JAR}" "${AAPT2}" "${D8}" "${ZIPALIGN}" "${APKSIGNER}"; do
  if [[ ! -e "${bin}" ]]; then
    echo "ERROR: Missing Android SDK tool/jar: ${bin}" >&2
    exit 1
  fi
done

BUILD_DIR="${SCRIPT_DIR}/build"
GEN_DIR="${BUILD_DIR}/gen"
OBJ_DIR="${BUILD_DIR}/obj"
CLASSES_DIR="${BUILD_DIR}/classes"
DEX_DIR="${BUILD_DIR}/dex"

rm -rf "${BUILD_DIR}"
mkdir -p "${GEN_DIR}" "${OBJ_DIR}" "${CLASSES_DIR}" "${DEX_DIR}"

# Generate assets if not present
if [[ ! -f "${SCRIPT_DIR}/res/drawable-xhdpi/tv_banner.png" ]]; then
  python3 "${SCRIPT_DIR}/generate-assets.py"
fi

echo "==> Compiling Android resources with aapt2..."
"${AAPT2}" compile --dir "${SCRIPT_DIR}/res" -o "${BUILD_DIR}/res.zip"

echo "==> Linking APK resources and generating R.java..."
"${AAPT2}" link \
  -o "${BUILD_DIR}/base.apk" \
  -I "${ANDROID_JAR}" \
  --manifest "${SCRIPT_DIR}/AndroidManifest.xml" \
  --java "${GEN_DIR}" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  "${BUILD_DIR}/res.zip"

echo "==> Generating BuildConfig.java..."
mkdir -p "${GEN_DIR}/com/kidsafetube/tv"
python3 - <<'PY' "${GEN_DIR}/com/kidsafetube/tv/BuildConfig.java" "${APP_URL}" "${ALLOWED_HOST}"
import json, pathlib, sys
out_path, app_url, allowed_host = sys.argv[1], sys.argv[2], sys.argv[3]
content = f"""package com.kidsafetube.tv;

public final class BuildConfig {{
    public static final String APP_URL = {json.dumps(app_url)};
    public static final String ALLOWED_HOST = {json.dumps(allowed_host)};
}}
"""
pathlib.Path(out_path).write_text(content, encoding="utf-8")
PY

echo "==> Compiling Java sources..."
mapfile -t JAVA_FILES < <(find "${GEN_DIR}" "${SCRIPT_DIR}/src" -name "*.java" | sort)
javac \
  -source 11 \
  -target 11 \
  -encoding UTF-8 \
  -classpath "${ANDROID_JAR}" \
  -d "${CLASSES_DIR}" \
  "${JAVA_FILES[@]}"

echo "==> Dexing classes with d8..."
mapfile -t CLASS_FILES < <(find "${CLASSES_DIR}" -name "*.class" | sort)
"${D8}" \
  --release \
  --min-api 24 \
  --lib "${ANDROID_JAR}" \
  --output "${DEX_DIR}" \
  "${CLASS_FILES[@]}"

echo "==> Packaging classes.dex into APK..."
cp "${BUILD_DIR}/base.apk" "${BUILD_DIR}/unaligned.apk"
python3 - <<'PY' "${BUILD_DIR}/unaligned.apk" "${DEX_DIR}/classes.dex"
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, "classes.dex")
PY

echo "==> Aligning APK with zipalign..."
"${ZIPALIGN}" -f -p 4 "${BUILD_DIR}/unaligned.apk" "${BUILD_DIR}/aligned.apk"

KEYSTORE_PATH="${KEYSTORE_PATH:-${BUILD_DIR}/debug.jks}"
KEY_ALIAS="${KEY_ALIAS:-kidsafetube}"
KEYSTORE_PASS="${KEYSTORE_PASS:-kidsafetube123}"

if [[ ! -f "${KEYSTORE_PATH}" ]]; then
  echo "==> Creating release keystore at ${KEYSTORE_PATH}..."
  mkdir -p "$(dirname "${KEYSTORE_PATH}")"
  keytool -genkeypair -v \
    -keystore "${KEYSTORE_PATH}" \
    -alias "${KEY_ALIAS}" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass "${KEYSTORE_PASS}" \
    -keypass "${KEYSTORE_PASS}" \
    -dname "CN=KidSafeTube TV, O=KidSafeTube, L=Macao, C=MO"
fi

OUT_APK="${OUT_APK:-${BUILD_DIR}/KidSafeTube-TV-v1.0.0.apk}"
mkdir -p "$(dirname "${OUT_APK}")"

echo "==> Signing APK (v1 + v2 + v3)..."
"${APKSIGNER}" sign \
  --ks "${KEYSTORE_PATH}" \
  --ks-key-alias "${KEY_ALIAS}" \
  --ks-pass "pass:${KEYSTORE_PASS}" \
  --key-pass "pass:${KEYSTORE_PASS}" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "${OUT_APK}" \
  "${BUILD_DIR}/aligned.apk"

echo "==> Verifying signature and badging..."
"${APKSIGNER}" verify --verbose --print-certs "${OUT_APK}"
"${AAPT2}" dump badging "${OUT_APK}" | head -n 25
ls -lh "${OUT_APK}"
