/** LH2 — the per-turn policy note rides the request tail, never the system prompt nor the record. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall, type TranscriptContext } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { createTeacherAgent } from "../src/agent/teacher-agent.ts";
import type { PiEngine } from "../src/agent/models.ts";

const NOTE = "## Policy recommendation (computed by the app)\n\nRule R5-fade: x";

test("the note is appended to the same tail message on every request of the turn", async () => {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses([
		fauxAssistantMessage([fauxToolCall("noop", {}, { id: "n1" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("done")]),
	]);
	const requests: TranscriptContext[] = [];
	const engine: PiEngine = { model: faux.getModel(), streamFn: (m, c, o) => { requests.push(structuredClone(c)); return faux.streamSimple(m, c, o); } };
	const noop = { name: "noop", label: "noop", description: "noop", parameters: Type.Object({}), execute: async () => ({ content: [{ type: "text" as const, text: "ok" }], details: {} }) };
	const agent = createTeacherAgent(undefined, { engine, tools: { noop }, turnNote: NOTE });
	await agent.prompt("hello");
	assert.equal(requests.length, 2);
	const carriers = (c: TranscriptContext) => c.messages.flatMap((m, i) => (JSON.stringify(m).includes("R5-fade") ? [`${i}:${(m as { role: string }).role}`] : []));
	const userAt = requests[0]!.messages.findIndex((m) => (m as { role: string }).role === "user");
	assert.deepEqual(carriers(requests[0]!), [`${userAt}:user`], "first request: only the learner message");
	assert.deepEqual(carriers(requests[1]!), [`${userAt}:user`], "second request: same message (stable prefix)");
	assert.ok(!JSON.stringify(agent.state.messages).includes("R5-fade"), "never persisted");
});
