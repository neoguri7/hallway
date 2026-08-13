/**
 * hallway/test/package.test.mjs — pi 패키지 로드 검증
 * 임시 agentDir의 settings.json에 이 저장소를 로컬 패키지로 등록하고,
 * DefaultResourceLoader가 매니페스트(pi.extensions / pi.prompts)에 따라
 * hallway 확장 + analyze-* 프롬프트를 실제 로드하는지 확인한다. (오프라인)
 * 실행: node test/package.test.mjs
 */
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const __dir = dirname(fileURLToPath(import.meta.url));
const PKG = join(__dir, ".."); // 패키지 루트
const PI =
	"/home/marti/.local/lib/node_modules/@earendil-works/pi-coding-agent";
const req = createRequire(join(PI, "dist", "index.js"));
const { DefaultResourceLoader } = req(join(PI, "dist", "index.js"));

let failures = 0;
function ok(cond, label) {
	if (cond) console.log(`  ✓ ${label}`);
	else {
		failures++;
		console.error(`  ✗ ${label}`);
	}
}

const tmp = mkdtempSync(join(tmpdir(), "hallway-pkg-"));
writeFileSync(
	join(tmp, "settings.json"),
	JSON.stringify({ packages: [PKG] }, null, 2),
);

const loader = new DefaultResourceLoader({
	cwd: tmp,
	agentDir: tmp,
});
await loader.reload();

const exts = (loader.getExtensions().extensions ?? []).map(
	(e) => e?.name ?? e?.path ?? "",
);
ok(
	exts.length >= 1 && exts.some((n) => /hallway/i.test(String(n))),
	`hallway 확장이 패키지에서 로드됨 (${exts.join(", ")})`,
);
const errs = (loader.getExtensions().errors ?? []).map(
	(e) => e?.message ?? String(e),
);
ok(errs.length === 0, "패키지 로드 오류 0건");

// 프롬프트 템플릿 로드 확인
let prompts = [];
try {
	const pr = loader.getPrompts ? loader.getPrompts() : {};
	prompts = pr.prompts ?? [];
} catch {
	prompts = [];
}
const names = prompts.map((p) => p?.name ?? "");
ok(
	names.includes("analyze-paper") && names.includes("analyze-code"),
	`analyze-paper/analyze-code 프롬프트 로드 (${names.filter((n) => n.includes("analyze")).join(", ")})`,
);

await loader.close?.();
rmSync(tmp, { recursive: true, force: true });
console.log(
	failures === 0
		? "\n✅ pi 패키지 로드 테스트 통과"
		: `\n❌ ${failures}개 실패`,
);
process.exit(failures === 0 ? 0 : 1);
