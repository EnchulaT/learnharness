import { learner } from "@/src/server";

export const dynamic = "force-dynamic";

const MAX_TEXT = 600;
const STATUSES = new Set(["open", "answered", "dropped"]);

/** Camino propio: the learner's open-question notebook (Progreso). */
export async function GET() {
	return Response.json({ now: Date.now(), questions: learner.listQuestions() });
}

/** POST { text } — the learner notes a question of their own. */
export async function POST(req: Request) {
	const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
	const text = typeof body?.text === "string" ? body.text.trim() : "";
	if (!text) return Response.json({ error: "Escribe la pregunta." }, { status: 400 });
	if (text.length > MAX_TEXT) return Response.json({ error: `La pregunta pasa de ${MAX_TEXT} caracteres.` }, { status: 400 });
	return Response.json({ question: learner.addQuestion(text) });
}

/** PATCH { id, status?, text?, revisitAt? } — edit, mark answered, drop or postpone. */
export async function PATCH(req: Request) {
	const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body.id !== "string") return Response.json({ error: "Falta el id." }, { status: 400 });
	const patch: { text?: string; status?: "open" | "answered" | "dropped"; revisitAt?: number } = {};
	if (body.text !== undefined) {
		if (typeof body.text !== "string" || !body.text.trim() || body.text.trim().length > MAX_TEXT) return Response.json({ error: "Texto inválido." }, { status: 400 });
		patch.text = body.text;
	}
	if (body.status !== undefined) {
		if (typeof body.status !== "string" || !STATUSES.has(body.status)) return Response.json({ error: "Estado inválido." }, { status: 400 });
		patch.status = body.status as typeof patch.status;
	}
	if (body.revisitAt !== undefined) {
		if (typeof body.revisitAt !== "number" || !Number.isFinite(body.revisitAt)) return Response.json({ error: "Fecha inválida." }, { status: 400 });
		patch.revisitAt = body.revisitAt;
	}
	const question = learner.patchQuestion(body.id, patch);
	if (!question) return Response.json({ error: "Pregunta desconocida." }, { status: 404 });
	return Response.json({ question });
}
