/**
 * hallway/index.ts — pi 확장: "unified 분석 모드" (BREADTH·CROSSCHECK + synth)
 *
 * AgentRadio의 핵심(수동인지)을 first-principles로 축소한 구현.
 *  - post:   팀 공용 라디오에 발견을 방송 (에이전트가 아는 유일한 명령)
 *  - context 훅: 매 LLM 호출 전, "내 커서 이후 + @ME" 메시지를 자동 주입 (듣기에 턴 소모 없음)
 *  - /hallway on|off|status: 사용자가 직접 켜고 끔 (예: 리드가 "쉬운 설명" 집필 시 OFF)
 *
 * 설치: ~/.pi/agent/extensions/hallway/ (index.ts + log.ts)
 * 환경변수: HALLWAY_TEAM, HALLWAY_ID, HALLWAY_ROLE, HALLWAY_TASK, HALLWAY_MODE
 */
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { postMessage, readNew } from "./log";

interface HallState {
	mode: "off" | "analysis";
}

function protocolText(id: string, role: string, tasks: string[]): string {
	const taskLine = tasks.length
		? `작업 키: ${tasks.join(", ")}`
		: "작업 키: (단일 과제 — task는 생략 가능)";
	return [
		`# Unified Analysis Mode (Hallway) — 당신은 ${id} (역할: ${role})`,
		taskLine,
		"",
		"하나의 공용 라디오 채널을 팀과 공유하며 복잡한 대상을 분석합니다.",
		"작동 방식:",
		"1. post 툴로 발견을 방송한다. @<agentId>로 특정 팀원에게, 대상 없이 방송하면 전 팀에 간다.",
		"2. 팀원이 방송한 @자기 메시지는 자동으로 (명령 없이) 다음 단계에 컨텍스트로 들어온다.",
		"3. 방송은 비동기(블로킹 없음). 받는 것에 턴을 소모하지 않는다.",
		"",
		"5단계 프로토콜:",
		"- P0 LANE: 작업을 lane(단위)로 나누고, 각자 '이 lane은 내가 맡는다'고 post하여 중복 방지.",
		"- P1 READ: 자기 lane 정밀 분석. 핵심 사실·근거(출처), 그리고 모순/근거부족이 보이는 즉시 post.",
		"- P2 CROSSCHECK: 팀원 메시지를 자동 수신 → 내 lane 이해가 바뀌면 수정. 근거로 뒷받침되지 않는 주장은 지적.",
		"- P3 WRITE: (리드만) 검증된 사실로 최종 정리/쉬운 설명 작성. 집필 중에는 /hallway off 로 수신을 꺼도 된다.",
		"- P4 SPOT-CHECK: /hallway on 후 초안을 팀원이 대조해보고 모순을 post.",
		"",
		"post 사용 예:",
		'  post { msg: "근거(§3.2, 표2): 기준선 수치가 본문 주장과 불일치", targets: ["lead"], kind: "conflict" }',
	].join("\n");
}

