/**
 * LH2 learner engine — the deterministic policy (Fase 3).
 *
 * From the learner state and this session's observations, ONE
 * recommendation: the first rule of the ordered table that applies.
 * Sources: informe 4 (behavioural signals) and informe 7 §4.3 (feedback
 * policy). The agent follows it or says briefly why not.
 */
import { DUE_OPEN_MAX, FADE_RUN, HIGH_CONFIDENCE, LOW_CONFIDENCE, OVERLOAD_RUN } from "./params.ts";
import { isUnaidedSuccess, type LearnerState } from "./state.ts";
import type { Observation } from "./types.ts";

export type PolicyRule = "R1-high-confidence-error" | "R2-overload" | "R3-unsure-correct" | "R4-open-with-due" | "R6-transfer" | "R5-fade";
export interface Recommendation {
	rule: PolicyRule;
	action: string;
}

const missed = (o: Observation) => !o.correct || o.dontKnow;
const tail = <T>(xs: readonly T[], n: number) => (xs.length >= n ? xs.slice(-n) : null);

export function recommend(state: LearnerState, session: readonly Observation[], _now: number): Recommendation | null {
	const last = session.at(-1);
	if (last && !last.correct && !last.dontKnow && (last.confidence ?? 0) >= HIGH_CONFIDENCE) {
		return {
			rule: "R1-high-confidence-error",
			action: "The last answer was wrong with high confidence. Ask for their reasoning in one line, then contrast it with the result before explaining. Re-check the same idea on a new surface later this session.",
		};
	}
	const overload = tail(session, OVERLOAD_RUN);
	if (overload?.every(missed)) {
		return {
			rule: "R2-overload",
			action: "Two misses or don't-knows in a row. Step back one plan node: give a short worked example split into labelled steps, then a twin item. No new material until it lands.",
		};
	}
	if (last && last.correct && !last.dontKnow && typeof last.confidence === "number" && last.confidence < LOW_CONFIDENCE) {
		return {
			rule: "R3-unsure-correct",
			action: "Correct but unsure. Confirm with the why in one sentence, and re-check this idea later in the session on a different surface.",
		};
	}
	if (session.length === 0 && state.due.length > 0) {
		const names = state.due.slice(0, DUE_OPEN_MAX).map((k) => `${k.label} (${k.kcId})`).join("; ");
		return {
			rule: "R4-open-with-due",
			action: `Before new material, open with unaided retrieval of the due skills, mixed, without naming them in the question: ${names}.`,
		};
	}
	// Camino propio (Parte 2): a retained skill never used in a new context.
	const sessionKcs = [...new Set(session.map((o) => o.kcId))].reverse();
	const untransferred = sessionKcs.map((id) => state.kcs.find((k) => k.kcId === id)).find((k) => k && k.level >= 2 && k.transfers === 0);
	if (untransferred) {
		return {
			rule: "R6-transfer",
			action: `A skill in this session is retained but never used in a new context: ${untransferred.label} (${untransferred.kcId}). Ask it in a situation from another subject or a new surface, without naming the idea, and tag it transfer — or propose a transfer task.`,
		};
	}
	const fade = tail(session, FADE_RUN);
	if (fade?.every(isUnaidedSuccess)) {
		return {
			rule: "R5-fade",
			action: "Three unaided successes in a row. Fade support: skip the next routine check, or raise it to a transfer item that does not name the principle.",
		};
	}
	return null;
}

export function renderRecommendation(r: Recommendation): string {
	return `## Policy recommendation (computed by the app)\n\nRule ${r.rule}: ${r.action}\nFollow it, or state in one line why not.`;
}
