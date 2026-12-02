#!/bin/sh
# Rehace ucnet.bundle.js (la librería UCNet adaptada al WebView de Android)
cd "$(dirname "$0")"
npm i --no-save esbuild buffer events pako @featherbear/presonus-studiolive-api
npx esbuild entry.js --bundle --platform=browser --format=iife --target=chrome80 --minify \
  --inject:shims/inject.js \
  --alias:net=./shims/net.js --alias:dgram=./shims/dgram.js --alias:node:dgram=./shims/dgram.js \
  --alias:node:zlib=./shims/zlib.js --alias:bunyan=./shims/bunyan.js --alias:util=./shims/util.js \
  --alias:node:events=events --outfile=../app/src/main/assets/www/ucnet.bundle.js