export default function hallway(pi: ExtensionAPI) {
	// ---- 설정 (환경변수) ----
	const TEAM = process.env.HALLWAY_TEAM || "default";
	const ID = process.env.HALLWAY_ID || "self";
	const ROLE = process.env.HALLWAY_ROLE || "participant";
	const TASKS = (process.env.HALLWAY_TASK || "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	const BASE = process.env.HALLWAY_BASE_DIR || undefined;

	let mode: "off" | "analysis" =
		process.env.HALLWAY_MODE === "analysis" ? "analysis" : "off";

	function persist() {
		pi.appendEntry<HallState>("hallway-state", { mode });
	}

	function restore(ctx: ExtensionContext) {
		for (const e of ctx.sessionManager.getBranch()) {
			if (e.type === "custom" && e.customType === "hallway-state") {
				const d = e.data as HallState | undefined;
				if (d?.mode) mode = d.mode;
			}
		}
	}

	pi.on("session_start", (_e, ctx) => {
		restore(ctx);
	});

	// ---- /hallway on|off|status ----
	pi.registerCommand("hallway", {
		description: "Unified 분석 모드 켜기/끄기: /hallway on | off | status",
		handler: async (args, ctx) => {
			const a = (args || "").trim().toLowerCase();
			if (a === "on") mode = "analysis";
			else if (a === "off") mode = "off";
			else if (a === "status") {
				/* keep */
			} else {
				mode = mode === "analysis" ? "off" : "analysis"; // 토글
			}
			persist();
			const line = `Hallway ${mode === "analysis" ? "ON" : "OFF"}  (team=${TEAM}, id=${ID}, role=${ROLE})${
				mode === "analysis" && TASKS.length ? `, task=${TASKS.join(",")}` : ""
			}`;
			if (ctx.mode === "tui") {
				ctx.ui.notify(line, mode === "analysis" ? "info" : "warning");
			}
			return line;
		},
	});

	// ---- post 툴 (송신; 에이전트가 아는 유일한 명령) ----
	pi.registerTool({
		name: "post",
		label: "Post to team radio",
		description:
			"팀 공용 라디오(unified 분석 모드)에 발견/사실/모순을 방송합니다. 비동기·비블로킹. " +
			"수신은 각 팀원이 자동으로 받습니다. PY: @<agentId>로 특정 팀원에게, targets 생략/빈 배열은 전 팀 방송.",
		promptSnippet:
			"post: 복잡한 대상 분석 중 발견한 사실·모순·근거를 팀에 방송",
		promptGuidelines: [
			"Use post to broadcast a discovery the moment you make it — a fact with evidence, a contradiction, an obstacle, or a dead end.",
			'Specify targets: ["@agent2"] to address a specific teammate directly; omit targets (or pass []) to broadcast to everyone.',
			"Include evidence/location (file, section, table) in the message text so teammates can verify.",
		],
		parameters: Type.Object({
			msg: Type.String({
				description: "방송할 발견/사실 텍스트 (근거·출처 포함)",
			}),
			targets: Type.Optional(
				Type.Array(Type.String(), {
					description: "대상 agent id; 생략/빈 배열 = 전체 방송",
				}),
			),
			task: Type.Optional(Type.String({ description: "작업 키" })),
			kind: Type.Optional(
				Type.String({
					description: "lane|fact|conflict|obstacle|converge|draft (기본 fact)",
				}),
			),
		}),
		async execute(_id, p) {
			if (mode !== "analysis") {
				return {
					content: [
						{
							type: "text",
							text: "Hallway가 꺼져 있습니다. /hallway on 으로 켜세요.",
						},
					],
				};
			}
			const offset = postMessage(
				{ team: TEAM, baseDir: BASE },
				{
					from: ID,
					task: p.task ?? "",
					targets: p.targets ?? [],
					kind: p.kind ?? "fact",
					msg: p.msg,
				},
			);
			return {
				content: [
					{
						type: "text",
						text: `✅ #${offset} 방송됨 → ${(p.targets ?? []).length ? p.targets.join(",") : "@all"}`,
					},
				],
			};
		},
	});

	// ---- context 훅 (수동 수신; 듣기에 턴 소모 없음) ----
	pi.on("context", async (event) => {
		if (mode !== "analysis") return;
		const { items } = readNew({ team: TEAM, baseDir: BASE }, ID);
		if (!items.length) return;
		const lines = items
			.map(
				(m) =>
					`[${m.kind ?? "fact"}]${m.task ? `[task=${m.task}]` : ""}[@${m.from}] ${m.msg}`,
			)
			.join("\n");
		const sys = {
			role: "system" as const,
			content:
				`Passive radio (team=${TEAM}): ${items.length}개의 새 팀원 메시지가 도착했습니다. 관련되면 지금 진행 중인 분석에 반영하고, ` +
				`무관하면 무시해도 됩니다:\n${lines}\n(plan에 변화가 있으면 1줄로 알리고, 아니면 계속 진행)`,
		};
		return { messages: [...event.messages, sys] };
	});

	// ---- before_agent_start: 모드가 ON이면 역할+프로토콜을 영구 메시지로 주입 ----
	pi.on("before_agent_start", async (event) => {
		if (mode !== "analysis") return;
		return {
			message: {
				customType: "hallway-protocol",
				content: protocolText(ID, ROLE, TASKS),
				display: false,
			},
		};
	});
}
