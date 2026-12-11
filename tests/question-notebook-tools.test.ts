/** Camino propio, Parte 3 — note_question / update_question go through the LearnerWorkPort. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { noteQuestionInput, questionNotebookTools } from "../src/agent/tools/questions.ts";
import { createProberTools, createTeacherTools } from "../src/agent/tools.ts";
import { practiceTools } from "../src/agent/tools/practice.ts";
import { listSourceSegments } from "../src/agent/prompt-segments.ts";
import type { LearnerWorkPort } from "../src/core/ports.ts";
import type { OpenQuestion } from "../src/core/learner/types.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
import { DAY_MS, REVISIT_DAYS } from "../src/core/learner/params.ts";

const NOW = Date.UTC(2026, 11, 10);
function fakeWork(initial: OpenQuestion[] = []): LearnerWorkPort & { qs: OpenQuestion[] } {
	const w = {
		qs: [...initial],
		listQuestions: () => w.qs,
		saveQuestion: (q: OpenQuestion) => { const i = w.qs.findIndex((x) => x.id === q.id); if (i < 0) w.qs.push(q); else w.qs[i] = q; },
		listTasks: () => [],
		saveTask: () => {},
		now: () => NOW,
	};
	return w;
}
const userSays = (text: string) => ({ id: "u1", role: "user", content: [{ type: "text", text }], timestamp: 1 }) as unknown as LhMessage;
const tools = (work: LearnerWorkPort, messages: LhMessage[] = []) =>
	questionNotebookTools({ chatId: "chat_a", chatStore: { getChat: () => ({ messages }) as never }, work });
const text = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;

describe("note_question", () => {
	it("saves an open question with the default revisit", async () => {
		const w = fakeWork();
		const r = await tools(w).note_question!.execute("c1", { text: "¿Por qué el cielo es azul?", origin: "learner", kcIds: ["luz"] }, undefined as never);
		assert.ok(!(r as { isError?: boolean }).isError);
		assert.equal(w.qs.length, 1);
		assert.deepEqual({ status: w.qs[0]!.status, origin: w.qs[0]!.origin, sessionId: w.qs[0]!.sessionId, kcIds: w.qs[0]!.kcIds, revisitAt: w.qs[0]!.revisitAt },
			{ status: "open", origin: "learner", sessionId: "chat_a", kcIds: ["luz"], revisitAt: NOW + REVISIT_DAYS * DAY_MS });
	});
	it("rejects empty text", async () => {
		const r = await tools(fakeWork()).note_question!.execute("c1", { text: "  ", origin: "agent" }, undefined as never);
		assert.match(text(r), /text is empty/);
	});
});

describe("update_question", () => {
	const open: OpenQuestion = { id: "q1", text: "¿Por qué?", createdAt: 0, origin: "learner", status: "open" };
	it("answered needs a quote the learner really wrote in this session", async () => {
		const w = fakeWork([open]);
		const r = await tools(w, [userSays("Creo que es por la dispersión de Rayleigh.")]).update_question!.execute("c2", { id: "q1", status: "answered", answerQuote: "la dispersión de Rayleigh" }, undefined as never);
		assert.ok(!(r as { isError?: boolean }).isError, text(r));
		assert.equal(w.qs[0]!.status, "answered");
		assert.equal(w.qs[0]!.answeredAt, NOW);
		assert.equal(w.qs[0]!.answerNote, "la dispersión de Rayleigh");
	});
	it("a quote absent from the learner's messages is invalid input", async () => {
		const w = fakeWork([open]);
		const r = await tools(w, [userSays("no sé")]).update_question!.execute("c2", { id: "q1", status: "answered", answerQuote: "la dispersión" }, undefined as never);
		assert.equal((r as { isError?: boolean }).isError, true);
		assert.equal(w.qs[0]!.status, "open");
	});
	it("accent and spacing differences still verify", async () => {
		const w = fakeWork([open]);
		await tools(w, [userSays("es  por la DISPERSION")]).update_question!.execute("c2", { id: "q1", status: "answered", answerQuote: "por la dispersión" }, undefined as never);
		assert.equal(w.qs[0]!.status, "answered");
	});
	it("open + revisitInDays postpones; unknown ids are invalid", async () => {
		const w = fakeWork([open]);
		await tools(w).update_question!.execute("c3", { id: "q1", status: "open", revisitInDays: 7 }, undefined as never);
		assert.equal(w.qs[0]!.revisitAt, NOW + 7 * DAY_MS);
		const r = await tools(w).update_question!.execute("c3", { id: "nope", status: "open" }, undefined as never);
		assert.equal((r as { isError?: boolean }).isError, true);
	});
});

describe("registration and prompts", () => {
	it("teacher, prober and practice carry the notebook tools when the port is wired", () => {
		const ctx = { chatId: "c", chatStore: { getChat: () => ({ messages: [] }) } as never, jobStore: {} as never, spawn: () => {}, deliver: () => {}, learnerWork: fakeWork() };
		for (const reg of [createProberTools(ctx as never, {}), createTeacherTools(ctx as never, {}), practiceTools(ctx as never)]) {
			assert.ok("note_question" in reg && "update_question" in reg);
		}
	});
	it("the practice prompt composes the notebook doctrine", () => {
		assert.ok(listSourceSegments("practice").some((s) => s.path === "shared/47-question-notebook.md"));
	});
	it("notes a question that came from a task delivery with origin task", async () => {
		const w = fakeWork();
		const r = await tools(w).note_question!.execute("c1", { text: "¿Qué es la anatomía Kranz?", origin: "task" } as never, undefined as never);
		assert.notEqual(r.isError, true);
		assert.equal(w.qs[0]!.origin, "task");
		const origins = (noteQuestionInput.properties.origin as unknown as { anyOf: { const: string }[] }).anyOf.map((o) => o.const);
		assert.deepEqual(origins, ["learner", "agent", "task"]);
	});
});
