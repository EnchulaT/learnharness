/**
 * Camino propio, Parte 3 — the open-question notebook (pure). Curiosity is
 * not manufactured, only kept: the learner's own questions are stored, and
 * come back when they are due ("¿ya puedes responder esto?").
 */
import { QUESTIONS_IN_CONTEXT } from "./params.ts";
import type { OpenQuestion } from "./types.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const ORIGINS = new Set(["learner", "agent", "task"]);
const STATUSES = new Set(["open", "answered", "dropped"]);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);

/** Valid entries only; malformed ones are dropped, never repaired. */
export function parseQuestions(raw: unknown): OpenQuestion[] {
	if (!Array.isArray(raw)) return [];
	const out: OpenQuestion[] = [];
	for (const r of raw) {
		if (!isRecord(r)) continue;
		const id = str(r.id);
		const text = str(r.text);
		const createdAt = num(r.createdAt);
		if (!id || !text || createdAt === undefined || !ORIGINS.has(r.origin as string) || !STATUSES.has(r.status as string)) continue;
		const q: OpenQuestion = { id, text: text.trim(), createdAt, origin: r.origin as OpenQuestion["origin"], status: r.status as OpenQuestion["status"] };
		if (str(r.sessionId)) q.sessionId = r.sessionId as string;
		if (str(r.taskId)) q.taskId = r.taskId as string;
		if (Array.isArray(r.kcIds)) {
			const ids = r.kcIds.filter((k): k is string => typeof k === "string" && k.length > 0);
			if (ids.length) q.kcIds = ids;
		}
		if (num(r.revisitAt) !== undefined) q.revisitAt = r.revisitAt as number;
		if (num(r.answeredAt) !== undefined) q.answeredAt = r.answeredAt as number;
		if (str(r.answerNote)) q.answerNote = r.answerNote as string;
		out.push(q);
	}
	return out;
}

/** What the session's learner block lists: due questions first (oldest due first), then open ones on this session's skills. */
export function questionsForContext(qs: readonly OpenQuestion[], sessionKcIds: readonly string[], now: number): OpenQuestion[] {
	const open = qs.filter((q) => q.status === "open");
	const due = open.filter((q) => q.revisitAt !== undefined && q.revisitAt <= now).sort((a, b) => a.revisitAt! - b.revisitAt!);
	const kcs = new Set(sessionKcIds);
	const related = open.filter((q) => !due.includes(q) && q.kcIds?.some((k) => kcs.has(k)));
	return [...due, ...related].slice(0, QUESTIONS_IN_CONTEXT);
}

/** Insert or replace by id, keeping order. */
export function upsertQuestion(qs: readonly OpenQuestion[], q: OpenQuestion): OpenQuestion[] {
	const i = qs.findIndex((x) => x.id === q.id);
	return i < 0 ? [...qs, q] : qs.map((x, j) => (j === i ? q : x));
}
