/** LH2 — the deterministic policy: one recommendation, first matching rule wins. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recommend, renderRecommendation } from "../src/core/learner/policy.ts";
import { deriveLearnerState } from "../src/core/learner/state.ts";
import type { Observation } from "../src/core/learner/types.ts";
import { DAY_MS } from "../src/core/learner/params.ts";

const T0 = Date.UTC(2026, 10, 2);
const ob = (o: Partial<Observation> = {}): Observation => ({
	ts: T0, sessionId: "now", sessionKind: "teaching", kcId: "kc", kcLabel: "Cadena", kcKind: "execute",
	source: "quiz", correct: true, dontKnow: false, assisted: false, ...o,
});
const empty = deriveLearnerState([], T0);
const rule = (session: Observation[], state = empty) => recommend(state, session, T0)?.rule ?? null;

describe("recommend", () => {
	it("R1: a miss stated with confidence ≥75", () => {
		assert.equal(rule([ob({ correct: false, confidence: 80 })]), "R1-high-confidence-error");
		assert.notEqual(rule([ob({ correct: false, confidence: 70 })]), "R1-high-confidence-error");
	});
	it("R2: two misses or don't-knows in a row", () => {
		assert.equal(rule([ob({ correct: false }), ob({ correct: false, dontKnow: true })]), "R2-overload");
		assert.equal(rule([ob({ correct: false }), ob()]), null);
	});
	it("R1 outranks R2", () => {
		assert.equal(rule([ob({ correct: false }), ob({ correct: false, confidence: 90 })]), "R1-high-confidence-error");
	});
	it("R3: a correct answer given with confidence <50", () => {
		assert.equal(rule([ob({ confidence: 30 })]), "R3-unsure-correct");
	});
	it("R4: due skills at the opening of a session", () => {
		const state = deriveLearnerState([ob({ sessionId: "old" })], T0 + 3 * DAY_MS);
		const r = recommend(state, [], T0 + 3 * DAY_MS)!;
		assert.equal(r.rule, "R4-open-with-due");
		assert.match(r.action, /Cadena \(kc\)/);
	});
	it("R5: three unaided successes in a row fade support", () => {
		assert.equal(rule([ob(), ob(), ob()]), "R5-fade");
		assert.equal(rule([ob(), ob({ assisted: true }), ob()]), null);
	});
	it("null with no signal; renders a labelled block", () => {
		assert.equal(rule([]), null);
		assert.match(renderRecommendation({ rule: "R5-fade", action: "x" }), /^## Policy recommendation/);
	});
});

describe("R6-transfer", () => {
	// A retained skill (N2): unaided delayed successes in four spaced sessions.
	const retained = (extra: Partial<Observation> = {}) => deriveLearnerState([
		ob({ ts: T0, sessionId: "s1" }),
		ob({ ts: T0 + 1 * DAY_MS, sessionId: "s2" }),
		ob({ ts: T0 + 3 * DAY_MS, sessionId: "s3" }),
		ob({ ts: T0 + 7 * DAY_MS, sessionId: "s4", ...extra }),
	], T0 + 8 * DAY_MS);
	it("fires when a session skill is retained but never transferred", () => {
		const state = retained();
		assert.equal(state.kcs[0]!.level, 2);
		const r = recommend(state, [ob({ ts: T0 + 8 * DAY_MS, correct: false })], T0 + 8 * DAY_MS)!;
		assert.equal(r.rule, "R6-transfer");
		assert.equal(r.action, "A skill in this session is retained but never used in a new context: Cadena (kc). Ask it in a situation from another subject or a new surface, without naming the idea, and tag it transfer — or propose a transfer task.");
	});
	it("does not fire once the skill has a transfer", () => {
		const state = deriveLearnerState([
			ob({ ts: T0, sessionId: "s1" }),
			ob({ ts: T0 + 1 * DAY_MS, sessionId: "s2" }),
			ob({ ts: T0 + 3 * DAY_MS, sessionId: "s3" }),
			ob({ ts: T0 + 7 * DAY_MS, sessionId: "s4" }),
			ob({ ts: T0 + 8 * DAY_MS, sessionId: "s5", transfer: "near" }),
		], T0 + 9 * DAY_MS);
		assert.equal(state.kcs[0]!.transfers, 1);
		assert.notEqual(recommend(state, [ob({ ts: T0 + 9 * DAY_MS, correct: false })], T0 + 9 * DAY_MS)?.rule, "R6-transfer");
	});
	it("R1 still wins when it applies", () => {
		assert.equal(recommend(retained(), [ob({ correct: false, confidence: 90 })], T0 + 8 * DAY_MS)?.rule, "R1-high-confidence-error");
	});
	it("R6 outranks R5", () => {
		const now = T0 + 8 * DAY_MS;
		assert.equal(recommend(retained(), [ob({ ts: now }), ob({ ts: now }), ob({ ts: now })], now)?.rule, "R6-transfer");
	});
});
