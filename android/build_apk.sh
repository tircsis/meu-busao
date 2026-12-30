#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
DIST_DIR="$ROOT_DIR/dist"
ASSETS_WWW="$ANDROID_DIR/app/src/main/assets/www"
RELEASE_DIR="$ROOT_DIR/releases"

KEYSTORE="$ANDROID_DIR/meubusao-release.jks"
KEYSTORE_PROPS="$ANDROID_DIR/keystore.properties"
if [ -f "$KEYSTORE_PROPS" ]; then
  # shellcheck disable=SC1090
  source "$KEYSTORE_PROPS"
fi
KEY_ALIAS="${KEY_ALIAS:-meubusao}"
KEY_PASS="${KEYSTORE_PASSWORD:-}"

echo "=== [1/5] Exportando base oficial SUMOB/BHTrans para dist/ ==="
python3 "$ROOT_DIR/export_static.py"

echo "=== [2/5] Copiando ícones e assets web (sem embutir APKs) ==="
python3 "$ANDROID_DIR/generate_icons.py"
for d in mipmap-mdpi mipmap-hdpi mipmap-xhdpi mipmap-xxhdpi mipmap-xxxhdpi; do
  mkdir -p "$ANDROID_DIR/app/src/main/res/$d"
  cp -f "$ANDROID_DIR/res/$d/ic_launcher.png" "$ANDROID_DIR/app/src/main/res/$d/ic_launcher.png"
done

rm -rf "$ASSETS_WWW"
mkdir -p "$ASSETS_WWW" "$RELEASE_DIR"
cp -a "$DIST_DIR/." "$ASSETS_WWW/"
rm -rf "$ASSETS_WWW/download" "$ASSETS_WWW/CNAME" "$ASSETS_WWW/ads.txt" "$ASSETS_WWW/app-ads.txt" "$ASSETS_WWW/data/cities" "$ASSETS_WWW/guias" "$ASSETS_WWW/linhas" "$ASSETS_WWW/sobre.html" "$ASSETS_WWW/contato.html" "$ASSETS_WWW/termos.html" "$ASSETS_WWW/guia-uso.html" "$ASSETS_WWW/editorial.css" "$ASSETS_WWW/robots.txt" "$ASSETS_WWW/sitemap.xml" "$ASSETS_WWW/sitemaps" "$ASSETS_WWW/og-cover.jpg"

echo "=== [3/5] Garantindo chave de upload (keystore) ==="
if [ -z "$KEY_PASS" ]; then
  echo "ERRO: defina KEYSTORE_PASSWORD no ambiente ou em android/keystore.properties (arquivo fora do git)." >&2
  exit 1
fi
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KEY_PASS" -keypass "$KEY_PASS" \
    -dname "CN=Meu Busao BH, OU=Mobile, O=Meu Busao, L=Belo Horizonte, ST=MG, C=BR"
fi

echo "=== [4/5] Compilando AAB (Google Play) e APK Release com Gradle ==="
cd "$ANDROID_DIR"
gradle :app:bundleRelease :app:assembleRelease --no-daemon

echo "=== [5/5] Copiando artefatos assinados para releases/ ==="
VERSION_NAME="$(sed -nE 's/^[[:space:]]*versionName[[:space:]]+"([^"]+)".*/\1/p' "$ANDROID_DIR/app/build.gradle" | head -n1)"
VERSION_NAME="${VERSION_NAME:-2.6.0}"
cp -f "$ANDROID_DIR/app/build/outputs/bundle/release/app-release.aab" "$RELEASE_DIR/MeuBusao-v${VERSION_NAME}-release.aab"
cp -f "$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk" "$RELEASE_DIR/MeuBusao-v${VERSION_NAME}-release.apk"

ls -lh "$RELEASE_DIR/MeuBusao-v${VERSION_NAME}-release.aab" "$RELEASE_DIR/MeuBusao-v${VERSION_NAME}-release.apk"
echo "=== BUILD CONCLUÍDO COM SUCESSO ==="
