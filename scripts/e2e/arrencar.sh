#!/bin/bash
# Arranca la app ENTERA contra el Google simulado, desde cero (ver README.md).
#   E2E_DIR=/tmp/reparto-e2e scripts/e2e/arrencar.sh
set -e
E2E_DIR="${E2E_DIR:-${TMPDIR:-/tmp}/reparto-e2e}"
ARREL="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$E2E_DIR/captures"
pkill -f "next dev --webpack -p 3124" 2>/dev/null || true
rm -f "$E2E_DIR/estat.json" "$E2E_DIR/dev.log"
CLAU=$(node -e 'const {generateKeyPairSync}=require("crypto");const {privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});process.stdout.write(privateKey.export({type:"pkcs8",format:"pem"}).toString().replace(/\n/g,"\\n"))')
cd "$ARREL"
SIM_ESTAT="$E2E_DIR/estat.json" \
GOOGLE_SERVICE_ACCOUNT_EMAIL=proves@exemple.iam.gserviceaccount.com \
GOOGLE_PRIVATE_KEY="$CLAU" \
GOOGLE_SHEET_ID=doc-oficina GOOGLE_SHEET_ID_FACTURAS=doc-privat GOOGLE_SHEET_NOM=Winkaplast \
GOOGLE_MAPS_API_KEY=fals DEPOT_ADDRESS="Nau, Piera" BUSINESS_TIMEZONE=Europe/Madrid \
DRIVERS="sergi:4821:Sergi Marcial" SESSION_SECRET="$(head -c 32 /dev/urandom | base64)" \
NODE_OPTIONS="--import=$ARREL/node_modules/tsx/dist/esm/index.mjs --import=$ARREL/scripts/e2e/google-fals.mts" \
  nohup npx next dev --webpack -p 3124 > "$E2E_DIR/dev.log" 2>&1 &
for i in $(seq 1 60); do grep -q "Ready in" "$E2E_DIR/dev.log" 2>/dev/null && break; sleep 1; done
# Listo cuando contesta de verdad (la primera petición compila la página).
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3124/login && break; sleep 1; done
echo "App a http://localhost:3124 (sergi / 4821), estat a $E2E_DIR"
