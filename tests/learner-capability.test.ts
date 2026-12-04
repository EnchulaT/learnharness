/** LH2 — grader capability check: kappa, parsing, low-trust graders. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cohenKappa, evaluateGrader, GRADER_FIXTURE, parseVerdicts, graderPrompt, parseGeneratedItems } from "../src/core/learner/capability.ts";
import { deriveLearnerState } from "../src/core/learner/state.ts";
import { observationsFromChat } from "../src/core/learner/observations.ts";
import type { Observation } from "../src/core/learner/types.ts";
import { DAY_MS } from "../src/core/learner/params.ts";

describe("capability", () => {
	it("cohenKappa: perfect, chance and inverse agreement", () => {
		assert.equal(cohenKappa([true, false, true, false], [true, false, true, false]), 1);
		assert.equal(cohenKappa([true, true, false, false], [true, false, true, false]), 0);
		assert.equal(cohenKappa([true, false], [false, true]), -1);
	});
	it("the fixture has 12 Spanish items, balanced", () => {
		assert.equal(GRADER_FIXTURE.length, 12);
		assert.equal(GRADER_FIXTURE.filter((i) => i.correct).length, 6);
		assert.match(graderPrompt(), /12/);
	});
	it("parses verdicts from a JSON reply, tolerating fences; rejects wrong length", () => {
		assert.deepEqual(parseVerdicts("```json\n{\"verdicts\":[true,false]}\n```", 2), [true, false]);
		assert.equal(parseVerdicts("{\"verdicts\":[true]}", 2), null);
		assert.equal(parseVerdicts("nope", 2), null);
	});
	it("evaluateGrader flags kappa < 0.6 as low-trust", () => {
		const truth = GRADER_FIXTURE.map((i) => i.correct);
		assert.equal(evaluateGrader(truth).lowTrust, false);
		assert.equal(evaluateGrader(truth.map((v) => !v)).lowTrust, true);
		assert.equal(evaluateGrader(null).lowTrust, true);
	});
	it("parses generated items (invalid shapes are dropped)", () => {
		const ok = { question: "¿2+2?", options: [{ label: "4", value: "4" }, { label: "5", value: "5" }], correctAnswer: "4", explanation: "suma" };
		assert.equal(parseGeneratedItems(JSON.stringify({ items: [ok, { question: 1 }] })).length, 2);
	});
});

describe("low-trust graders", () => {
	const T0 = Date.UTC(2026, 10, 2);
	const ob = (o: Partial<Observation>): Observation => ({ ts: T0, sessionId: "s", sessionKind: "teaching", kcId: "kc", source: "recall", correct: true, dontKnow: false, assisted: false, quoteVerified: true, ...o });
	it("open-answer grades from a low-trust grader do not raise the level; quizzes still do", () => {
		const recall = [ob({ grader: "x/weak" })];
		assert.equal(deriveLearnerState(recall, T0, {}, { lowTrustGraders: new Set(["x/weak"]) }).kcs[0]!.level, 0);
		assert.equal(deriveLearnerState(recall, T0).kcs[0]!.level, 1);
		const quiz = [ob({ source: "quiz", grader: undefined, quoteVerified: undefined })];
		assert.equal(deriveLearnerState(quiz, T0 + DAY_MS, {}, { lowTrustGraders: new Set(["x/weak"]) }).kcs[0]!.level, 1);
	});
	it("record_grade observations carry the grading model", () => {
		const kc = { id: "k", label: "K", kind: "recall" };
		const obs = observationsFromChat({ id: "c", messages: [
			{ id: "1", role: "assistant", content: [{ type: "toolCall", id: "r", name: "recall", arguments: { kc } }], timestamp: 1 },
			{ id: "2", role: "toolResult", toolCallId: "r", toolName: "recall", details: { kind: "explain", text: "la derivada" }, content: [], isError: false, timestamp: 2 },
			{ id: "3", role: "assistant", provider: "anthropic", model: "claude-x", content: [{ type: "toolCall", id: "g", name: "record_grade", arguments: { questionId: "r", verdict: "correct", quote: "la derivada", assisted: false } }], timestamp: 3 },
		] as never });
		assert.equal(obs[0]!.grader, "anthropic/claude-x");
	});
});
