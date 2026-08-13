/**
 * hallway/test/load.test.mjs — 실제 pi 확장 로더(DefaultResourceLoader)로 확장 로드 검증
 * (모델 호출 없이 로드 단계만: jiti 변환, typebox/./log sibling import 해석, 오류 여부)
 * 실행: node test/load.test.mjs
 */
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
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

let loader;
try {
	loader = new DefaultResourceLoader({
		cwd: join(__dir, ".."),
		agentDir: join(__dir, ".."),
		additionalExtensionPaths: [join(__dir, "..", "index.ts")],
	});
	await loader.reload();
	const result = loader.getExtensions();
	const exts = result.extensions ?? [];
	const errors = (result.errors ?? []).map((e) => e?.message ?? String(e));
	ok(
		Array.isArray(exts) && exts.length >= 1,
		`pi 로더가 확장 로드 성공 (n=${exts.length})`,
	);
	if (errors.length) {
		failures++;
		console.error(`  ✗ 로드 중 오류 ${errors.length}건:`, errors);
	} else {
		ok(true, "로드 오류 0건");
	}
} catch (e) {
	failures++;
	console.error("  ✗ pi 로더 throw:", e.message);
} finally {
	await loader?.close?.();
}

console.log(
	failures === 0 ? "\n✅ pi 로더 로드 테스트 통과" : `\n❌ ${failures}개 실패`,
);
process.exit(failures === 0 ? 0 : 1);
