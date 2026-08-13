/**
 * hallway/test/log.test.mjs — 전송 계층(log.ts) 단위 테스트 (jiti로 .ts 로드)
 * 실행: node test/log.test.mjs
 */
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
const PI =
	"/home/marti/.local/lib/node_modules/@earendil-works/pi-coding-agent";
const req = createRequire(join(PI, "package.json"));
const { createJiti } = req("jiti");
const jiti = createJiti(__dir, { interopDefault: true });
const { postMessage, readNew, cursorOf } = await jiti.import(
	join(__dir, "..", "log.ts"),
);

let failures = 0;
function ok(cond, label) {
	if (cond) console.log(`  ✓ ${label}`);
	else {
		failures++;
		console.error(`  ✗ ${label}`);
	}
}

const BASE = mkdtempSync(join(tmpdir(), "hallway-test-"));
const T = (team) => ({ team, baseDir: BASE });

/* 1) 전체 방송 → 수신 + 커서 단조 */
postMessage(T("t1"), { from: "a", targets: [], msg: "hello all" });
let r = readNew(T("t1"), "b");
ok(
	r.items.length === 1 && r.items[0].msg === "hello all",
	"B: 전체 방송 1건 수신",
);
ok(r.items[0].from === "a", "B: 발신자 식별");
r = readNew(T("t1"), "b");
ok(r.items.length === 0, "B: 커서 이후 재수신 없음 (중복 방지)");

/* 2) @mention: C가 B에게만 → B만 수신 */
postMessage(T("t2"), {
	from: "c",
	task: "Q1",
	targets: ["b"],
	msg: "only for B",
});
const bGot = readNew(T("t2"), "b").items;
ok(bGot.length === 1 && bGot[0].msg === "only for B", "B: @B만 수신");
ok(bGot[0].task === "Q1", "B: task 키 유지");
ok(readNew(T("t2"), "d").items.length === 0, "D: @B 전용 메시지 안 받음");
postMessage(T("t2"), { from: "b", targets: [], msg: "b self broadcast" });
postMessage(T("t2"), { from: "c", targets: ["b"], msg: "another to B" });
const b2 = readNew(T("t2"), "b").items;
ok(
	b2.length === 1 && b2[0].msg === "another to B",
	"B: 자기 메시지 제외, @B만 1건 수신",
);

/* 3) 부분(쓰기 중) 라인 보호 */
postMessage(T("t3"), { from: "x", targets: [], msg: "complete line" });
const logf3 = join(BASE, "t3", "log.ndjson");
appendFileSync(
	logf3,
	'{"offset":999,"at":1,"from":"x","task":"","targets":["@all"],"kind":"fact","msg":"partial',
);
const totalBytes = (await import("node:fs")).statSync(logf3).size;
const dGot = readNew(T("t3"), "e").items;
const after3 = cursorOf(T("t3"), "e");
ok(
	dGot.length === 1 && dGot[0].msg === "complete line",
	"E: 완전한 줄 1건만 (부분 줄 제외)",
);
ok(
	after3 < totalBytes,
	`E: 부분 줄 미소비 → 커서는 완전 줄 끝까지만 (${after3} < ${totalBytes})`,
);
const e2 = readNew(T("t3"), "e");
ok(
	e2.items.length === 0 && cursorOf(T("t3"), "e") === after3,
	"E: 부분 줄은 이후에도 계속 미소비",
);

/* 4) 오프셋 단조 증가 */
const off1 = postMessage(T("t4"), { from: "a", targets: [], msg: "one" });
const off2 = postMessage(T("t4"), { from: "b", targets: [], msg: "two" });
ok(off2 > off1, `오프셋 단조 증가 (${off1} < ${off2})`);

rmSync(BASE, { recursive: true, force: true });
console.log(
	failures === 0 ? "\n✅ log.ts 전부 통과" : `\n❌ ${failures}개 실패`,
);
process.exit(failures === 0 ? 0 : 1);
