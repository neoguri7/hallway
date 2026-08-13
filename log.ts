/**
 * hallway/log.ts — 공용 라디오 전송 계층 (pi 무의존, 단위 테스트 가능)
 *
 * 원리: 팀원들이 append-only 로그 파일 하나를 공유.
 *  - postMessage: 라인 append (비동기, 비블로킹)
 *  - readNew: "내 커서 이후 + 나에게 멘션된 것"만 반환 (수동 수신, 컨텍스트 비대화 방지)
 * 커서는 바이트 오프셋 → 프로세스 간 단조 증가, 부분 라인 안전.
 */
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface HallMsg {
	/** 라인 시작 바이트 오프셋 (고유·단조) */
	offset: number;
	at: number;
	from: string;
	task: string;
	targets: string[];
	msg: string;
	kind?: string;
}

export interface HallOptions {
	/** 기본 ~/.pi/hallway */
	baseDir?: string;
	team: string;
}

function sanitize(s: string): string {
	return s.replace(/[^A-Za-z0-9._-]/g, "_");
}

export function teamDir(o: HallOptions): string {
	const base = o.baseDir ?? join(homedir(), ".pi", "hallway");
	const d = join(base, sanitize(o.team));
	mkdirSync(d, { recursive: true });
	return d;
}

function logFile(o: HallOptions): string {
	return join(teamDir(o), "log.ndjson");
}

function cursorFile(o: HallOptions, agent: string): string {
	return join(teamDir(o), "cursors", sanitize(agent) + ".txt");
}

/** 메시지 추가. 반환값 = 해당 라인의 시작 오프셋(seq 역할) */
export function postMessage(
	o: HallOptions,
	m: Omit<HallMsg, "offset" | "at">,
): number {
	const d = teamDir(o);
	mkdirSync(join(d, "cursors"), { recursive: true });
	const target = logFile(o);
	const offset = existsSync(target) ? readFileSync(target).length : 0;
	const line =
		JSON.stringify({
			offset,
			at: Date.now(),
			from: m.from,
			task: m.task ?? "",
			targets: m.targets && m.targets.length ? m.targets : ["@all"],
			kind: m.kind ?? "fact",
			msg: m.msg,
		}) + "\n";
	appendFileSync(target, line, "utf8");
	return offset;
}

function isForMe(m: HallMsg, agent: string): boolean {
	if (m.from === agent) return false; // 내 메시지는 내게 오지 않음
	if (!m.targets || m.targets.length === 0) return true; // 전체 방송
	return m.targets.includes("@all") || m.targets.includes(agent);
}

/**
 * 커서 이후 새 메시지 중 "나에게 온 것"만 반환하고 커서를 전진.
 * 마지막 줄이 불완전(쓰기 중)이면 그 줄은 버리고 커서를 완전한 줄 끝까지만 전진.
 */
export function readNew(
	o: HallOptions,
	agent: string,
): { items: HallMsg[]; lastOffset: number } {
	const d = teamDir(o);
	mkdirSync(join(d, "cursors"), { recursive: true });
	const f = logFile(o);
	const cf = cursorFile(o, agent);

	let cursor = 0;
	if (existsSync(cf)) {
		const n = parseInt(readFileSync(cf, "utf8").trim(), 10);
		if (!Number.isNaN(n) && n >= 0) cursor = n;
	}
	if (!existsSync(f)) return { items: [], lastOffset: cursor };

	const buf = readFileSync(f);
	if (cursor >= buf.length) return { items: [], lastOffset: cursor };

	const chunk = buf.subarray(cursor);
	let text = chunk.toString("utf8");
	// 부분(마지막) 줄 보호
	let partial = 0;
	if (text.length && !text.endsWith("\n")) {
		const idx = text.lastIndexOf("\n");
		const lastLine = idx === -1 ? text : text.slice(idx + 1);
		partial = Buffer.byteLength(lastLine);
		text = idx === -1 ? "" : text.slice(0, idx + 1);
	}
	const consumed = chunk.length - partial;
	const newOffset = cursor + consumed;
	writeFileSync(cf, String(newOffset), "utf8");

	const items: HallMsg[] = [];
	for (const l of text.split("\n")) {
		if (!l.trim()) continue;
		try {
			const m = JSON.parse(l) as HallMsg;
			if (isForMe(m, agent)) items.push(m);
		} catch {
			/* skip malformed line */
		}
	}
	return { items, lastOffset: newOffset };
}

/** 팀의 현재 커서(진행도) 조회 — /hallway status 용 */
export function cursorOf(o: HallOptions, agent: string): number {
	const cf = cursorFile(o, agent);
	if (!existsSync(cf)) return 0;
	const n = parseInt(readFileSync(cf, "utf8").trim(), 10);
	return Number.isNaN(n) ? 0 : n;
}

export function logTail(o: HallOptions, n = 20): string {
	const f = logFile(o);
	if (!existsSync(f)) return "(empty)";
	const lines = readFileSync(f, "utf8").trim().split("\n").filter(Boolean);
	return lines.slice(-n).join("\n");
}
