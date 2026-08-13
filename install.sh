#!/usr/bin/env bash
# hallway/install.sh — 확장 + 프롬프트 템플릿 설치
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXT="$HOME/.pi/agent/extensions/hallway"
PR="$HOME/.pi/agent/prompts"

mkdir -p "$EXT" "$PR"
cp "$HERE/index.ts" "$EXT/index.ts"
cp "$HERE/log.ts" "$EXT/log.ts"
cp "$HERE/prompts/analyze-paper.md" "$PR/analyze-paper.md"
cp "$HERE/prompts/analyze-code.md" "$PR/analyze-code.md"

echo "✅ 설치 완료"
echo "   확장 : $EXT (index.ts, log.ts)"
echo "   템플릿: $PR/analyze-paper.md, $PR/analyze-code.md"
echo
echo "사용법:"
echo "  1) 인터랙티브: pi를 열고 /hallway on (수신을 위해 각 세션도 ON)"
echo "  2) 자동 팀 실행(권장, tmux 불필요): node orchestrate.mjs --team T --n 3 --task \"대상\""
