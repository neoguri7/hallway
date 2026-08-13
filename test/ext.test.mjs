/**
 * hallway/test/ext.test.mjs — index.ts 확장 로직 통합 테스트 (헤드리스, 모델 호출 없음)
 *
 * 두 에이전트를 각각 별도의 mock `pi`로 로드(실제와 동일하게 클로저/모드 분리)하고,
 * 실제 handler/execute/hook을 직접 호출해 토글·post·수동 수신·프로토콜 주입을 검증한다.
 * 실행: node test/ext.test.mjs
 */
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const __dir = dirname(fileURLToPath(import.meta.url));
const PI =
	"/home/marti/.local/lib/node_modules/@earendil-works/pi-coding-agent";
const req = createRequire(join(PI, "package.json"));
const { createJiti } = req("jiti");
const jiti = createJiti(__dir, {
	interopDefault: true,
	alias: {
		typebox: join(PI, "node_modules/typebox/build/index.mjs"),
		"@earendil-works/pi-coding-agent": PI,
	},
});

let failures = 0;
function ok(cond, label) {
	if (cond) console.log(`  ✓ ${label}`);
	else {
		failures++;
		console.error(`  ✗ ${label}`);
	}
}

const LOG_BASE = mkdtempSync(join(tmpdir(), "hallway-ext-test-"));
const mkPi = () => ({
	H: {},
	T: {},
	C: {},
	on: function (ev, h) {
		this.H[ev] = h;
	},
	registerTool: function (t) {
		this.T[t.name] = t;
	},
	registerCommand: function (n, c) {
		this.C[n] = c;
	},
	appendEntry: () => {},
});
const ctx = {
	mode: "tui",
	ui: { notify: () => {} },
	sessionManager: { getBranch: () => [] },
};

function loadAgent(id, role, mode) {
	const pi = mkPi();
	process.env.HALLWAY_TEAM = "itest";
	process.env.HALLWAY_BASE_DIR = LOG_BASE;
	process.env.HALLWAY_ID = id;
	process.env.HALLWAY_ROLE = role;
	process.env.HALLWAY_TASK = "paper-Q1";
	process.env.HALLWAY_MODE = mode;
	mod.default(pi); // eslint-disable-line no-undef
	return pi;
}

// 주의: index.ts가 모듈 로드 시점에 env를 읽으므로, 로드 직전에 env 세팅 필요.
process.env.HALLWAY_MODE = "off";
const mod = await jiti.import(join(__dir, "..", "index.ts"));
const A = loadAgent("agent-1", "lead", "off");
const B = loadAgent("agent-2", "reader", "off");

console.log("test: 확장 로딩/등록 (두 에이전트 독립)");
ok(!!A.T["post"] && !!B.T["post"], "양쪽 post 툴 등록");
ok(!!A.C["hallway"] && !!B.C["hallway"], "양쪽 /hallway 커맨드 등록");
ok(
	!!A.H["context"] && !!A.H["before_agent_start"],
	"A: context/before_agent_start 훅 등록",
);

console.log("\ntest: 기본 OFF → 양쪽 post/주입 없음");
{
	const resA = await A.T.post.execute("t", { msg: "x" });
	ok(resA.content[0].text.includes("꺼져"), "A: OFF에서 post 미방송");
	ok(
		(await A.H["context"]({ messages: [{ role: "user", content: "hi" }] })) ===
			undefined,
		"A: OFF에서 주입 없음",
	);
	ok(
		(await B.H["context"]({ messages: [{ role: "user", content: "hi" }] })) ===
			undefined,
		"B: OFF에서 주입 없음",
	);
}

console.log("\ntest: A만 /hallway on (에이전트별 독립 토글)");
{
	const line = await A.C["hallway"].handler("on", ctx);
	ok(
		/\bON\b/.test(line) && line.includes("agent-1") && line.includes("lead"),
		"A: ON (agent-1/lead)",
	);
	ok(
		(await B.H["context"]({ messages: [{ role: "user", content: "hi" }] })) ===
			undefined,
		"B: 여전히 OFF",
	);
}

console.log(
	"\ntest: B도 on → A가 @agent-2 post → B 수동 수신·주입 / A는 자기 것 미수신",
);
{
	await B.C["hallway"].handler("on", ctx); // B도 수신하도록 on (per-agent 토글)
	await A.T.post.execute("t", {
		msg: "근거(§3, 표2): 참신성 불일치",
		targets: ["agent-2"],
		kind: "conflict",
	});
	const outB = await B.H["context"]({
		messages: [{ role: "user", content: "계속" }],
	});
	const sysB = outB?.messages?.find((m) => m.role === "system");
	ok(
		!!sysB &&
			sysB.content.includes("Passive radio") &&
			sysB.content.includes("근거(§3"),
		"B가 A의 @agent-2 메시지 자동 수신 (턴 소모 없음)",
	);
	const outA = await A.H["context"]({
		messages: [{ role: "user", content: "계속" }],
	});
	ok(outA === undefined, "A는 자신의 메시지를 수신하지 않음");
}

console.log("\ntest: before_agent_start → 역할/프로토콜 주입 (ON 일 때)");
{
	const res = await A.H["before_agent_start"]({
		systemPrompt: "sys",
		prompt: "x",
	});
	ok(
		res?.message?.customType === "hallway-protocol",
		"A: 프로토콜 메시지 주입",
	);
}

console.log("\ntest: A가 /hallway off (집필 중 수신 차단)");
{
	const line = await A.C["hallway"].handler("off", ctx);
	ok(/\bOFF\b/.test(line), "A: OFF 전환");
	ok(
		(await A.H["context"]({ messages: [{ role: "user", content: "x" }] })) ===
			undefined,
		"A: OFF에서 주입 없음",
	);
	// 다시 ON 하면 재수신
	await A.C["hallway"].handler("on", ctx);
	await A.T.post.execute("t", { msg: "lane update", targets: ["agent-2"] });
	const outB2 = await B.H["context"]({
		messages: [{ role: "user", content: "x" }],
	});
	ok(
		!!outB2?.messages?.find((m) => m.role === "system"),
		"재ON 후 B가 다시 수신",
	);
}

rmSync(LOG_BASE, { recursive: true, force: true });
console.log(
	failures === 0
		? "\n✅ index.ts 통합 테스트 전부 통과"
		: `\n❌ ${failures}개 실패`,
);
process.exit(failures === 0 ? 0 : 1);
