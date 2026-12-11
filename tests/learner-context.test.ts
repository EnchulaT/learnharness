/** LH2 — learner-record block and overrides validation. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderLearnerContext } from "../src/core/learner/context.ts";
import { mergeLearnerOverrides, parseLearnerOverrides, LearnerOverridesError } from "../src/core/learner/overrides.ts";
import type { KcState, LearnerState } from "../src/core/learner/state.ts";
import { DAY_MS } from "../src/core/learner/params.ts";

const kc = (i: number, extra: Partial<KcState> = {}): KcState => ({
	kcId: `kc-${i}`, label: `Skill ${i}`, kind: "execute", level: 1, support: 1, attempts: 1, correctUnassisted: 1,
	lapses: 0, firstSeen: 0, lastSeen: 0, nextDue: null, errors: {}, delayedSessions: 0, transfers: 0, ...extra,
});
const state = (kcs: KcState[], due: KcState[] = []): LearnerState => ({ kcs, due, calibration: null, firstAttemptUnassistedByWeek: [] });

describe("renderLearnerContext", () => {
	it("says there is no record yet when empty", () => {
		assert.match(renderLearnerContext(state([]), 0), /No record yet/);
	});
	it("lists due reviews first, at most three, without counting the backlog loudly", () => {
		const due = [1, 2, 3, 4].map((i) => kc(i, { nextDue: 0 }));
		const text = renderLearnerContext(state(due, due), 2 * DAY_MS);
		assert.match(text, /Due for review/);
		assert.equal((text.split("### Known")[0]!.match(/`kc-\d`/g) ?? []).length, 3);
		assert.match(text, /1 more due/);
	});
	it("truncates known skills to 40 and shows errors and level", () => {
		const many = Array.from({ length: 45 }, (_, i) => kc(i, i === 0 ? { errors: { misconception: 2 }, level: 2 } : {}));
		const text = renderLearnerContext(state(many), 0);
		assert.match(text, /5 older skills omitted/);
		assert.match(text, /N2 retained · support S1 · errors: misconception×2/);
	});
	it("suggests a playbook from the kind", () => {
		const text = renderLearnerContext(state([kc(1), kc(2, { kind: "recall" })]), 0);
		assert.match(text, /`kc-1` · Skill 1 · execute \(P2\)/);
		assert.match(text, /`kc-2` · Skill 2 · recall \(P3\)/);
	});
	it("adds the no-net rule when asked", () => {
		assert.match(renderLearnerContext(state([]), 0, { noNet: true }), /no-net session/);
	});
});

describe("learner overrides", () => {
	it("parses valid patches and rejects bad kinds and labels", () => {
		assert.deepEqual(parseLearnerOverrides({ kcs: { a: { kind: "recall" } } }), { kcs: { a: { kind: "recall" } } });
		assert.throws(() => parseLearnerOverrides({ kcs: { a: { kind: "vibes" } } }), LearnerOverridesError);
		assert.throws(() => parseLearnerOverrides({ kcs: { a: { label: "" } } }), LearnerOverridesError);
		assert.throws(() => parseLearnerOverrides({ resetAt: "yesterday" }), LearnerOverridesError);
	});
	it("merges field by field and keeps resetAt", () => {
		const merged = mergeLearnerOverrides({ resetAt: 5, kcs: { a: { label: "A" } } }, { kcs: { a: { kind: "recall" }, b: { label: "B" } } });
		assert.deepEqual(merged, { resetAt: 5, kcs: { a: { label: "A", kind: "recall" }, b: { label: "B" } } });
	});
});

describe("renderLearnerContext — notebook questions", () => {
	const q = (id: string, text: string) => ({ id, text, createdAt: 0, origin: "learner" as const, status: "open" as const });
	it("lists the given questions in order under their own heading", () => {
		const text = renderLearnerContext(state([kc(1)]), 0, { questions: [q("q2", "¿Primera?"), q("q1", "¿Segunda?")] });
		assert.match(text, /### Open questions from the learner's notebook/);
		assert.ok(text.indexOf("¿Primera?") < text.indexOf("¿Segunda?"));
		assert.match(text, /`q2`/);
	});
	it("omits the section when there are none, even with no record yet", () => {
		assert.doesNotMatch(renderLearnerContext(state([kc(1)]), 0, { questions: [] }), /Open questions/);
		assert.match(renderLearnerContext(state([]), 0, { questions: [q("q1", "¿Algo?")] }), /¿Algo\?/);
	});
});

describe("renderLearnerContext — tasks", () => {
	it("lists an overdue task under ### Tasks", () => {
		const now = 10 * DAY_MS;
		const text = renderLearnerContext(state([kc(1)]), now, { tasks: [{
			id: "t1", kind: "summary", kcIds: ["kc-1"], createdAt: 0, dueAt: 8 * DAY_MS, status: "assigned", submissions: [], reviews: [],
			brief: { topic: "Fotosíntesis C4", guidingQuestion: "¿Por qué?", sourceType: "artículo", searchHints: [], withCraap: false },
		}] });
		const section = text.split("### Tasks")[1] ?? "";
		assert.match(section, /`t1` · summary · Fotosíntesis C4 · overdue since 1970-01-09/);
	});
});
