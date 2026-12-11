/** Camino propio, Parte 4 — confirmed transcription and review with verified quotes. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { taskTools } from "../src/agent/tools/tasks.ts";
import { QUESTION_TOOLS } from "../src/core/pending.ts";
import { parseQuestionInput, transcriptionAskInput, transcriptionPrefill } from "../src/core/tool-parts.ts";
import { normalizeForQuote } from "../src/core/learner/observations.ts";
import type { LearnerWorkPort } from "../src/core/ports.ts";
import type { LearnerTask, TaskBrief } from "../src/core/learner/types.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
import { HOUR_MS } from "../src/core/learner/params.ts";

const NOW = Date.UTC(2026, 11, 10, 15);
const brief: TaskBrief = { topic: "Reflexión", guidingQuestion: "¿Qué es reflexionar?", sourceType: "ensayo", searchHints: [], withCraap: false };
const base = (o: Partial<LearnerTask> = {}): LearnerTask => ({ id: "t1", kind: "summary", kcIds: ["k"], brief, createdAt: 0, status: "assigned", submissions: [], reviews: [], ...o });
function fakeWork(task: LearnerTask): LearnerWorkPort & { tasks: LearnerTask[] } {
	const w = {
		tasks: [task], listQuestions: () => [], saveQuestion: () => {},
		listTasks: () => w.tasks,
		saveTask: (t: LearnerTask) => { const i = w.tasks.findIndex((x) => x.id === t.id); if (i < 0) w.tasks.push(t); else w.tasks[i] = t; },
		now: () => NOW,
	};
	return w;
}
const CONFIRMED = "Una reflexion  sobre el texto. El autor dice que pensar es volver sobre lo hecho.";
const transcribeCall = { id: "a1", role: "assistant", content: [{ type: "toolCall", id: "tr1", name: "transcribe_submission", arguments: { taskId: "t1", text: "Una reflecsion sobre el testo." } }], stopReason: "toolUse", timestamp: 1 };
const transcribeAnswer = { id: "r1", role: "toolResult", toolCallId: "tr1", toolName: "transcribe_submission", details: { kind: "ask", text: CONFIRMED, answers: [], dontKnow: false, questionText: "x", answeredAt: "" }, content: [], isError: false, timestamp: 2 };
const msgs = (...m: unknown[]) => m as LhMessage[];
const allCriteria = (met: boolean, quote = "reflexión sobre el texto") => ["all-main-ideas", "faithful-no-opinion", "follows-order", "own-words"].map((id) => ({ id, met, ...(met ? { quote } : {}) }));
const questions = ["¿Qué idea principal falta?", "¿Dónde aparece tu opinión?"];

async function review(messages: LhMessage[], input: Record<string, unknown>, task = base()) {
	const work = fakeWork(task);
	const tools = taskTools({ chatId: "chat_d", chatStore: { getChat: () => ({ messages, taskId: "t1" }) }, work });
	const r = await tools.review_task!.execute("rv", { taskId: "t1", transcriptionId: "tr1", criteria: allCriteria(true), questions, ...input } as never, undefined as never);
	return { r, task: work.tasks[0]!, text: (r.content[0] as { text: string }).text, isError: (r as { isError?: boolean }).isError === true };
}

describe("transcribe_submission", () => {
	it("is a dock question shown as an editable text question", () => {
		assert.ok((QUESTION_TOOLS as readonly string[]).includes("transcribe_submission"));
		const ask = transcriptionAskInput({ taskId: "t1", text: "hola" });
		assert.equal(ask?.question, "¿Esto es lo que escribiste? Corrige lo que haya leído mal y confirma.");
		assert.ok(parseQuestionInput("transcribe_submission", { taskId: "t1", text: "hola" }));
		assert.equal(parseQuestionInput("transcribe_submission", { taskId: "t1" }), undefined);
	});
	it("ends the turn like any question tool", async () => {
		const tools = taskTools({ chatId: "chat_d", chatStore: { getChat: () => ({ messages: [], taskId: "t1" }) }, work: fakeWork(base()) });
		const r = await tools.transcribe_submission!.execute("tr", { taskId: "t1", text: "hola" } as never, undefined as never);
		assert.equal((r as { terminate?: boolean }).terminate, true);
	});
});

describe("review_task", () => {
	it("refuses before the transcription is confirmed", async () => {
		const { isError, text } = await review(msgs(transcribeCall), {});
		assert.ok(isError);
		assert.match(text, /not confirmed yet/);
	});
	it("criteria ids must match the task's exactly, listing the expected ids", async () => {
		const { isError, text } = await review(msgs(transcribeCall, transcribeAnswer), { criteria: [{ id: "thesis", met: true, quote: "x" }] });
		assert.ok(isError);
		assert.match(text, /all-main-ideas, faithful-no-opinion, follows-order, own-words/);
	});
	it("needs 2–5 questions, each a question", async () => {
		assert.ok((await review(msgs(transcribeCall, transcribeAnswer), { questions: ["¿Una sola?"] })).isError);
		assert.ok((await review(msgs(transcribeCall, transcribeAnswer), { questions: ["Falta la tesis.", "¿Y el orden?"] })).isError);
	});
	it("an accented, oddly spaced quote verifies against the confirmed text; all met → done", async () => {
		assert.equal(normalizeForQuote("Reflexión  sobre"), normalizeForQuote(" reflexion sobre"));
		const { isError, task, text } = await review(msgs(transcribeCall, transcribeAnswer), { criteria: allCriteria(true, "Reflexión  sobre el texto") });
		assert.ok(!isError, text);
		assert.equal(task.status, "done");
		assert.equal(task.submissions.length, 1);
		assert.equal(task.submissions[0]!.text, CONFIRMED);
		assert.equal(task.submissions[0]!.transcribed, true);
		assert.ok(task.reviews[0]!.criteria.every((c) => c.met && c.quoteVerified));
	});
	it("an invented quote is stored as not met; the task goes to rewrite 20 h later", async () => {
		const criteria = allCriteria(true);
		criteria[0] = { id: "all-main-ideas", met: true, quote: "una frase que nunca escribió" };
		const { isError, task } = await review(msgs(transcribeCall, transcribeAnswer), { criteria });
		assert.ok(!isError);
		assert.deepEqual(task.reviews[0]!.criteria[0], { id: "all-main-ideas", met: false, quoteVerified: false });
		assert.equal(task.status, "revising");
		assert.equal(task.revisionAfter, NOW + 20 * HOUR_MS);
		assert.deepEqual(task.reviews[0]!.questions, questions);
	});
	it("a transcription is reviewed once", async () => {
		const reviewed = base({ status: "revising", submissions: [{ at: 0, sessionId: "chat_d", text: CONFIRMED, transcribed: true, transcriptionId: "tr1" }] });
		const { isError, text } = await review(msgs(transcribeCall, transcribeAnswer), {}, reviewed);
		assert.ok(isError);
		assert.match(text, /already reviewed/);
	});
	it("has no field for rewritten text", () => {
		const tools = taskTools({ chatId: "c", chatStore: { getChat: () => null }, work: fakeWork(base()) });
		const props = Object.keys((tools.review_task!.parameters as { properties: object }).properties);
		assert.deepEqual(props.sort(), ["criteria", "questions", "taskId", "transcriptionId"]);
	});
});

it("the dock prefills the transcription with the AI's reading", () => {
	assert.equal(transcriptionPrefill({ taskId: "t1", text: "Mi resumen" }), "Mi resumen");
	assert.equal(transcriptionPrefill({ taskId: "t1" }), "");
});

describe("a delivery belongs to its own session", () => {
	it("transcribe_submission and review_task refuse in a session not tied to the task", async () => {
		const work = fakeWork(base());
		const tools = taskTools({ chatId: "chat_other", chatStore: { getChat: () => ({ messages: msgs(transcribeCall, transcribeAnswer) }) }, work });
		const t = await tools.transcribe_submission!.execute("tr", { taskId: "t1", text: "hola" } as never, undefined as never);
		assert.equal((t as { isError?: boolean }).isError, true);
		assert.match((t.content[0] as { text: string }).text, /Progreso → Tareas → Entregar/);
		const r = await tools.review_task!.execute("rv", { taskId: "t1", transcriptionId: "tr1", criteria: allCriteria(true), questions } as never, undefined as never);
		assert.equal((r as { isError?: boolean }).isError, true);
		assert.equal(work.tasks[0]!.reviews.length, 0);
	});
});
