const assert = require("node:assert/strict");
const { test } = require("node:test");
const { gradeDomc, answerProblems, questionProblems, order } = require("../src/backend.cjs");

const payload = { options: ["a", "b", "c", "d"], correctIndex: 2 };
const seen = (...pairs) => ({ seen: pairs.map(([option, accept]) => ({ option, accept })) });

test("accepting the correct option is correct; accepting a distractor is wrong", () => {
	assert.deepEqual(gradeDomc(payload, seen([0, false], [2, true])), { correct: true, accepted: 2, shown: 2 });
	assert.deepEqual(gradeDomc(payload, seen([1, true])), { correct: false, accepted: 1, shown: 1 });
});
test("rejecting the correct option is wrong", () => {
	assert.deepEqual(gradeDomc(payload, seen([3, false], [2, false])), { correct: false, accepted: null, shown: 2 });
});
test("answers must stop exactly at the stopping point", () => {
	assert.ok(answerProblems(payload, seen([0, false])).length > 0, "unfinished");
	assert.ok(answerProblems(payload, seen([1, true], [2, true])).length > 0, "continues after an accept");
	assert.ok(answerProblems(payload, seen([0, false], [0, true])).length > 0, "repeats an option");
	assert.ok(answerProblems(payload, seen([7, true])).length > 0, "unknown option");
	assert.deepEqual(answerProblems(payload, seen([2, true])), []);
});
test("questions need 3–6 distinct options and a valid correct index", () => {
	assert.deepEqual(questionProblems(payload), []);
	assert.ok(questionProblems({ options: ["a", "b"], correctIndex: 0 }).length > 0);
	assert.ok(questionProblems({ options: ["a", "a", "b"], correctIndex: 0 }).length > 0);
	assert.ok(questionProblems({ options: ["a", "b", "c"], correctIndex: 3 }).length > 0);
});
test("order is a stable permutation per question id", () => {
	const o = order("q-123", 5);
	assert.deepEqual([...o].sort(), [0, 1, 2, 3, 4]);
	assert.deepEqual(order("q-123", 5), o);
});

test("the browser renderer mirrors the order and the stop rule", async () => {
	const main = await import("../src/main.js");
	for (const id of ["a", "q-123", "chat_x:7"]) assert.deepEqual(main.order(id, 6), order(id, 6));
	assert.equal(main.finished(payload, [{ option: 0, accept: false }]), false);
	assert.equal(main.finished(payload, [{ option: 2, accept: false }]), true);
	assert.equal(main.finished(payload, [{ option: 1, accept: true }]), true);
});
