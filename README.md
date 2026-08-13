# Hallway — pi용 "unified 분석 모드" (수동인지 멀티에이전트)

AgentRadio(arXiv:2607.28430)의 핵심(=**수동 인지**: 일하면서 듣기)을 first-principles로 축소해
pi에 이식한 확장입니다. **복잡한 논문 분석·쉬운 재해석**과 **코드 정밀 분석**을 위한
BREADTH·CROSSCHECK + synth 모드입니다. (피드백/REVIEW는 이 저장소 범위 밖)

## 원리 (축소 핵심)

- 에이전트가 아는 명령은 **`post` 하나뿐** — 팀 공용 로그(라디오)에 발견을 방송.
- **수신은 자동**: `context` 훅이 매 LLM 호출 전 "내 커서 이후 + @나에게 온 것"만 주입.
  → 듣는 데 턴을 소모하지 않음(AgentRadio의 본질).
- **사용자가 직접 on/off**: 집필 등 조용해야 할 때 `/hallway off`.

## 파일

| 파일 | 역할 |
| --- | --- |
| `log.ts` | 전송 계층(공용 append-only 로그 + 커서). pi 무의존 |
| `index.ts` | pi 확장: `post` 툴, `/hallway` 커맨드, `context`/`before_agent_start` 훅 |
| `prompts/analyze-paper.md` | 논문 모드 프롬프트 템플릿 (`/analyze-paper`) |
| `prompts/analyze-code.md` | 코드 모드 프롬프트 템플릿 (`/analyze-code`) |
| `install.sh` | 확장 + 템플릿 설치 |
| `orchestrate.mjs` | tmux/수동 터미널 없이 팀을 한 명령으로 자동 실행 (SDK) |
| `test/` | 단위·통합·로더·실모델 테스트 |

## 설치

```bash
cd /home/marti/repos/hallway
./install.sh
```

## 사용 (논문 분석 예: 4에이전트 팀 — tmux 불필요)

두 가지 방법이 있다.

### A) 자동 팀 실행 (권장, 한 명령)

```bash
node orchestrate.mjs --team mypaper --n 3 \
  --task "<논문/코드 분석 대상>" \
  --cwd /path/to/repo --out /path/to/answer.md
```

lead가 lane을 배정하고 reader들이 공용 로그로 발견을 방송하며,
pi의 `context` 훅이 각 세션에 자동 수신 → lead가 종합해 `--out` 파일로 답을 쓴다.
백그라운드 프로세스나 터미널 멀티플렉서가 전혀 필요 없다.
(전역 하드 타임아웃 `--timeout` 초 기본 300, 로그 보존 `--keep`)

### B) 인터랙티브 (직접 조종)

각 세션에서 `pi`를 열고 `/hallway on` (수신하려면 각 세션도 ON), 원하면 템플릿 사용:

- `lead`: `/analyze-paper <논문>` — lane 분할 + 대상 독자 설정 후 분석·집필.
- `laneN`: 각자 lane 심독 → 발견 즉시 `post`.
- lead가 `/hallway off` 로 수동 수신 끄고 "쉬운 설명" 집필 → `/hallway on` → 팀 spot-check.

코드 분석: `./analyze-code <대상>` 템플릿.

환경변수(각 세션): `HALLWAY_TEAM`, `HALLWAY_ID`, `HALLWAY_ROLE`(lead|reader),
`HALLWAY_TASK`, `HALLWAY_MODE`(off|analysis), `HALLWAY_BASE_DIR`.

토글: 세션 안에서 `/hallway on|off|status` (persist, `/resume` 후에도 유지).

## 테스트

```bash
./test/run-all.sh        # 전송 + 확장 로직 + 실제 pi 로더 (오프라인)
node test/live.test.mjs  # 실모델 openrouter/deepseek end-to-end (소액 토큰)
```

검증 결과 (2026-08): 전송 11건 / 확장 통합 / 실제 `DefaultResourceLoader` 로드 0오류 /
실모델 `post` 기록 성공, 그리고 **tmux 없는 2-에이전트 팀 실행(lead+reader)에서 reader의 발견이
공용 로그→자동 수신으로 lead에게 전달되어 최종 답에 반영** — 모두 통과.
(실행: `node orchestrate.mjs --n 2 --task … --keep`)

## 트레이드오프 (축소하면서 포기한 것)

- 어셈블러 승인 게이트/별도 스레드 제거 → 최종답 만장일치 보증 대신 "모순 없음" 수렴.
- 단일 공용 로그 + task 키로 작업 구분 (전체 스레드 인프라 없음).
- 같은 호스트 파일 로그 (분산이면 미니 서버 승격 필요).
