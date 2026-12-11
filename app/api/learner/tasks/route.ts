import { learner } from "@/src/server";

export const dynamic = "force-dynamic";

const ACTIONS = new Set(["accept", "decline", "drop", "close"]);

/** Camino propio: the learner's reading/research tasks (Progreso → Tareas). */
export async function GET() {
	return Response.json({ now: Date.now(), tasks: learner.listTasks() });
}

/** PATCH { id, action: accept | decline | drop | close, dueAt? } — the learner decides. */
export async function PATCH(req: Request) {
	const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body.id !== "string") return Response.json({ error: "Falta el id." }, { status: 400 });
	if (typeof body.action !== "string" || !ACTIONS.has(body.action)) return Response.json({ error: "Acción inválida." }, { status: 400 });
	if (body.dueAt !== undefined && (typeof body.dueAt !== "number" || !Number.isFinite(body.dueAt))) return Response.json({ error: "Fecha inválida." }, { status: 400 });
	const result = learner.taskAction(body.id, body.action as "accept" | "decline" | "drop" | "close", body.dueAt as number | undefined);
	if (result === "unknown") return Response.json({ error: "Tarea desconocida." }, { status: 404 });
	if (result === "conflict") return Response.json({ error: "La tarea no está en un estado que permita eso." }, { status: 409 });
	return Response.json({ task: result });
}
