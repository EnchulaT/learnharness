/** LH2 — the grader capability check against a scripted model. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import { runGraderCheck } from "../src/server/grader-check.ts";
import { GRADER_FIXTURE } from "../src/core/learner/capability.ts";
import type { GraderTrust } from "../src/store/learner.ts";
import type { PiEngine } from "../src/agent/models.ts";

function engineReplying(...texts: string[]): PiEngine {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses(texts.map((t) => fauxAssistantMessage([fauxText(t)])));
	return { model: faux.getModel(), streamFn: (m, c, o) => faux.streamSimple(m, c, o) };
}
const item = (q: string, labels: string[]) => ({ question: q, options: labels.map((l) => ({ label: l, value: l })), correctAnswer: labels[0], explanation: "e" });

it("a faithful grader is trusted and its stored entry carries kappa and valid items", async () => {
	let stored: GraderTrust = {};
	const truth = JSON.stringify({ verdicts: GRADER_FIXTURE.map((i) => i.correct) });
	const items = JSON.stringify({ items: [item("¿A?", ["uno", "dos", "tres", "cuatro"]), item("¿B?", ["rojo", "azul", "verde", "gris"]), item("¿C?", ["Todas las anteriores", "x", "y", "z"])] });
	const result = await runGraderCheck({ engine: engineReplying(truth, items), read: () => stored, write: (t) => { stored = t; }, now: () => new Date(0) });
	assert.equal(result.kappa, 1);
	assert.equal(result.lowTrust, false);
	assert.equal(result.validItems, 2, "the 'all of the above' item fails the cue validator");
	assert.deepEqual(Object.keys(stored), [result.grader]);
});

it("an unparseable reply is low-trust", async () => {
	let stored: GraderTrust = {};
	const result = await runGraderCheck({ engine: engineReplying("no sé", "{}"), read: () => stored, write: (t) => { stored = t; } });
	assert.equal(result.lowTrust, true);
	assert.equal(stored[result.grader]!.lowTrust, true);
});
