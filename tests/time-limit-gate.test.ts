/**
 * Camino propio, Parte 1 — the server enforces the optional time limit:
 * 423 + resumesAt in rest, soft close admits only pending answers, and the
 * per-turn note warns/closes. Clock, settings and chats are injected.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createTimeLimit, setTimeLimitPortsForTests, timeGate, timeNote, type TimeLimitPorts } from "../src/server/time-limit.ts";
import { DEFAULT_TIME_LIMIT, type TimeLimitSettings } from "../src/core/learner/time-budget.ts";
import { handleChatInput } from "../src/server/chat-handler.ts";
import { sideChats } from "../src/server/side-chat.ts";
import { learner } from "../src/server/learner.ts";
import type { ChatRecord, ChatSummary } from "../src/core/contracts/chat.ts";
import { chatStore } from "../src/store/chats.ts";

const chatsRoute = await import("../app/api/chats/route.ts");

const MIN = 60_000;
const T10 = new Date(2026, 11, 10, 10, 0).getTime();
const ON: TimeLimitSettings = { ...DEFAULT_TIME_LIMIT, enabled: true };

/** A fake chat with learner messages every 2 min over [from, to] minutes after 10:00. */
function fakeChat(id: string, from: number, to: number): ChatRecord {
	const messages = [] as unknown as ChatRecord["messages"];
	for (let m = from; m <= to; m += 2) (messages as unknown[]).push({ role: "user", content: "x", timestamp: T10 + m * MIN });
	return { id, title: id, createdAt: "", updatedAt: String(to), messages } as unknown as ChatRecord;
}

function ports(over: { chats?: ChatRecord[]; pending?: boolean; settings?: TimeLimitSettings; now: number }): TimeLimitPorts {
	const chats = over.chats ?? [];
	return {
		listChats: () => chats.map((c) => ({ id: c.id, updatedAt: c.updatedAt, pendingQuestion: over.pending === true, pendingProblem: false }) as unknown as ChatSummary),
		getChat: (id) => chats.find((c) => c.id === id) ?? null,
		settings: () => over.settings ?? ON,
		now: () => over.now,
	};
}

after(() => setTimeLimitPortsForTests(null));

describe("time limit service", () => {
	it("resting refuses new input with 423 and resumesAt", async () => {
		const t = createTimeLimit(ports({ chats: [fakeChat("a", 0, 60)], now: T10 + 62 * MIN }));
		const res = t.timeGate("new-input");
		assert.ok(res);
		assert.equal(res.status, 423);
		const body = await res.json() as { error: string; resumesAt: number };
		assert.equal(typeof body.resumesAt, "number");
		assert.match(body.error, /^Descanso: vuelve a las \d\d:\d\d$/);
	});

	it("closing admits a pending answer but not new input", () => {
		const t = createTimeLimit(ports({ chats: [fakeChat("a", 0, 60)], pending: true, now: T10 + 62 * MIN }));
		assert.equal(t.currentTimeBudget().state, "closing");
		assert.equal(t.timeGate("pending-answer"), null);
		assert.equal(t.timeGate("new-input")?.status, 423);
		assert.equal(t.timeGate("new-session")?.status, 423);
	});

	it("dayDone refuses a new session", () => {
		const day = [fakeChat("a", 0, 60), fakeChat("b", 122, 182), fakeChat("c", 244, 304)];
		const t = createTimeLimit(ports({ chats: day, now: T10 + 306 * MIN }));
		assert.equal(t.currentTimeBudget().state, "dayDone");
		assert.equal(t.timeGate("new-session")?.status, 423);
	});

	it("turning the limit off mid-rest reopens input at once", () => {
		const t = createTimeLimit(ports({ chats: [fakeChat("a", 0, 60)], settings: { ...ON, enabled: false }, now: T10 + 62 * MIN }));
		assert.equal(t.timeGate("new-input"), null);
	});

	it("turning it on mid-day counts the day's earlier activity", () => {
		const t = createTimeLimit(ports({ chats: [fakeChat("a", 0, 60)], now: T10 + 62 * MIN }));
		assert.equal(t.currentTimeBudget().state, "resting");
	});

	it("notes: warning and closing copy, nothing when open", () => {
		const warning = timeNote({ state: "warning", blockUsedMin: 55, dayUsedMin: 55 }, ON);
		assert.equal(warning, "## Time (computed by the app)\n\nAbout 5 minutes left in this block. Finish the current item; do not open new material.");
		assert.equal(timeNote({ state: "closing", blockUsedMin: 60, dayUsedMin: 60 }, ON), "## Time (computed by the app)\n\nThe block is over. Close now: ask the learner for a two-line summary in their own words. No new questions or problems.");
		assert.equal(timeNote({ state: "open", blockUsedMin: 10, dayUsedMin: 10 }, ON), undefined);
	});
});

describe("time limit at the routes", () => {
	const created: string[] = [];
	after(() => { for (const id of created) chatStore.deleteChat(id); });

	it("a text input during rest is refused with 423", async () => {
		const chat = chatStore.createChat("time gate");
		created.push(chat.id);
		setTimeLimitPortsForTests(ports({ chats: [fakeChat("a", 0, 60)], now: T10 + 62 * MIN }));
		const res = await handleChatInput(chat.id, { type: "text", text: "hola" });
		assert.equal(res.status, 423);
	});

	it("an answer during closing passes the time gate", async () => {
		const chat = chatStore.createChat("time gate closing");
		created.push(chat.id);
		setTimeLimitPortsForTests(ports({ chats: [fakeChat("a", 0, 60)], pending: true, now: T10 + 62 * MIN }));
		const res = await handleChatInput(chat.id, { type: "answer", toolCallId: "missing", answer: { choice: 0 } as never });
		assert.notEqual(res.status, 423);
		const text = await handleChatInput(chat.id, { type: "text", text: "nuevo tema" });
		assert.equal(text.status, 423);
	});

	it("background steers are never gated", async () => {
		setTimeLimitPortsForTests(ports({ chats: [fakeChat("a", 0, 60)], now: T10 + 62 * MIN }));
		assert.equal(timeGate("new-input")?.status, 423);
		const chat = chatStore.createChat("steer");
		created.push(chat.id);
		const res = await handleChatInput(chat.id, { type: "steers", steers: [] });
		assert.notEqual(res.status, 423);
	});

	it("POST /api/chats during dayDone is refused", async () => {
		const day = [fakeChat("a", 0, 60), fakeChat("b", 122, 182), fakeChat("c", 244, 304)];
		setTimeLimitPortsForTests(ports({ chats: day, now: T10 + 306 * MIN }));
		const res = await chatsRoute.POST(new Request("http://x/api/chats", { method: "POST", body: JSON.stringify({ title: "otra" }) }));
		assert.equal(res.status, 423);
	});

	it("a side-chat question during rest is refused", async () => {
		const chat = chatStore.createChat("side");
		created.push(chat.id);
		setTimeLimitPortsForTests(ports({ chats: [fakeChat("a", 0, 60)], now: T10 + 62 * MIN }));
		const res = await sideChats.ask(chat.id, { text: "¿por qué?" } as never);
		assert.equal(res.status, 423);
	});

	it("turnNoteFor carries the warning note", () => {
		const chat = chatStore.createChat("note");
		created.push(chat.id);
		setTimeLimitPortsForTests(ports({ chats: [fakeChat("a", 0, 54)], now: T10 + 54 * MIN }));
		assert.match(learner.turnNoteFor(chat.id) ?? "", /## Time \(computed by the app\)\n\nAbout \d+ minutes? left/);
	});
});
