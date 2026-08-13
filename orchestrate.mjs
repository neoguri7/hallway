/**
 * hallway/orchestrate.mjs — tmux·수동 터미널 없이 팀 실행하는 SDK 오케스트레이터
 *
 * unified 분석 모드(BREADTH·CROSSCHECK + synth) 팀을 한 명령으로 자동 실행한다.
 * lead가 lane을 배정하고, reader들이 공용 로그로 발견을 방송하며,
 * pi의 context 훅이 각 세션에 수동 수신한다 (tmux/백그라운드 프로세스 불필요).
 *
 * 사용:
 *   node orchestrate.mjs --team mypaper --n 3 --task "논문/코드 분석 대상" [--cwd DIR] [--out answer.md]
 *   node orchestrate.mjs --n 2 --task "log.ts가 하는 일 3문장 + 한계 1개" --cwd . --out /tmp/ans.md
 *
 * 각 에이전트는 자신의 작업이 끝나면 특정 sentinel로 응답하고 종료;
 * 전역 하드 타임아웃(--timeout, 기본 300s)으로 안전 장치.
 */
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const __dir = dirname(fileURLToPath(import.meta.url));
const PI =
	"/home/marti/.local/lib/node_modules/@earendil-works/pi-coding-agent";
const req = createRequire(join(PI, "dist", "index.js"));
const { DefaultResourceLoader, createAgentSession } = req(
	join(PI, "dist", "index.js"),
);

function arg(name, dflt) {
	const i = process.argv.indexOf("--" + name);
	return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}
const TEAM = arg("team", "team-" + Date.now().toString(36));
const N = parseInt(arg("n", "2"), 10) || 2;
const TASK = arg("task", "이 저장소의 log.ts가 하는 일을 분석하라");
const CWD = resolve(arg("cwd", __dir));
const OUT = resolve(arg("out", join(CWD, "answer.md")));
const TIMEOUT = (parseInt(arg("timeout", "300"), 10) || 300) * 1000;
const BASE_DIR = resolve(arg("base", join(homedir(), ".pi", "hallway")));
const KEEP = process.argv.includes("--keep");

const LEAD = 1;
const roles = new Array(N).fill("reader");
roles[LEAD - 1] = "lead";

function agentPrompt(id, role, lane) {
	if (role === "lead") {
		return (
			`당신은 이 분석 팀의 총괄(lead, ${id}). 과제: "${TASK}"\n` +
			`1) lane ${N - 1}개로 쪼개고, post 툴로 각 lane을 특정 reader에게 배정(targets: ["@agent-X"]).\n` +
			`2) 당신도 직접 조사하며, reader들이 post로 올리는 발견은 자동 주입된다. 근거로 뒷받침되지 않는 주장은 지적.\n` +
			`3) reader들의 주요 발견이 도착하면 반영해 최종 정리(쉬운 설명 포함)를 write 툴로 '${OUT}' 파일에 저장.\n` +
			`4) 작업이 끝나면 맨 마지막에 정확히 한 줄로 '##LEAD_DONE##' 라고만 응답하고 멈춰라(이후 반복 금지).`
		);
	}
	return (
		`당신은 분석 팀의 lane ${lane} reader(${id}, 역할: reader). 과제: "${TASK}"\n` +
		`lead(@agent-${LEAD})가 보낸 lane 배정 post를 확인하고, 자신의 lane과 관점에서 분석하라.\n` +
		`발견한 사실·근거·모순은 즉시 post로 방송하라(가능하면 targets: ["@agent-${LEAD}"]).\n` +
		`충분히 분석해 주요 발견을 남겼다면, 맨 마지막에 정확히 한 줄로 '##READER_DONE##' 라고만 응답하고 멈춰라(이후 반복 금지).`
	);
}

// 팀별 로그 디렉터리
const logDir = join(BASE_DIR, TEAM);
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, "log.ndjson");

async function spawnAgent(id, role, lane) {
	process.env.HALLWAY_TEAM = TEAM;
	process.env.HALLWAY_BASE_DIR = BASE_DIR;
	process.env.HALLWAY_ID = id;
	process.env.HALLWAY_ROLE = role;
	process.env.HALLWAY_TASK = role === "lead" ? TASK : `lane-${lane}`;
	process.env.HALLWAY_MODE = "analysis"; // 즉시 post 가능
	const loader = new DefaultResourceLoader({
		cwd: CWD,
		agentDir: CWD,
		noExtensions: true, // hallway만 (자동 확장 탐색 off)
		additionalExtensionPaths: [join(__dir, "index.ts")],
	});
	await loader.reload();
	const { session } = await createAgentSession({
		resourceLoader: loader,
		cwd: CWD,
	});
	const text = await session.prompt(agentPrompt(id, role, lane));
	await loader.close?.();
	return String(text ?? "");
}

const agents = [];
for (let i = 1; i <= N; i++) {
	const role = roles[i - 1];
	const lane = i;
	agents.push(
		spawnAgent(`agent-${i}`, role, role === "reader" ? lane : 0).catch(
			(e) => `ERROR: ${e?.message}`,
		),
	);
}

let timedOut = false;
const finalTexts = await Promise.race([
	Promise.all(agents),
	new Promise((res) =>
		setTimeout(() => {
			timedOut = true;
			res(agents.map(() => "(timeout)"));
		}, TIMEOUT),
	),
]);

console.log(`\n=== 팀 '${TEAM}' (${N} 에이전트) 실행 완료 ===`);
finalTexts.forEach((t, i) => {
	console.log(`\n--- agent-${i + 1} (${roles[i]}) 최종 응답 ---`);
	console.log(String(t).slice(0, 800) + (t.length > 800 ? "…" : ""));
});

console.log(`\n=== 공용 로그 (${logFile}) ===`);
if (existsSync(logFile)) {
	const lines = readFileSync(logFile, "utf8")
		.trim()
		.split("\n")
		.filter(Boolean);
	console.log(
		lines.length
			? lines
					.map((l) => {
						try {
							const m = JSON.parse(l);
							return `${m.from} [${m.kind}]→${(m.targets || []).join(",") || "@all"}: ${m.msg}`;
						} catch {
							return l;
						}
					})
					.join("\n")
			: "(로그 없음)",
	);
} else {
	console.log("(로그 파일 없음)");
}

console.log(`\n=== 최종 답 파일: ${OUT} ===`);
console.log(
	existsSync(OUT)
		? readFileSync(OUT, "utf8").slice(0, 2000)
		: "(아직 생성 안 됨)",
);

if (timedOut)
	console.log(`\n⚠️ 타임아웃(${TIMEOUT / 1000}s) — --timeout 으로 늘릴 수 있음`);
