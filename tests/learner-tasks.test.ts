/** Camino propio, Parte 4 — reading/research tasks: briefs, criteria, transitions, store, reset. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { briefProblems, canPropose, criteriaFor, observationsFromTasks, parseTasks, tasksForContext, transition, TASK_CRITERIA } from "../src/core/learner/tasks.ts";
import type { LearnerTask, TaskBrief } from "../src/core/learner/types.ts";
import { learnerTasksStore } from "../src/store/learner.ts";
import { createLearnerService } from "../src/server/learner.ts";
import type { LearnerOverrides } from "../src/core/learner/types.ts";
import { DAY_MS, HOUR_MS } from "../src/core/learner/params.ts";

const NOW = Date.UTC(2026, 11, 10, 15);
const brief = (o: Partial<TaskBrief> = {}): TaskBrief => ({
	topic: "La fotosíntesis en plantas C4", guidingQuestion: "¿Por qué las C4 pierden menos agua?", sourceType: "artículo de divulgación", searchHints: ["revistas de botánica", "palabras: anatomía Kranz"], withCraap: true, ...o,
});
const task = (o: Partial<LearnerTask> & { id: string }): LearnerTask => ({
	kind: "summary", kcIds: ["c4"], brief: brief(), createdAt: NOW - DAY_MS, status: "assigned", submissions: [], reviews: [], ...o,
});

describe("briefProblems", () => {
	it("flags a URL, a www. host and a DOI anywhere in the brief", () => {
		assert.ok(briefProblems(brief({ searchHints: ["mira https://x.org/a"] })).some((p) => /searchHints/.test(p)));
		assert.ok(briefProblems(brief({ sourceType: "www.example.com" })).some((p) => /sourceType/.test(p)));
		assert.ok(briefProblems(brief({ guidingQuestion: "¿Qué dice 10.1038/nature12373?" })).some((p) => /guidingQuestion/.test(p)));
	});
	it("requires topic and guiding question", () => {
		assert.ok(briefProblems(brief({ topic: " " })).some((p) => /topic/.test(p)));
		assert.ok(briefProblems(brief({ guidingQuestion: "" })).some((p) => /guidingQuestion/.test(p)));
		assert.deepEqual(briefProblems(brief()), []);
	});
});

describe("canPropose", () => {
	it("false with three open tasks; proposed/done/dropped do not count", () => {
		const open = ["assigned", "submitted", "revising"].map((status, i) => task({ id: `t${i}`, status: status as LearnerTask["status"] }));
		assert.equal(canPropose(open), false);
		assert.equal(canPropose([...open.slice(0, 2), task({ id: "p", status: "proposed" }), task({ id: "d", status: "done" })]), true);
	});
});

describe("transition", () => {
	it("refuses assigned → reviewed", () => {
		assert.throws(() => transition(task({ id: "t" }), "reviewed", NOW));
	});
	it("reviewed → revising sets the rewrite 20 h later", () => {
		const t = transition(task({ id: "t", status: "reviewed" }), "revising", NOW);
		assert.equal(t.status, "revising");
		assert.equal(t.revisionAfter, NOW + 20 * HOUR_MS);
	});
	it("proposed → assigned and revising → submitted are allowed", () => {
		assert.equal(transition(task({ id: "t", status: "proposed" }), "assigned", NOW).status, "assigned");
		assert.equal(transition(task({ id: "t", status: "revising" }), "submitted", NOW).status, "submitted");
	});
});

describe("criteria", () => {
	it("a summary with CRAAP ends in the two CRAAP ids", () => {
		const ids = criteriaFor(task({ id: "t" })).map((c) => c.id);
		assert.deepEqual(ids, ["all-main-ideas", "faithful-no-opinion", "follows-order", "own-words", "craap-complete", "craap-justified"]);
	});
	it("without CRAAP only the kind's own criteria", () => {
		assert.deepEqual(criteriaFor(task({ id: "t", kind: "transfer", brief: brief({ withCraap: false }) })).map((c) => c.id), TASK_CRITERIA.transfer.map((c) => c.id));
	});
});

describe("tasksForContext", () => {
	it("overdue assigned, rewrite ready, due today — capped at 3; future and proposed left out", () => {
		const ts = [
			task({ id: "future", dueAt: NOW + 5 * DAY_MS }),
			task({ id: "overdue", dueAt: NOW - DAY_MS }),
			task({ id: "rewrite", status: "revising", revisionAfter: NOW - HOUR_MS }),
			task({ id: "rewrite-later", status: "revising", revisionAfter: NOW + HOUR_MS }),
			task({ id: "proposed", status: "proposed", dueAt: NOW - DAY_MS }),
			task({ id: "today", dueAt: NOW + HOUR_MS }),
			task({ id: "overdue2", dueAt: NOW - 2 * DAY_MS }),
		];
		assert.deepEqual(tasksForContext(ts, NOW).map((t) => t.id), ["overdue2", "overdue", "rewrite"]);
	});
});

describe("parseTasks and the store", () => {
	it("drops malformed tasks", () => {
		assert.deepEqual(parseTasks([task({ id: "ok" }), { id: "bad" }, null]).map((t) => t.id), ["ok"]);
	});
	it("round-trips through a file", () => {
		const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lh-t-")), "learner", "tasks.json");
		assert.deepEqual(learnerTasksStore.read(file), []);
		learnerTasksStore.write([task({ id: "a", dueAt: NOW })], file);
		assert.deepEqual(learnerTasksStore.read(file), [task({ id: "a", dueAt: NOW })]);
	});
	it("a reset empties the tasks; the export carries them", () => {
		let tasks: LearnerTask[] = [task({ id: "a" })];
		let overrides: LearnerOverrides = {};
		const svc = createLearnerService({
			listChats: () => [], getChat: () => null, readOverrides: () => overrides, writeOverrides: (o) => { overrides = o; },
			readTasks: () => tasks, writeTasks: (t) => { tasks = t; }, now: () => NOW,
		});
		assert.equal(svc.exportRecord().tasks.length, 1);
		svc.work.saveTask(task({ id: "b" }));
		assert.equal(svc.work.listTasks().length, 2);
		svc.updateOverrides({ resetAt: NOW });
		assert.deepEqual(tasks, []);
	});
	it("the service merges reviewed tasks into its observations", () => {
		let tasks: LearnerTask[] = [task({ id: "a", status: "done", reviews: [{ at: NOW, sessionId: "p1", questions: ["¿a?", "¿b?"], criteria: [{ id: "c", met: true, quote: "x", quoteVerified: true }] }] })];
		const svc = createLearnerService({
			listChats: () => [], getChat: () => null, readOverrides: () => ({}), writeOverrides: () => {},
			readTasks: () => tasks, writeTasks: (t) => { tasks = t; }, now: () => NOW,
		});
		assert.deepEqual(svc.observations().map((o) => [o.source, o.kcId, o.correct]), [["task", "c4", true]]);
	});
});

describe("observationsFromTasks", () => {
	const review = (met: Array<[boolean, boolean]>, at = NOW) => ({
		at, sessionId: "p1", questions: ["¿a?", "¿b?"],
		criteria: met.map(([m, v], i) => ({ id: `c${i}`, met: m, quoteVerified: v, ...(m ? { quote: "x" } : {}) })),
	});
	it("a reviewed task with every criterion met and verified gives one correct task observation per KC", () => {
		const obs = observationsFromTasks([task({ id: "t1", kcIds: ["a", "b"], status: "done", reviews: [review([[true, true], [true, true]])] })]);
		assert.equal(obs.length, 2);
		assert.deepEqual(obs.map((o) => o.kcId), ["a", "b"]);
		for (const o of obs) {
			assert.equal(o.source, "task");
			assert.equal(o.sessionKind, "practice");
			assert.equal(o.ts, NOW);
			assert.equal(o.sessionId, "p1");
			assert.equal(o.correct, true);
			assert.equal(o.assisted, false);
			assert.equal(o.dontKnow, false);
			assert.equal(o.quoteVerified, true);
			assert.equal(o.transfer, undefined);
		}
	});
	it("one unverified met quote makes the observation not correct", () => {
		const [o] = observationsFromTasks([task({ id: "t1", status: "revising", reviews: [review([[true, true], [true, false]])] })]);
		assert.equal(o!.correct, false);
		assert.equal(o!.quoteVerified, false);
	});
	it("an unmet criterion makes it not correct; each review is its own observation", () => {
		const obs = observationsFromTasks([task({ id: "t1", status: "done", reviews: [review([[false, false]], NOW - DAY_MS), review([[true, true]])] })]);
		assert.deepEqual(obs.map((o) => o.correct), [false, true]);
	});
	it("a transfer task is near transfer and counts on an N2 skill", async () => {
		const { deriveLearnerState } = await import("../src/core/learner/state.ts");
		const T0 = NOW - 30 * DAY_MS;
		const base = [0, 1, 3, 7].map((d, i) => ({ ts: T0 + d * DAY_MS, sessionId: `s${i}`, sessionKind: "teaching" as const, kcId: "c4", source: "quiz" as const, correct: true, dontKnow: false, assisted: false }));
		const obs = observationsFromTasks([task({ id: "t1", kind: "transfer", status: "done", reviews: [review([[true, true]])] })]);
		assert.equal(obs[0]!.transfer, "near");
		const k = deriveLearnerState([...base, ...obs], NOW + DAY_MS).kcs.find((x) => x.kcId === "c4")!;
		assert.equal(k.transfers, 1);
	});
});
