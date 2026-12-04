import { graderCheckDeps, learner } from "@/src/server";

/** LH2 learner engine: the derived learner state (GET), or the full
 *  record as a download (GET ?export=1) — observations, overrides, state. */
export async function GET(req: Request) {
	const state = learner.state();
	if (new URL(req.url).searchParams.get("export") === "1") {
		const body = JSON.stringify({ exportedAt: new Date().toISOString(), observations: learner.observations(), state }, null, "\t");
		return new Response(body, {
			headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="learnharness-registro-del-alumno.json"' },
		});
	}
	return Response.json({ now: Date.now(), state, graders: graderCheckDeps.read() });
}
