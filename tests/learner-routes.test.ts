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
