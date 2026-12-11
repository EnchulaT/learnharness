/**
 * LH2 learner engine — observations are a pure projection of saved chats.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { namesTheIdea, normalizeKcTag, observationsFromChat } from "../src/core/learner/observations.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

let seq = 0;
const call = (name: string, args: Record<string, unknown>, id = `call_${++seq}`, ts = 1000) =>
	({ id: `m_${++seq}`, role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }], stopReason: "toolUse", timestamp: ts }) as unknown as LhMessage;
const result = (toolCallId: string, toolName: string, details: unknown, ts = 2000) =>
	({ id: `m_${++seq}`, role: "toolResult", toolCallId, toolName, content: [{ type: "text", text: "{}" }], details, isError: false, timestamp: ts }) as unknown as LhMessage;
const kc = { id: "chain-rule", label: "Regla de la cadena", kind: "execute" };
const chat = (messages: LhMessage[], kind?: string) => ({ id: "chat_a", kind, messages });

describe("normalizeKcTag", () => {
	it("slugs the id and defaults the kind", () => {
		assert.deepEqual(normalizeKcTag({ id: "Chain Rule!", label: " Regla " }), { id: "chain-rule", label: "Regla", kind: "explain" });
	});
	it("rejects shapes without an id", () => {
		assert.equal(normalizeKcTag({ label: "x" }), undefined);
		assert.equal(normalizeKcTag("x"), undefined);
	});
});

describe("observationsFromChat", () => {
	it("projects an answered quiz check with its kc, verdict and confidence", () => {
		const obs = observationsFromChat(chat([
			call("quiz", { question: "q", type: "check", kc }, "q1", 1000),
			result("q1", "quiz", { kind: "quiz", correct: true, dontKnow: false, confidence: 80, answers: [] }, 5000),
		]));
		assert.equal(obs.length, 1);
		assert.deepEqual(
			{ kcId: obs[0]!.kcId, correct: obs[0]!.correct, confidence: obs[0]!.confidence, source: obs[0]!.source, ts: obs[0]!.ts, sessionKind: obs[0]!.sessionKind },
			{ kcId: "chain-rule", correct: true, confidence: 80, source: "quiz", ts: 5000, sessionKind: "teaching" },
		);
	});
	it("never projects predictions", () => {
		assert.equal(observationsFromChat(chat([
			call("quiz", { type: "predict", kc }, "p1"),
			result("p1", "quiz", { kind: "quiz", correct: false, dontKnow: false }),
		])).length, 0);
	});
	it("ignores dismissed answers", () => {
		assert.equal(observationsFromChat(chat([
			call("probe", { kc }, "d1"),
			result("d1", "probe", { kind: "quiz", dismissed: true, dontKnow: false }),
		])).length, 0);
	});
	it("tags missing kcs as untagged for this chat", () => {
		const obs = observationsFromChat(chat([
			call("probe", {}, "u1"),
			result("u1", "probe", { kind: "quiz", correct: false, dontKnow: true }),
		]));
		assert.equal(obs[0]!.kcId, "untagged:chat_a");
		assert.equal(obs[0]!.dontKnow, true);
	});
	it("free recall needs a record_grade; a real quote verifies", () => {
		const base = [
			call("recall", { question: "why?", kc }, "r1"),
			result("r1", "recall", { kind: "explain", text: "porque la   derivada interna multiplica", dontKnow: false }),
		];
		assert.equal(observationsFromChat(chat(base)).length, 0);
		const graded = observationsFromChat(chat([...base,
			call("record_grade", { questionId: "r1", verdict: "correct", quote: "la derivada interna multiplica", assisted: false }),
		]));
		assert.equal(graded.length, 1);
		assert.equal(graded[0]!.correct, true);
		assert.equal(graded[0]!.quoteVerified, true);
		assert.equal(graded[0]!.source, "recall");
	});
	it("an invented quote is recorded unverified", () => {
		const obs = observationsFromChat(chat([
			call("explain", { kc }, "e1"),
			result("e1", "explain", { kind: "explain", text: "no sé bien", dontKnow: false }),
			call("record_grade", { questionId: "e1", verdict: "correct", quote: "se multiplica por la derivada interna", assisted: false }),
		]));
		assert.equal(obs[0]!.quoteVerified, false);
	});
	it("practice problem + conclude: hints from R2 count as assisted, mode carries", () => {
		const obs = observationsFromChat(chat([
			call("problem", { statement: "s", mode: "discrimination", modelSolution: "m", kc }, "pb1"),
			result("pb1", "problem", {}),
			call("conclude", { outcome: "solvedWithHints", verdict: "v", rung: "R3", missClass: null, retest: false }, "c1", 9000),
		], "practice"));
		assert.equal(obs.length, 1);
		assert.deepEqual(
			{ correct: obs[0]!.correct, assisted: obs[0]!.assisted, mode: obs[0]!.mode, sessionKind: obs[0]!.sessionKind, ts: obs[0]!.ts },
			{ correct: true, assisted: true, mode: "discrimination", sessionKind: "practice", ts: 9000 },
		);
	});
	it("practice surrender is a miss with its miss class", () => {
		const obs = observationsFromChat(chat([
			call("problem", { statement: "s", mode: "recall", modelSolution: "m", kc }, "pb2"),
			call("conclude", { outcome: "surrendered", verdict: "v", rung: "R5", missClass: "structural", retest: true }, "c2"),
		], "practice"));
		assert.equal(obs[0]!.correct, false);
		assert.equal(obs[0]!.errorType, "structural");
	});
	it("an unaided solve at R1 is not assisted", () => {
		const obs = observationsFromChat(chat([
			call("problem", { statement: "s", mode: "composition", modelSolution: "m", kc }, "pb3"),
			call("conclude", { outcome: "solved", verdict: "v", rung: "R1", missClass: null, retest: false }, "c3"),
		], "practice"));
		assert.equal(obs[0]!.assisted, false);
	});
	it("projects a graded DOMC plugin question; predictions and grading errors are skipped", () => {
		const payload = { options: ["a", "b", "c"], correctIndex: 1, explanation: "e", kc };
		const details = (grading: unknown) => ({ kind: "plugin-question", pluginId: "domc", typeId: "domc", grading });
		const obs = observationsFromChat(chat([
			call("domc_check", { type: "check", nodeId: "n", question: "q", payload }, "d1"),
			result("d1", "domc_check", details({ result: { correct: true, accepted: 1, shown: 2 } }), 3000),
			call("domc_check", { type: "predict", nodeId: "n", question: "q", payload }, "d2"),
			result("d2", "domc_check", details({ result: { correct: false } })),
			call("probe_domc", { question: "q", payload }, "d3"),
			result("d3", "probe_domc", details({ error: "boom" })),
		]));
		assert.deepEqual(obs.map((o) => [o.kcId, o.correct, o.source, o.ts]), [["chain-rule", true, "quiz", 3000]]);
	});
});

describe("transfer evidence from teaching questions", () => {
	const recallWith = (question: string, transfer?: string, gradeTransfer?: string) => observationsFromChat(chat([
		call("recall", { question, kc, ...(transfer ? { transfer } : {}) }, "r1", 1000),
		result("r1", "recall", { kind: "recall", text: "derivo afuera por adentro" }, 2000),
		call("record_grade", { questionId: "r1", verdict: "correct", quote: "derivo afuera", assisted: false, ...(gradeTransfer ? { transfer: gradeTransfer } : {}) }, "g1", 3000),
	]));
	it("a question that names the idea is a normal attempt", () => {
		const [o] = recallWith("Aplica la regla de la cadena a sin(x^2)", "near");
		assert.equal(o!.transfer, undefined);
	});
	it("a question in a new context that does not name it carries the tag", () => {
		const [o] = recallWith("Un globo se infla y su radio crece; ¿cómo cambia el volumen con el tiempo?", "near");
		assert.equal(o!.transfer, "near");
	});
	it("record_grade may carry the tag too", () => {
		const [o] = recallWith("Un globo se infla; ¿cómo cambia el volumen?", undefined, "far");
		assert.equal(o!.transfer, "far");
	});
	it("quiz answers carry the tag from the question", () => {
		const obs = observationsFromChat(chat([
			call("quiz", { question: "¿Qué pasa con el área de una mancha que crece?", type: "check", kc, transfer: "far" }, "q9", 1000),
			result("q9", "quiz", { kind: "quiz", correct: true, dontKnow: false, answers: [] }, 2000),
		]));
		assert.equal(obs[0]!.transfer, "far");
	});
	it("namesTheIdea matches label words of 4+ letters, ignoring accents and case", () => {
		assert.equal(namesTheIdea("Regla de la cadena", "Aplica la regla..."), true);
		assert.equal(namesTheIdea("Regla de la cadena", "Un globo se infla"), false);
		assert.equal(namesTheIdea("Fotosíntesis", "¿Qué hace la FOTOSINTESIS?"), true);
		assert.equal(namesTheIdea("Ley de Ohm", "un circuito con resistencia"), false);
	});
});
