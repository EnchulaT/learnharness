/** Camino propio, Parte 3 — the open-question notebook: records, context selection, store, reset, export. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { parseQuestions, questionsForContext } from "../src/core/learner/questions.ts";
import type { OpenQuestion } from "../src/core/learner/types.ts";
import { learnerQuestionsStore } from "../src/store/learner.ts";
import { createLearnerService } from "../src/server/learner.ts";
import type { LearnerOverrides } from "../src/core/learner/types.ts";
import { DAY_MS } from "../src/core/learner/params.ts";

const NOW = Date.UTC(2026, 11, 10);
const q = (o: Partial<OpenQuestion> & { id: string }): OpenQuestion => ({ text: `¿${o.id}?`, createdAt: NOW - 30 * DAY_MS, origin: "learner", status: "open", ...o });

describe("parseQuestions", () => {
	it("drops malformed entries and empty text", () => {
		const out = parseQuestions([q({ id: "a" }), { ...q({ id: "b" }), text: "  " }, { id: "c" }, "x", null, { ...q({ id: "d" }), status: "weird" }]);
		assert.deepEqual(out.map((x) => x.id), ["a"]);
	});
	it("a non-array reads as empty", () => {
		assert.deepEqual(parseQuestions({}), []);
	});
});

describe("questionsForContext", () => {
	it("due first (by revisitAt), then open ones sharing a KC; caps at 3; ignores answered/dropped", () => {
		const qs = [
			q({ id: "related", kcIds: ["kc1"] }),
			q({ id: "due-late", revisitAt: NOW - 1 * DAY_MS }),
			q({ id: "due-early", revisitAt: NOW - 5 * DAY_MS }),
			q({ id: "answered", revisitAt: NOW - 9 * DAY_MS, status: "answered" }),
			q({ id: "dropped", kcIds: ["kc1"], status: "dropped" }),
			q({ id: "future", revisitAt: NOW + DAY_MS }),
			q({ id: "related2", kcIds: ["kc1"] }),
		];
		assert.deepEqual(questionsForContext(qs, ["kc1"], NOW).map((x) => x.id), ["due-early", "due-late", "related"]);
	});
	it("unrelated, not-due questions stay out", () => {
		assert.deepEqual(questionsForContext([q({ id: "x", revisitAt: NOW + DAY_MS })], ["kc1"], NOW), []);
	});
});

describe("learnerQuestionsStore", () => {
	it("round-trips through a file and reads missing as empty", () => {
		const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lh-q-")), "learner", "questions.json");
		assert.deepEqual(learnerQuestionsStore.read(file), []);
		learnerQuestionsStore.write([q({ id: "a", kcIds: ["k"] })], file);
		assert.deepEqual(learnerQuestionsStore.read(file), [q({ id: "a", kcIds: ["k"] })]);
	});
});

describe("learner service — questions", () => {
	function harness() {
		let overrides: LearnerOverrides = {};
		let questions: OpenQuestion[] = [q({ id: "a" })];
		const svc = createLearnerService({
			listChats: () => [], getChat: () => null,
			readOverrides: () => overrides, writeOverrides: (o) => { overrides = o; },
			readQuestions: () => questions, writeQuestions: (qs) => { questions = qs; },
			now: () => NOW,
		});
		return { svc, questions: () => questions };
	}
	it("saveQuestion upserts by id through the port", () => {
		const h = harness();
		h.svc.work.saveQuestion(q({ id: "b" }));
		h.svc.work.saveQuestion({ ...q({ id: "a" }), status: "answered" });
		assert.deepEqual(h.questions().map((x) => [x.id, x.status]), [["a", "answered"], ["b", "open"]]);
		assert.equal(h.svc.work.listQuestions().length, 2);
	});
	it("a reset empties the notebook", () => {
		const h = harness();
		h.svc.updateOverrides({ resetAt: NOW });
		assert.deepEqual(h.questions(), []);
	});
	it("the export carries a questions array", () => {
		const h = harness();
		const record = h.svc.exportRecord();
		assert.ok(Array.isArray(record.questions));
		assert.equal(record.questions.length, 1);
	});
});
