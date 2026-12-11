/** Camino propio, Parte 4 — reading/research tasks: briefs, criteria, transitions, store, reset. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { briefProblems, canPropose, criteriaFor, parseTasks, tasksForContext, transition, TASK_CRITERIA } from "../src/core/learner/tasks.ts";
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
});
