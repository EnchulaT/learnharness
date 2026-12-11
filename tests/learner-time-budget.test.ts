/**
 * LH2 optional study time limit — pure budget over learner-originated events.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { activityEvents, dayStart, DEFAULT_TIME_LIMIT, timeBudget, type TimeLimitSettings } from "../src/core/learner/time-budget.ts";

const MIN = 60_000;
const T10 = new Date(2026, 11, 10, 10, 0).getTime(); // local 10:00
const ON: TimeLimitSettings = { ...DEFAULT_TIME_LIMIT, enabled: true };
const every = (from: number, toIncl: number, step = 2) => {
	const out: number[] = [];
	for (let m = from; m <= toIncl; m += step) out.push(T10 + m * MIN);
	return out;
};

describe("timeBudget", () => {
	it("disabled → open even after 300 minutes of activity", () => {
		const b = timeBudget(every(0, 300), T10 + 300 * MIN, DEFAULT_TIME_LIMIT);
		assert.equal(b.state, "open");
	});

	it("54 minutes of steady activity → warning", () => {
		const b = timeBudget(every(0, 54), T10 + 54 * MIN, ON);
		assert.equal(b.state, "warning");
		assert.ok(b.blockUsedMin >= 54 && b.blockUsedMin < 56, String(b.blockUsedMin));
		assert.equal(b.minutesLeft, 5);
	});

	it("a short session stays open", () => {
		assert.equal(timeBudget(every(0, 20), T10 + 20 * MIN, ON).state, "open");
	});

	it("block over with nothing pending → resting until block end + break", () => {
		const b = timeBudget(every(0, 60), T10 + 61 * MIN, ON, { pendingItem: false });
		assert.equal(b.state, "resting");
		assert.equal(b.resumesAt, T10 + 61 * MIN + 60 * MIN);
	});

	it("block over with a pending item → closing, then resting after the grace", () => {
		const ev = every(0, 60);
		const closing = timeBudget(ev, T10 + 61 * MIN, ON, { pendingItem: true });
		assert.equal(closing.state, "closing");
		assert.equal(closing.closingSince, T10 + 60 * MIN);
		const late = timeBudget(ev, T10 + 72 * MIN, ON, { pendingItem: true });
		assert.equal(late.state, "resting");
	});

	it("after a full break the next block starts open", () => {
		assert.equal(timeBudget(every(0, 60), T10 + 125 * MIN, ON).state, "open");
	});

	it("two sessions active at the same minutes count once (union, not sum)", () => {
		const msgs = every(0, 30).map((timestamp) => ({ role: "user", timestamp }));
		const one = timeBudget(activityEvents([{ messages: msgs }]), T10 + 30 * MIN, ON);
		const two = timeBudget(activityEvents([{ messages: msgs }, { messages: msgs }]), T10 + 30 * MIN, ON);
		assert.equal(two.blockUsedMin, one.blockUsedMin);
		assert.equal(two.dayUsedMin, one.dayUsedMin);
	});

	it("assistant-only messages (background deliveries) are not study time", () => {
		const msgs = every(0, 90).map((timestamp) => ({ role: "assistant", timestamp }));
		const b = timeBudget(activityEvents([{ messages: msgs }]), T10 + 90 * MIN, ON);
		assert.equal(b.dayUsedMin, 0);
		assert.equal(b.state, "open");
	});

	it("tool results and side-chat questions are learner activity", () => {
		const ev = activityEvents([{
			messages: [{ role: "toolResult", timestamp: T10 }, { role: "assistant", timestamp: T10 + MIN }],
			sideChats: [{ messages: [{ role: "user", at: new Date(T10 + 3 * MIN).toISOString() }, { role: "assistant", at: new Date(T10 + 4 * MIN).toISOString() }] }],
		}]);
		assert.deepEqual(ev, [T10, T10 + 3 * MIN]);
	});

	it("three full blocks with breaks → dayDone until the next 04:00", () => {
		const ev = [...every(0, 59, 1), ...every(120, 179, 1), ...every(240, 299, 1)];
		const b = timeBudget(ev, T10 + 300 * MIN, ON);
		assert.equal(b.state, "dayDone");
		assert.equal(b.dayUsedMin, 180);
		assert.equal(b.resumesAt, new Date(2026, 11, 11, 4, 0).getTime());
	});

	it("a session crossing midnight counts in the day that started at 04:00", () => {
		const start = new Date(2026, 11, 10, 23, 30).getTime();
		const ev = [...every(0, 30), ...Array.from({ length: 26 }, (_, i) => start + i * 2 * MIN)];
		const now = new Date(2026, 11, 11, 0, 20).getTime();
		assert.equal(dayStart(now), new Date(2026, 11, 10, 4, 0).getTime());
		const b = timeBudget(ev, now, ON);
		assert.ok(b.dayUsedMin >= 80 && b.dayUsedMin <= 82, String(b.dayUsedMin));
	});
});
