/** LH2 — learner API routes. */
import assert from "node:assert/strict";
import { after, it } from "node:test";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-learner-routes-"));
process.env.LH_DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { GET } = await import("../app/api/learner/route.ts");
const { PUT } = await import("../app/api/learner/overrides/route.ts");
const questionsRoute = await import("../app/api/learner/questions/route.ts");
const tasksRoute = await import("../app/api/learner/tasks/route.ts");
const chatsRoute = await import("../app/api/chats/route.ts");
const { learner } = await import("../src/server/learner.ts");
const { chatStore } = await import("../src/store/chats.ts");

const put = (body: unknown) => PUT(new Request("http://localhost/api/learner/overrides", { method: "PUT", body: JSON.stringify(body) }));

it("GET returns the derived state; export=1 is a download", async () => {
	const res = await GET(new Request("http://localhost/api/learner"));
	const body = await res.json() as { state: { kcs: unknown[] } };
	assert.ok(Array.isArray(body.state.kcs));
	const exp = await GET(new Request("http://localhost/api/learner?export=1"));
	assert.match(exp.headers.get("content-disposition") ?? "", /attachment/);
	assert.ok(Array.isArray((await exp.json() as { observations: unknown[] }).observations));
});

it("PUT validates and persists overrides", async () => {
	assert.equal((await put({ kcs: { x: { kind: "vibes" } } })).status, 400);
		const ok = await put({ kcs: { x: { label: "Equis", kind: "recall" } } });
	assert.equal(ok.status, 200);
	assert.deepEqual((await ok.json() as { overrides: unknown }).overrides, { kcs: { x: { label: "Equis", kind: "recall" } } });
	assert.ok(fs.existsSync(path.join(dir, "learner", "overrides.json")));
});

const qreq = (method: string, body?: unknown) => new Request("http://localhost/api/learner/questions", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

it("questions: POST creates a learner question, empty text is 400", async () => {
	assert.equal((await questionsRoute.POST(qreq("POST", { text: "   " }))).status, 400);
	const res = await questionsRoute.POST(qreq("POST", { text: "¿Por qué el hielo flota?" }));
	assert.equal(res.status, 200);
	const { question } = await res.json() as { question: { id: string; origin: string; status: string } };
	assert.equal(question.origin, "learner");
	assert.equal(question.status, "open");
	const list = await (await questionsRoute.GET()).json() as { questions: { id: string }[] };
	assert.ok(list.questions.some((q) => q.id === question.id));
});

it("questions: PATCH edits and marks; unknown id is 404; bad status is 400", async () => {
	const { question } = await (await questionsRoute.POST(qreq("POST", { text: "¿Qué es un enlace de hidrógeno?" }))).json() as { question: { id: string } };
	assert.equal((await questionsRoute.PATCH(qreq("PATCH", { id: "nope", status: "dropped" }))).status, 404);
	assert.equal((await questionsRoute.PATCH(qreq("PATCH", { id: question.id, status: "maybe" }))).status, 400);
	const ok = await questionsRoute.PATCH(qreq("PATCH", { id: question.id, text: "¿Qué es exactamente un puente de hidrógeno?", status: "answered" }));
	assert.equal(ok.status, 200);
	const body = await ok.json() as { question: { text: string; status: string; answeredAt?: number } };
	assert.equal(body.question.text, "¿Qué es exactamente un puente de hidrógeno?");
	assert.equal(body.question.status, "answered");
	assert.equal(typeof body.question.answeredAt, "number");
	const exp = await (await GET(new Request("http://localhost/api/learner?export=1"))).json() as { questions: unknown[] };
	assert.ok(exp.questions.length >= 2);
});

const treq = (body: unknown) => new Request("http://localhost/api/learner/tasks", { method: "PATCH", body: JSON.stringify(body) });
const seedTask = (id: string, status: string) => learner.work.saveTask({
	id, kind: "summary", kcIds: ["c4"], status: status as never, createdAt: Date.now(), submissions: [], reviews: [],
	brief: { topic: "Plantas C4", guidingQuestion: "¿Por qué pierden menos agua?", sourceType: "artículo", searchHints: [], withCraap: false },
});

it("tasks: accept sets assigned with a due date; decline drops; unknown id 404; bad action 400", async () => {
	seedTask("t_accept", "proposed");
	seedTask("t_decline", "proposed");
	const dueAt = Date.now() + 2 * 86_400_000;
	const ok = await tasksRoute.PATCH(treq({ id: "t_accept", action: "accept", dueAt }));
	assert.equal(ok.status, 200);
	const { task } = await ok.json() as { task: { status: string; dueAt: number } };
	assert.equal(task.status, "assigned");
	assert.equal(task.dueAt, dueAt);
	assert.equal((await (await tasksRoute.PATCH(treq({ id: "t_decline", action: "decline" }))).json() as { task: { status: string } }).task.status, "dropped");
	assert.equal((await tasksRoute.PATCH(treq({ id: "nope", action: "accept" }))).status, 404);
	assert.equal((await tasksRoute.PATCH(treq({ id: "t_accept", action: "fly" }))).status, 400);
	assert.equal((await tasksRoute.PATCH(treq({ id: "t_accept", action: "decline" }))).status, 409, "an accepted task cannot be declined");
	const list = await (await tasksRoute.GET()).json() as { tasks: { id: string }[] };
	assert.ok(list.tasks.some((t) => t.id === "t_accept"));
});

it("tasks: POST /api/chats with kind practice + taskId stores it; the learner block carries the brief and criteria", async () => {
	seedTask("t_deliver", "assigned");
	const res = await chatsRoute.POST(new Request("http://localhost/api/chats", { method: "POST", body: JSON.stringify({ title: "Entrega de la tarea: Plantas C4", kind: "practice", taskId: "t_deliver" }) }));
	assert.equal(res.status, 200);
	const { id } = await res.json() as { id: string };
	assert.equal(chatStore.getChat(id)?.taskId, "t_deliver");
	const block = learner.contextFor(id);
	assert.match(block, /### Task under review/);
	assert.match(block, /Plantas C4/);
	assert.match(block, /Every main idea of the source is there/);
	const bad = await chatsRoute.POST(new Request("http://localhost/api/chats", { method: "POST", body: JSON.stringify({ title: "x", kind: "practice", taskId: "missing" }) }));
	assert.equal(bad.status, 400);
});

it("tasks: a rewrite cannot be delivered before revisionAfter (the next day)", async () => {
	learner.work.saveTask({
		id: "t_rewrite", kind: "summary", kcIds: ["c4"], status: "revising", createdAt: Date.now(), submissions: [], reviews: [], revisionAfter: Date.now() + 3_600_000,
		brief: { topic: "Plantas C4", guidingQuestion: "¿Por qué?", sourceType: "artículo", searchHints: [], withCraap: false },
	});
	const early = await chatsRoute.POST(new Request("http://localhost/api/chats", { method: "POST", body: JSON.stringify({ title: "x", kind: "practice", taskId: "t_rewrite" }) }));
	assert.equal(early.status, 400);
	assert.match((await early.json() as { error: string }).error, /reescritura/);
});
