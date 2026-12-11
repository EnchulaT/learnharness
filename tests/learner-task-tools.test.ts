/** Camino propio, Parte 4 — propose_task: the AI proposes, the code checks, the learner decides. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { taskTools } from "../src/agent/tools/tasks.ts";
import { createTeacherTools } from "../src/agent/tools.ts";
import { practiceTools } from "../src/agent/tools/practice.ts";
import type { LearnerWorkPort } from "../src/core/ports.ts";
import type { LearnerTask, TaskBrief } from "../src/core/learner/types.ts";
import { DAY_MS } from "../src/core/learner/params.ts";

const NOW = Date.UTC(2026, 11, 10);
const brief: TaskBrief = { topic: "Plantas C4", guidingQuestion: "¿Por qué pierden menos agua?", sourceType: "artículo de divulgación", searchHints: ["anatomía Kranz"], withCraap: true };
function fakeWork(tasks: LearnerTask[] = []): LearnerWorkPort & { tasks: LearnerTask[] } {
	const w = {
		tasks: [...tasks],
		listQuestions: () => [], saveQuestion: () => {},
		listTasks: () => w.tasks,
		saveTask: (t: LearnerTask) => { const i = w.tasks.findIndex((x) => x.id === t.id); if (i < 0) w.tasks.push(t); else w.tasks[i] = t; },
		now: () => NOW,
	};
	return w;
}
const run = (work: LearnerWorkPort, input: Record<string, unknown>) =>
	taskTools({ chatId: "chat_a", chatStore: { getChat: () => ({ messages: [] }) }, work }).propose_task!.execute("c1", input as never, undefined as never);
const text = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;

describe("propose_task", () => {
	it("saves a proposed task; the learner still has to accept it", async () => {
		const w = fakeWork();
		const r = await run(w, { kind: "summary", kcIds: ["c4"], brief, dueInDays: 4 });
		assert.ok(!(r as { isError?: boolean }).isError, text(r));
		assert.equal(w.tasks.length, 1);
		assert.equal(w.tasks[0]!.status, "proposed");
		assert.equal(w.tasks[0]!.dueAt, undefined, "no due date until accepted");
		assert.match(text(r), /accept/i);
	});
	it("a URL in the search hints is invalid input naming the field", async () => {
		const w = fakeWork();
		const r = await run(w, { kind: "summary", kcIds: [], brief: { ...brief, searchHints: ["https://x.org"] } });
		assert.equal((r as { isError?: boolean }).isError, true);
		assert.match(text(r), /searchHints/);
		assert.equal(w.tasks.length, 0);
	});
	it("three open tasks block a new proposal", async () => {
		const open = (id: string): LearnerTask => ({ id, kind: "summary", kcIds: [], brief, createdAt: 0, status: "assigned", submissions: [], reviews: [] });
		const w = fakeWork([open("a"), open("b"), open("c")]);
		const r = await run(w, { kind: "transfer", kcIds: [], brief });
		assert.equal((r as { isError?: boolean }).isError, true);
		assert.match(text(r), /open tasks/);
	});
	it("is registered for the teacher and practice when the port is wired", () => {
		const ctx = { chatId: "c", chatStore: { getChat: () => ({ messages: [] }) } as never, jobStore: {} as never, spawn: () => {}, learnerWork: fakeWork() };
		assert.ok("propose_task" in createTeacherTools(ctx as never, {}));
		assert.ok("propose_task" in practiceTools(ctx as never));
	});
	it("dueInDays is remembered for acceptance", async () => {
		const w = fakeWork();
		await run(w, { kind: "summary", kcIds: [], brief, dueInDays: 5 });
		assert.equal((w.tasks[0] as LearnerTask & { proposedDueInDays?: number }).proposedDueInDays, 5);
		void DAY_MS;
	});
});
