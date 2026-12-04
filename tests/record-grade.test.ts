/**
 * LH2 — record_grade validation and the kc field on graded tools.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Value } from "typebox/value";
import { recordGradeTool } from "../src/agent/tools/record-grade.ts";
import { createProberTools, createTeacherTools } from "../src/agent/tools.ts";
import { quizInputBase, explainInputBase } from "../src/core/question-core.ts";
import { practiceProblemInputSchema } from "../src/core/practice-problems.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

const msgs = (...m: unknown[]) => m as LhMessage[];
const store = (messages: LhMessage[]) => ({ getChat: () => ({ messages }) as never });
const recallCall = { id: "a1", role: "assistant", content: [{ type: "toolCall", id: "r1", name: "recall", arguments: {} }], timestamp: 1 };
const quizCall = { id: "a2", role: "assistant", content: [{ type: "toolCall", id: "q1", name: "quiz", arguments: {} }], timestamp: 1 };
const answer = (id: string, details: unknown = { kind: "explain", text: "x" }) => ({ id: `t_${id}`, role: "toolResult", toolCallId: id, toolName: "recall", details, content: [], isError: false, timestamp: 2 });
const grade = { id: "a3", role: "assistant", content: [{ type: "toolCall", id: "g1", name: "record_grade", arguments: { questionId: "r1" } }], timestamp: 3 };
const args = { questionId: "r1", verdict: "correct" as const, quote: "x", assisted: false };

async function run(messages: LhMessage[], input = args) {
	const result = await recordGradeTool({ chatId: "c", chatStore: store(messages) }).execute("call", input, undefined as never);
	return (result.content[0] as { text: string }).text;
}

describe("record_grade", () => {
	it("records a verdict on an answered recall", async () => {
		assert.equal(await run(msgs(recallCall, answer("r1"))), "Recorded.");
	});
	it("rejects an unknown question id", async () => {
		assert.match(await run(msgs(recallCall, answer("r1")), { ...args, questionId: "zz" }), /matches no question/);
	});
	it("rejects grading an unanswered question", async () => {
		assert.match(await run(msgs(recallCall)), /no learner answer/);
	});
	it("rejects a quiz (the app grades those)", async () => {
		assert.match(await run(msgs(quizCall, answer("q1")), { ...args, questionId: "q1" }), /graded by the app/);
	});
	it("rejects a second grade of the same answer", async () => {
		assert.match(await run(msgs(recallCall, answer("r1"), grade)), /already graded/);
	});
	it("rejects a dismissed answer and an empty quote", async () => {
		assert.match(await run(msgs(recallCall, answer("r1", { dismissed: true }))), /no learner answer/);
		assert.match(await run(msgs(recallCall, answer("r1")), { ...args, quote: "  " }), /quote is empty/);
	});
	it("is registered for the prober and the teacher even with toggles off", () => {
		const ctx = { chatId: "c", chatStore: store([]) as never, jobStore: {} as never, spawn: () => {}, searchAvailable: false, deliver: () => {} };
		assert.ok("record_grade" in createProberTools(ctx as never, {}));
		assert.ok("record_grade" in createTeacherTools(ctx as never, {}));
	});
});

describe("kc field", () => {
	const kc = { id: "chain-rule", label: "Regla de la cadena", kind: "execute" };
	it("validates on quiz, explain and practice problem inputs", () => {
		assert.ok(Value.Check(quizInputBase, { question: "q", kc, options: [{ label: "a", value: "a" }, { label: "b", value: "b" }], explanation: "e", correctAnswer: "a" }));
		assert.ok(Value.Check(explainInputBase, { question: "q", kc, correctAnswer: "c" }));
		assert.ok(Value.Check(practiceProblemInputSchema, { statement: "s", mode: "recall", kc, modelSolution: "m" }));
	});
	it("rejects an unknown kind", () => {
		assert.ok(!Value.Check(explainInputBase, { question: "q", kc: { ...kc, kind: "vibes" }, correctAnswer: "c" }));
	});
});
