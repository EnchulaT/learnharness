/** LH2 — the Progreso panel renders honestly, empty or full, with no streaks. */
import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ProgressBody, QuestionsSection, TasksSection, reviewSeedText, taskSeedText } from "../components/progress-view.tsx";
import { startTaskSession } from "../components/new-session.tsx";
import type { LearnerTask } from "../src/core/learner/types.ts";
import type { KcState, LearnerState } from "../src/core/learner/state.ts";

const kc = (id: string, level: KcState["level"]): KcState => ({
	kcId: id, label: `L ${id}`, kind: "execute", level, support: 1, attempts: 1, correctUnassisted: 1, lapses: 0,
	firstSeen: 0, lastSeen: 0, nextDue: 0, errors: {}, delayedSessions: 0, transfers: 0,
});
const empty: LearnerState = { kcs: [], due: [], calibration: null, firstAttemptUnassistedByWeek: [] };

it("renders the empty state", () => {
	const html = renderToStaticMarkup(<ProgressBody state={empty} />);
	assert.match(html, /Todavía no hay registro/);
	assert.doesNotMatch(html, /\b(racha|streak|xp|puntos)\b/i);
});

it("renders retained over seen, calibration, review count and no streaks", () => {
	const kcs = [kc("a", 2), kc("b", 3), kc("c", 1)];
	const state: LearnerState = {
		kcs, due: [kcs[2]!],
		calibration: { n: 24, bias: 0.25, brier: 0.3, confidence: 0.8, accuracy: 0.55 },
		firstAttemptUnassistedByWeek: [{ weekStart: 0, rate: 0.5, n: 4 }],
	};
	const html = renderToStaticMarkup(<ProgressBody state={state} />);
	assert.match(html, /Retenidos 2 de 3 vistos · utilizables 1/);
	assert.match(html, /Dices 80 %, aciertas 55 %/);
	assert.match(html, /Repasar \(1\)/);
	assert.doesNotMatch(html, /\b(racha|streak|xp|puntos|minutos)\b/i);
});

it("shows grader trust entries", () => {
	const html = renderToStaticMarkup(<ProgressBody state={empty} graders={{ "p/m": { kappa: 0.42, agreement: 0.7, lowTrust: true, validItems: 3, testedAt: "" } }} />);
	assert.match(html, /p\/m: κ 0,42 · poco fiable/);
	assert.match(html, /Probar calificador/);
});

it("seeds a review session with the due skills", () => {
	assert.match(reviewSeedText([kc("chain", 1)]), /L chain \(chain\)/);
});

it("shows separate marks: retained, and used in other contexts — never a combined score", () => {
	const kcs = [kc("a", 2), kc("b", 3)];
	const html = renderToStaticMarkup(<ProgressBody state={{ ...empty, kcs }} />);
	const markA = html.match(/data-testid="progress-marks-a"[^>]*>(.*?)<\/td>/)?.[1] ?? "";
	const markB = html.match(/data-testid="progress-marks-b"[^>]*>(.*?)<\/td>/)?.[1] ?? "";
	assert.match(markA, /Retenido/);
	assert.doesNotMatch(markA, /Lo usas en otros contextos/);
	assert.match(markB, /Retenido/);
	assert.match(markB, /Lo usas en otros contextos/);
	assert.doesNotMatch(html, /puntaje|score/i);
});

it("open questions: due ones first with the prompt, answered and dropped hidden", () => {
	const now = Date.UTC(2026, 11, 10);
	const qs = [
		{ id: "a", text: "¿Pregunta reciente?", createdAt: now - 1000, origin: "learner" as const, status: "open" as const },
		{ id: "b", text: "¿Pregunta vencida?", createdAt: now - 30 * 86_400_000, origin: "learner" as const, status: "open" as const, revisitAt: now - 1000 },
		{ id: "c", text: "¿Ya respondida?", createdAt: 0, origin: "learner" as const, status: "answered" as const },
		{ id: "d", text: "¿Descartada?", createdAt: 0, origin: "agent" as const, status: "dropped" as const },
	];
	const html = renderToStaticMarkup(<QuestionsSection questions={qs} now={now} />);
	assert.match(html, /Preguntas abiertas/);
	assert.ok(html.indexOf("¿Pregunta vencida?") < html.indexOf("¿Pregunta reciente?"));
	assert.match(html, /¿Ya puedes responder esto\?/);
	assert.equal((html.match(/¿Ya puedes responder esto\?/g) ?? []).length, 1);
	assert.doesNotMatch(html, /¿Descartada\?/);
	assert.match(html, /Anotar pregunta/);
});

const ltask = (o: Partial<LearnerTask> & { id: string }): LearnerTask => ({
	kind: "summary", kcIds: ["a"], createdAt: 0, status: "assigned", submissions: [], reviews: [],
	brief: { topic: "Fotosíntesis C4", guidingQuestion: "¿Por qué pierden menos agua?", sourceType: "artículo de divulgación", searchHints: ["revistas de botánica"], withCraap: true }, ...o,
});

it("Tareas: a proposed task offers Aceptar (with a date) and Rechazar; an assigned one offers Entregar", () => {
	const html = renderToStaticMarkup(<TasksSection now={0} tasks={[ltask({ id: "p", status: "proposed", proposedDueInDays: 3 }), ltask({ id: "a" })]} />);
	const proposed = html.split('data-testid="task-p"')[1]!.split('data-testid="task-a"')[0]!;
	assert.match(proposed, /Aceptar/);
	assert.match(proposed, /Rechazar/);
	assert.match(proposed, /type="date"/);
	assert.doesNotMatch(proposed, /Entregar/);
	const assigned = html.split('data-testid="task-a"')[1]!;
	assert.match(assigned, /Entregar/);
	assert.doesNotMatch(assigned, /Aceptar/);
	assert.match(html, /¿Por qué pierden menos agua\?/);
	assert.doesNotMatch(html, /\b(nota|puntos|calificación)\b/i);
});

it("Tareas: a task waiting for a rewrite shows the review's questions and Entregar", () => {
	const t = ltask({ id: "r", status: "revising", reviews: [{ at: 0, sessionId: "s", criteria: [], questions: ["¿Qué idea falta?", "¿Dónde está tu opinión?"] }] });
	const html = renderToStaticMarkup(<TasksSection now={0} tasks={[t]} />);
	assert.match(html, /¿Qué idea falta\?/);
	assert.match(html, /Entregar/);
});

it("Entregar starts a practice session seeded with the topic and carrying the taskId", async () => {
	const seen: unknown[] = [];
	const starter = { start: async (body: unknown) => { seen.push(body); return "/chat/x"; } };
	const target = await startTaskSession(ltask({ id: "t9" }), fetch, starter as never);
	assert.equal(target, "/chat/x");
	assert.deepEqual(seen, [{ title: taskSeedText(ltask({ id: "t9" })), kind: "practice", taskId: "t9" }]);
	assert.equal(taskSeedText(ltask({ id: "t9" })), "Entrega de la tarea: Fotosíntesis C4");
});
