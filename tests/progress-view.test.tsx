/** LH2 — the Progreso panel renders honestly, empty or full, with no streaks. */
import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ProgressBody, QuestionsSection, reviewSeedText } from "../components/progress-view.tsx";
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
