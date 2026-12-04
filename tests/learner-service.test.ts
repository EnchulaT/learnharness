/** LH2 — learner service: projection cache, frozen context, overrides, deletion. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLearnerService } from "../src/server/learner.ts";
import type { ChatRecord, ChatSummary } from "../src/core/contracts/chat.ts";
import type { LearnerOverrides } from "../src/core/learner/types.ts";

const kc = { id: "chain-rule", label: "Regla", kind: "execute" };
const quizChat = (id: string, correct: boolean, ts: number): ChatRecord => ({
	id, title: id, createdAt: "", updatedAt: String(ts), messages: [
		{ id: `${id}a`, role: "assistant", content: [{ type: "toolCall", id: `${id}q`, name: "quiz", arguments: { type: "check", kc } }], timestamp: ts },
		{ id: `${id}r`, role: "toolResult", toolCallId: `${id}q`, toolName: "quiz", details: { kind: "quiz", correct, dontKnow: false }, content: [], isError: false, timestamp: ts },
	] as never,
});

function harness(chats: ChatRecord[]) {
	let reads = 0;
	let overrides: LearnerOverrides = {};
	const svc = createLearnerService({
		listChats: () => chats.map((c) => ({ id: c.id, updatedAt: c.updatedAt }) as ChatSummary),
		getChat: (id) => { reads++; return chats.find((c) => c.id === id) ?? null; },
		readOverrides: () => overrides,
		writeOverrides: (o) => { overrides = o; },
		now: () => 10_000,
	});
	return { svc, reads: () => reads, chats };
}

describe("learner service", () => {
	it("projects each chat once per updatedAt", () => {
		const h = harness([quizChat("c1", true, 1000)]);
		h.svc.observations();
		h.svc.observations();
		assert.equal(h.reads(), 1);
		h.chats[0] = { ...quizChat("c1", false, 2000) };
		assert.equal(h.svc.observations()[0]!.correct, false);
		assert.equal(h.reads(), 2);
	});
	it("a deleted chat disappears from the state", () => {
		const h = harness([quizChat("c1", true, 1000)]);
		assert.equal(h.svc.state().kcs.length, 1);
		h.chats.length = 0;
		assert.equal(h.svc.state().kcs.length, 0);
	});
	it("freezes the context per chat for the life of the process", () => {
		const h = harness([quizChat("c1", true, 1000)]);
		const first = h.svc.contextFor("c1");
		h.chats.push(quizChat("c2", true, 3000));
		h.chats[1]!.messages[0] = { ...(h.chats[1]!.messages[0] as object), content: [{ type: "toolCall", id: "c2q", name: "quiz", arguments: { type: "check", kc: { id: "other", label: "Otra", kind: "recall" } } }] } as never;
		assert.equal(h.svc.contextFor("c1"), first);
		assert.match(h.svc.contextFor("c2"), /`other`/);
	});
	it("applies override patches through the store", () => {
		const h = harness([quizChat("c1", true, 1000)]);
		h.svc.updateOverrides({ kcs: { "chain-rule": { label: "Cadena" } } });
		assert.equal(h.svc.state().kcs[0]!.label, "Cadena");
	});
	it("turnNoteFor: the current session's policy recommendation, or undefined", () => {
		const sure = quizChat("c2", false, 1500);
		(sure.messages[1] as unknown as { details: Record<string, unknown> }).details.confidence = 90;
		const h = harness([sure]);
		assert.match(h.svc.turnNoteFor("c2") ?? "", /^## Policy recommendation[\s\S]*R1-high-confidence-error/);
		const quiet = harness([quizChat("c1", true, 1000)]);
		assert.equal(quiet.svc.turnNoteFor("c1"), undefined);
	});
});
