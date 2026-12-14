#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
DIST_DIR="$ROOT_DIR/dist"
BUILD_DIR="$ANDROID_DIR/build"
RELEASE_DIR="$ROOT_DIR/releases"

ANDROID_SDK="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="$ANDROID_SDK/build-tools/35.0.0"
PLATFORM_JAR="$ANDROID_SDK/platforms/android-35/android.jar"

KEYSTORE="$ANDROID_DIR/meubusao-release.jks"
KEY_ALIAS="meubusao"
KEY_PASS="MeuBusaoBH2026"

echo "=== [1/7] Gerando pacote web estático (dist/) ==="
python3 "$ROOT_DIR/export_static.py"

echo "=== [2/7] Gerando ícones Android (mdpi..xxxhdpi) ==="
python3 "$ANDROID_DIR/generate_icons.py"

echo "=== [3/7] Preparando diretórios de build ==="
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/compiled_res" "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/assets/www" "$RELEASE_DIR"
cp -a "$DIST_DIR/." "$BUILD_DIR/assets/www/"

echo "=== [4/7] Compilando e vinculando recursos (aapt2) ==="
"$BUILD_TOOLS/aapt2" compile --dir "$ANDROID_DIR/res" -o "$BUILD_DIR/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -I "$PLATFORM_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  -A "$BUILD_DIR/assets" \
  -o "$BUILD_DIR/unaligned.apk" \
  "$BUILD_DIR/res.zip"

echo "=== [5/7] Compilando Java e gerando classes.dex (javac + d8) ==="
javac --release 8 -cp "$PLATFORM_JAR" -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/br/com/meubusao/bh/R.java" \
  "$ANDROID_DIR/src/br/com/meubusao/bh/MainActivity.java"

CLASS_FILES=$(find "$BUILD_DIR/classes" -name "*.class")
"$BUILD_TOOLS/d8" --release --min-api 24 --lib "$PLATFORM_JAR" --output "$BUILD_DIR/dex" $CLASS_FILES

echo "=== [6/7] Empacotando classes.dex e alinhando APK (zipalign) ==="
python3 - "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, "classes.dex")
PY

"$BUILD_TOOLS/zipalign" -p -f 4 "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"

echo "=== [7/7] Assinando e verificando APK (apksigner) ==="
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KEY_PASS" -keypass "$KEY_PASS" \
    -dname "CN=Meu Busao BH, OU=Mobile, O=Meu Busao, L=Belo Horizonte, ST=MG, C=BR"
fi

FINAL_APK="$RELEASE_DIR/MeuBusao-v1.0.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEY_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --out "$FINAL_APK" \
  "$BUILD_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --verbose "$FINAL_APK"
ls -lh "$FINAL_APK"
echo "=== APK GERADO COM SUCESSO: $FINAL_APK ==="
