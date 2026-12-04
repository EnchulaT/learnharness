/** LH2 — no-net practice sessions. */
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, it } from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-nonet-"));
process.env.LH_DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { chatStore } = await import("../src/store/chats.ts");
const { createSideChatService } = await import("../src/server/side-chat.ts");
const { observationsFromChat } = await import("../src/core/learner/observations.ts");
const { renderLearnerContext } = await import("../src/core/learner/context.ts");

it("createChat marks no-net only on practice sessions", () => {
	assert.equal(chatStore.getChat(chatStore.createChat("p", "practice", { noNet: true }).id)!.noNet, true);
	assert.equal(chatStore.getChat(chatStore.createChat("t", undefined, { noNet: true }).id)!.noNet, undefined);
	assert.equal(chatStore.getChat(chatStore.createChat("p2", "practice").id)!.noNet, undefined);
});

it("the side helper refuses a no-net session with 409", async () => {
	const chat = chatStore.createChat("p", "practice", { noNet: true });
	const service = createSideChatService({ chatStore, engineFor: async () => assert.fail("no engine for no-net"), instructions: () => "" });
	const res = await service.ask(chat.id, { text: "help?", quotes: [] });
	assert.equal(res.status, 409);
	assert.match(((await res.json()) as { error: string }).error, /sin red/);
});

it("observations carry noNet, and the learner block states the rule", () => {
	const kc = { id: "k", label: "K", kind: "execute" };
	const obs = observationsFromChat({ id: "c", kind: "practice", noNet: true, messages: [
		{ id: "1", role: "assistant", content: [{ type: "toolCall", id: "p", name: "problem", arguments: { statement: "s", mode: "recall", modelSolution: "m", kc } }], timestamp: 1 },
		{ id: "2", role: "assistant", content: [{ type: "toolCall", id: "c1", name: "conclude", arguments: { outcome: "solved", verdict: "v", rung: null, missClass: null, retest: false } }], timestamp: 2 },
	] as never });
	assert.equal(obs[0]!.noNet, true);
	assert.match(renderLearnerContext({ kcs: [], due: [], calibration: null, firstAttemptUnassistedByWeek: [] }, 0, { noNet: true }), /no-net session/);
});
