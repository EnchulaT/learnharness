import { learner, LearnerOverridesError, parseLearnerOverrides } from "@/src/server";

/** LH2 learner engine: the learner's corrections — rename a skill, change
 *  its kind, or reset the record (resetAt; sessions are kept). Partial patch. */
export async function PUT(req: Request) {
	let patch;
	try {
		patch = parseLearnerOverrides(await req.json());
	} catch (error) {
		const message = error instanceof LearnerOverridesError ? error.message : "Invalid JSON body";
		return Response.json({ error: message }, { status: 400 });
	}
	return Response.json({ overrides: learner.updateOverrides(patch) });
}
