/**
 * hallway/test/live.test.mjs — 실모델 end-to-end 스모크 테스트
 * 실제 pi SDK 세션에 hallway 확장을 로드하고, 에이전트가 post 툴을 호출해
 * 공용 로그에 기록하는지 검증한다. (openrouter/deepseek 사용, 소액 토큰)
 * 실행: node test/live.test.mjs
 */
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const __dir = dirname(fileURLToPath(import.meta.url));
const PI =
	"/home/marti/.local/lib/node_modules/@earendil-works/pi-coding-agent";
const req = createRequire(join(PI, "dist", "index.js"));
const mod = req(join(PI, "dist", "index.js"));
const { DefaultResourceLoader, createAgentSession } = mod;

let failures = 0;
function ok(cond, label) {
	if (cond) console.log(`  ✓ ${label}`);
	else {
		failures++;
		console.error(`  ✗ ${label}`);
	}
}

const LOG_BASE = mkdtempSync(join(tmpdir(), "hallway-live-"));
const team = "live-" + Date.now().toString(36);
const MARK = "livedemo-" + Date.now().toString(36);

// 확장 default()가 env를 읽는 시점 = loader.reload() → 여기서 미리 세팅
process.env.HALLWAY_TEAM = team;
process.env.HALLWAY_BASE_DIR = LOG_BASE;
process.env.HALLWAY_ID = "agent-live";
process.env.HALLWAY_ROLE = "lead";
process.env.HALLWAY_TASK = "smoke";
process.env.HALLWAY_MODE = "analysis"; // 즉시 post 가능

const loader = new DefaultResourceLoader({
	cwd: join(__dir, ".."),
	agentDir: join(__dir, ".."),
	additionalExtensionPaths: [join(__dir, "..", "index.ts")],
});
await loader.reload();
const loaded = (loader.getExtensions().extensions ?? []).length;
ok(loaded >= 1, `실세션 확장 로드 (n=${loaded})`);

const { session } = await createAgentSession({
	resourceLoader: loader,
	cwd: join(__dir, ".."),
});

const logFile = join(LOG_BASE, team, "log.ndjson");
const promptText =
	`post 툴을 정확히 한 번만 호출해서 msg = '${MARK}' (targets 없이 전체 방송) 로 보내고, ` +
	`다른 툴은 전혀 쓰지 마세요. 방송이 완료되면 "방송완료" 라고만 짧게 응답하세요.`;

let timedOut = false;
const timeout = new Promise((res) =>
	setTimeout(() => {
		timedOut = true;
		res();
	}, 150000),
);
const run = session.prompt(promptText);
await Promise.race([run, timeout]);

ok(!timedOut, "150초 내 완료" + (timedOut ? " (타임아웃)" : ""));

if (existsSync(logFile)) {
	const content = readFileSync(logFile, "utf8");
	ok(content.includes(MARK), "공용 로그에 post 메시지 기록됨");
	ok(content.includes("agent-live"), "발신자 agent-live 기록");
	console.log("  로그:", content.trim().split("\n").slice(-2).join(" | "));
} else {
	ok(false, `로그 파일 생성 안 됨 (${logFile})`);
}

session.dispose?.();
await loader.close?.();
rmSync(LOG_BASE, { recursive: true, force: true });
delete process.env.HALLWAY_MODE;
console.log(
	failures === 0 ? "\n✅ LIVE end-to-end 통과" : `\n❌ ${failures}개 실패`,
);
process.exit(failures === 0 ? 0 : 1);
