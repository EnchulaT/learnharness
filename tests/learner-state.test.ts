/**
 * LH2 learner engine — derived mastery, support, schedule, calibration.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveLearnerState } from "../src/core/learner/state.ts";
import type { Observation } from "../src/core/learner/types.ts";
import { DAY_MS, HOUR_MS } from "../src/core/learner/params.ts";

const T0 = Date.UTC(2026, 10, 2); // a Monday
const ob = (o: Partial<Observation> & { ts: number; sessionId: string }): Observation => ({
	sessionKind: "teaching", kcId: "kc", kcLabel: "KC", kcKind: "execute", source: "quiz",
	correct: true, dontKnow: false, assisted: false, ...o,
});
const kcOf = (obs: Observation[], now = T0 + 60 * DAY_MS) => deriveLearnerState(obs, now).kcs.find((k) => k.kcId === "kc")!;

describe("deriveLearnerState — levels", () => {
	it("three correct answers in ONE session stay at N1 (successive relearning, not massed success)", () => {
		const k = kcOf([1, 2, 3].map((i) => ob({ ts: T0 + i * 60_000, sessionId: "s1" })));
		assert.equal(k.level, 1);
	});
	it("unaided delayed successes in three spaced sessions reach N2", () => {
		const k = kcOf([
			ob({ ts: T0, sessionId: "s1" }),
			ob({ ts: T0 + 1 * DAY_MS, sessionId: "s2" }),
			ob({ ts: T0 + 3 * DAY_MS, sessionId: "s3" }),
			ob({ ts: T0 + 7 * DAY_MS, sessionId: "s4" }),
		]);
		assert.equal(k.level, 2);
		assert.equal(k.delayedSessions, 3);
	});
	it("delayed sessions closer than the minimum gap count once", () => {
		const k = kcOf([
			ob({ ts: T0, sessionId: "s1" }),
			ob({ ts: T0 + 1 * DAY_MS, sessionId: "s2" }),
			ob({ ts: T0 + 1 * DAY_MS + 2 * HOUR_MS, sessionId: "s3" }),
			ob({ ts: T0 + 1 * DAY_MS + 4 * HOUR_MS, sessionId: "s4" }),
		]);
		assert.equal(k.delayedSessions, 1);
		assert.equal(k.level, 1);
	});
	it("a same-day second session is not delayed", () => {
		const k = kcOf([ob({ ts: T0, sessionId: "s1" }), ob({ ts: T0 + 2 * HOUR_MS, sessionId: "s2" })]);
		assert.equal(k.delayedSessions, 0);
	});
	it("assisted and unverified successes do not raise the level", () => {
		const k = kcOf([
			ob({ ts: T0, sessionId: "s1", assisted: true }),
			ob({ ts: T0 + DAY_MS, sessionId: "s2", source: "recall", quoteVerified: false }),
		]);
		assert.equal(k.level, 0);
	});
	it("transfer successes after N2 reach N3, a composition success N4", () => {
		const base = [0, 1, 3, 7].map((d, i) => ob({ ts: T0 + d * DAY_MS, sessionId: `s${i}` }));
		const k3 = kcOf([...base,
			ob({ ts: T0 + 10 * DAY_MS, sessionId: "p1", sessionKind: "practice", source: "problem", mode: "discrimination" }),
			ob({ ts: T0 + 12 * DAY_MS, sessionId: "p2", sessionKind: "practice", source: "problem", mode: "discrimination" }),
		]);
		assert.equal(k3.level, 3);
		const k4 = kcOf([...base,
			ob({ ts: T0 + 10 * DAY_MS, sessionId: "p1", source: "problem", mode: "discrimination" }),
			ob({ ts: T0 + 12 * DAY_MS, sessionId: "p2", source: "problem", mode: "composition" }),
		]);
		assert.equal(k4.level, 4);
	});
	it("a delayed miss at N2+ lapses to N1", () => {
		const k = kcOf([
			...[0, 1, 3, 7].map((d, i) => ob({ ts: T0 + d * DAY_MS, sessionId: `s${i}` })),
			ob({ ts: T0 + 20 * DAY_MS, sessionId: "s9", correct: false }),
		]);
		assert.equal(k.level, 1);
		assert.equal(k.lapses, 1);
	});
	it("untagged observations never become KCs", () => {
		const s = deriveLearnerState([ob({ ts: T0, sessionId: "s1", kcId: "untagged:s1" })], T0);
		assert.equal(s.kcs.length, 0);
	});
});

describe("deriveLearnerState — support", () => {
	it("starts at S1, drops after two misses, rises after two unaided successes", () => {
		assert.equal(kcOf([ob({ ts: T0, sessionId: "s1" })]).support, 1);
		assert.equal(kcOf([ob({ ts: T0, sessionId: "s1", correct: false }), ob({ ts: T0 + 1, sessionId: "s1", correct: false })]).support, 0);
		assert.equal(kcOf([ob({ ts: T0, sessionId: "s1" }), ob({ ts: T0 + 1, sessionId: "s1" })]).support, 2);
	});
});

describe("deriveLearnerState — schedule", () => {
	it("intervals grow 1 → 2.5 → 6.25 days, capped at 9", () => {
		const due = (days: number[]) => {
			const obs = days.map((d, i) => ob({ ts: T0 + d * DAY_MS, sessionId: `s${i}` }));
			const k = kcOf(obs);
			return (k.nextDue! - k.lastSeen) / DAY_MS;
		};
		assert.equal(due([0]), 1);
		assert.equal(due([0, 1]), 2.5);
		assert.equal(due([0, 1, 4]), 6.25);
		assert.equal(due([0, 1, 4, 11]), 9);
	});
	it("a miss resets to one day; an assisted success is due by the next session", () => {
		const miss = kcOf([ob({ ts: T0, sessionId: "s1" }), ob({ ts: T0 + DAY_MS, sessionId: "s2" }), ob({ ts: T0 + 4 * DAY_MS, sessionId: "s3", correct: false })]);
		assert.equal((miss.nextDue! - miss.lastSeen) / DAY_MS, 1);
		const assisted = kcOf([ob({ ts: T0, sessionId: "s1" }), ob({ ts: T0 + 1000, sessionId: "s1", assisted: true })]);
		assert.equal((assisted.nextDue! - assisted.lastSeen) / HOUR_MS, 20);
	});
	it("a KC never answered correctly is not scheduled; due lists overdue KCs", () => {
		assert.equal(kcOf([ob({ ts: T0, sessionId: "s1", correct: false })]).nextDue, null);
		const s = deriveLearnerState([ob({ ts: T0, sessionId: "s1" })], T0 + 2 * DAY_MS);
		assert.deepEqual(s.due.map((k) => k.kcId), ["kc"]);
		assert.deepEqual(deriveLearnerState([ob({ ts: T0, sessionId: "s1" })], T0 + HOUR_MS).due, []);
	});
});

describe("deriveLearnerState — calibration, overrides, reset", () => {
	it("calibration is null under 20 judgments and computed above", () => {
		const few = Array.from({ length: 5 }, (_, i) => ob({ ts: T0 + i, sessionId: "s", confidence: 80 }));
		assert.equal(deriveLearnerState(few, T0).calibration, null);
		const many = Array.from({ length: 20 }, (_, i) => ob({ ts: T0 + i, sessionId: "s", confidence: 80, correct: i % 2 === 0 }));
		const c = deriveLearnerState(many, T0).calibration!;
		assert.equal(c.n, 20);
		assert.ok(Math.abs(c.bias - 0.3) < 1e-9);
		assert.ok(Math.abs(c.brier - 0.34) < 1e-9);
	});
	it("overrides rename and re-kind a KC; resetAt drops earlier evidence", () => {
		const obs = [ob({ ts: T0, sessionId: "s1" }), ob({ ts: T0 + 5 * DAY_MS, sessionId: "s2" })];
		const k = deriveLearnerState(obs, T0 + 6 * DAY_MS, { kcs: { kc: { label: "Nuevo", kind: "recall" } } }).kcs[0]!;
		assert.deepEqual([k.label, k.kind], ["Nuevo", "recall"]);
		const reset = deriveLearnerState(obs, T0 + 6 * DAY_MS, { resetAt: T0 + DAY_MS }).kcs[0]!;
		assert.equal(reset.attempts, 1);
	});
	it("first-attempt-unaided rate is grouped by week", () => {
		const s = deriveLearnerState([
			ob({ ts: T0, sessionId: "s1" }), ob({ ts: T0 + 1000, sessionId: "s1", correct: false }),
			ob({ ts: T0 + 8 * DAY_MS, sessionId: "s2", correct: false }),
		], T0 + 9 * DAY_MS);
		assert.deepEqual(s.firstAttemptUnassistedByWeek.map((w) => [w.rate, w.n]), [[1, 1], [0, 1]]);
	});
});

describe("deriveLearnerState — transfer from teaching questions", () => {
	// N2 first: unaided delayed successes in four spaced sessions.
	const n2 = () => [
		ob({ ts: T0, sessionId: "s1" }),
		ob({ ts: T0 + 1 * DAY_MS, sessionId: "s2" }),
		ob({ ts: T0 + 3 * DAY_MS, sessionId: "s3" }),
		ob({ ts: T0 + 7 * DAY_MS, sessionId: "s4" }),
	];
	it("two unaided near-transfer successes on an N2 skill reach N3", () => {
		const k = kcOf([...n2(),
			ob({ ts: T0 + 10 * DAY_MS, sessionId: "s5", transfer: "near" }),
			ob({ ts: T0 + 12 * DAY_MS, sessionId: "s6", transfer: "near" }),
		]);
		assert.equal(k.transfers, 2);
		assert.equal(k.level, 3);
	});
	it("a transfer success below N2 does not count as transfer", () => {
		const k = kcOf([ob({ ts: T0, sessionId: "s1" }), ob({ ts: T0 + 1 * DAY_MS, sessionId: "s2", transfer: "near" })]);
		assert.equal(k.transfers, 0);
		assert.equal(k.level, 1);
	});
	it("far transfer at N3 reaches N4", () => {
		const k = kcOf([...n2(),
			ob({ ts: T0 + 10 * DAY_MS, sessionId: "s5", transfer: "near" }),
			ob({ ts: T0 + 12 * DAY_MS, sessionId: "s6", transfer: "near" }),
			ob({ ts: T0 + 20 * DAY_MS, sessionId: "s7", transfer: "far" }),
		]);
		assert.equal(k.level, 4);
	});
});
