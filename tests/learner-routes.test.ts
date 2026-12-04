/** LH2 — learner API routes. */
import assert from "node:assert/strict";
import { it } from "node:test";
import fs from "node:fs";
import { GET } from "../app/api/learner/route.ts";
import { PUT } from "../app/api/learner/overrides/route.ts";
import { LEARNER_OVERRIDES_FILE } from "../config.ts";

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
	const before = fs.existsSync(LEARNER_OVERRIDES_FILE) ? fs.readFileSync(LEARNER_OVERRIDES_FILE, "utf8") : null;
	try {
		assert.equal((await put({ kcs: { x: { kind: "vibes" } } })).status, 400);
		const ok = await put({ kcs: { x: { label: "Equis", kind: "recall" } } });
		assert.equal(ok.status, 200);
		assert.deepEqual((await ok.json() as { overrides: unknown }).overrides, { kcs: { x: { label: "Equis", kind: "recall" } } });
	} finally {
		if (before === null) fs.rmSync(LEARNER_OVERRIDES_FILE, { force: true });
		else fs.writeFileSync(LEARNER_OVERRIDES_FILE, before);
	}
});
