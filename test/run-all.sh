#!/usr/bin/env bash
set -e
cd "$(dirname "${BASH_SOURCE[0]}")/.."
echo "== 1) 전송 계층 =="; node test/log.test.mjs
echo; echo "== 2) 확장 로직 =="; node test/ext.test.mjs
echo; echo "== 3) 실제 pi 로더 =="; node test/load.test.mjs
echo; echo "== 4) pi 패키지 로드 =="; node test/package.test.mjs
echo; echo "✅ ALL GREEN"
