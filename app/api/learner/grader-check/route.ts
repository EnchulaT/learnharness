import { graderCheckDeps, graderCheckEngine, runGraderCheck } from "@/src/server";

/** LH2 (Fase 3): run the grader capability check on the strong model. */
export async function POST() {
	const engine = graderCheckEngine();
	if (!engine) return Response.json({ error: "Configura primero el modelo fuerte." }, { status: 503 });
	try {
		return Response.json(await runGraderCheck({ engine, ...graderCheckDeps }));
	} catch (error) {
		return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
	}
}
