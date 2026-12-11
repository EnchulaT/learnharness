/**
 * LH2 learner engine — the learner state, derived purely from observations.
 *
 * Levels (audited synthesis §5, audit Part 3):
 *   N0 seen · N1 understood today (an unaided success) · N2 retained
 *   (unaided delayed successes in N2_SESSIONS spaced sessions —
 *   successive relearning) · N3 near transfer · N4 far transfer.
 * Every threshold lives in params.ts and is a heuristic (H).
 */
import {
	CALIBRATION_MIN, DAY_MS, DELAY_MIN_HOURS, FIRST_INTERVAL_DAYS, HORIZON_DAYS, HOUR_MS,
	INTERVAL_GROWTH, MAX_INTERVAL_FRACTION, N2_SESSIONS, N3_TRANSFERS, SUPPORT_START, SUPPORT_STEP_RUN,
} from "./params.ts";
import { UNTAGGED_PREFIX, type KcKind, type LearnerOverrides, type Observation } from "./types.ts";

export type Level = 0 | 1 | 2 | 3 | 4;
export type Support = 0 | 1 | 2 | 3;

export interface KcState {
	kcId: string;
	label: string;
	kind: KcKind;
	level: Level;
	support: Support;
	attempts: number;
	correctUnassisted: number;
	lapses: number;
	firstSeen: number;
	lastSeen: number;
	nextDue: number | null;
	errors: Record<string, number>;
	delayedSessions: number;
	transfers: number;
}

export interface Calibration {
	n: number;
	/** mean stated confidence − mean accuracy (positive = overconfident). */
	bias: number;
	brier: number;
	/** mean stated confidence and mean accuracy, 0–1 ("you say X, you get Y"). */
	confidence: number;
	accuracy: number;
}

export interface LearnerState {
	kcs: KcState[];
	calibration: Calibration | null;
	due: KcState[];
	firstAttemptUnassistedByWeek: Array<{ weekStart: number; rate: number; n: number }>;
}

const DELAY_MS = DELAY_MIN_HOURS * HOUR_MS;
const MAX_INTERVAL_MS = HORIZON_DAYS * MAX_INTERVAL_FRACTION * DAY_MS;

/** An attempt that may count as independent evidence. */
export function isUnaidedSuccess(o: Observation): boolean {
	return o.correct && !o.assisted && !o.dontKnow && o.quoteVerified !== false && !o.lowTrust;
}

function weekStart(ts: number): number {
	const d = new Date(ts);
	const day = (d.getUTCDay() + 6) % 7; // Monday = 0
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - day * DAY_MS;
}

function deriveKc(kcId: string, obs: Observation[], override?: { label?: string; kind?: KcKind }): KcState {
	const first = obs[0]!;
	let label = kcId;
	let kind: KcKind = "explain";
	let support = SUPPORT_START;
	let successRun = 0;
	let failRun = 0;
	let delayedCount = 0;
	let lastCountedDelayed = -Infinity;
	let transfers = 0;
	let compositions = 0;
	let lapses = 0;
	let anyUnaided = false;
	let correctUnassisted = 0;
	const errors: Record<string, number> = {};

	const levelNow = (): Level => {
		if (!anyUnaided) return 0;
		if (delayedCount < N2_SESSIONS) return 1;
		if (transfers < N3_TRANSFERS) return 2;
		return compositions >= 1 ? 4 : 3;
	};

	for (const o of obs) {
		if (o.kcLabel) label = o.kcLabel;
		if (o.kcKind) kind = o.kcKind;
		const delayed = o.sessionId !== first.sessionId && o.ts - first.ts >= DELAY_MS;
		const unaided = isUnaidedSuccess(o);
		const levelBefore = levelNow();
		if (o.errorType) errors[o.errorType] = (errors[o.errorType] ?? 0) + 1;

		if (unaided) {
			anyUnaided = true;
			correctUnassisted++;
			if (delayed && o.ts - lastCountedDelayed >= DELAY_MS) {
				delayedCount++;
				lastCountedDelayed = o.ts;
			}
			if (o.mode === "discrimination" || o.mode === "composition") transfers++;
			if (o.mode === "composition") compositions++;
			// Camino propio: a teaching question tagged transfer counts only on a retained (N2+) skill.
			if (o.transfer && levelBefore >= 2) {
				transfers++;
				if (o.transfer === "far") compositions++;
			}
		} else if (!o.correct && delayed && levelNow() >= 2) {
			lapses++;
			delayedCount = 0;
			lastCountedDelayed = o.ts;
		}

		if (unaided) {
			successRun++;
			failRun = 0;
			if (successRun >= SUPPORT_STEP_RUN) { support = Math.min(3, support + 1); successRun = 0; }
		} else if (!o.correct) {
			failRun++;
			successRun = 0;
			if (failRun >= SUPPORT_STEP_RUN) { support = Math.max(0, support - 1); failRun = 0; }
		} else {
			successRun = 0;
			failRun = 0;
		}
	}

	const last = obs[obs.length - 1]!;
	let nextDue: number | null = null;
	if (obs.some((o) => o.correct)) {
		if (!last.correct) nextDue = last.ts + FIRST_INTERVAL_DAYS * DAY_MS;
		else if (!isUnaidedSuccess(last)) nextDue = last.ts + DELAY_MS;
		else nextDue = last.ts + Math.min(FIRST_INTERVAL_DAYS * DAY_MS * INTERVAL_GROWTH ** delayedCount, MAX_INTERVAL_MS);
	}

	return {
		kcId,
		label: override?.label ?? label,
		kind: override?.kind ?? kind,
		level: levelNow(),
		support: support as Support,
		attempts: obs.length,
		correctUnassisted,
		lapses,
		firstSeen: first.ts,
		lastSeen: last.ts,
		nextDue,
		errors,
		delayedSessions: delayedCount,
		transfers,
	};
}

export function deriveLearnerState(
	observations: readonly Observation[],
	now: number,
	overrides: LearnerOverrides = {},
	opts: { lowTrustGraders?: ReadonlySet<string> } = {},
): LearnerState {
	const obs = observations
		.filter((o) => overrides.resetAt === undefined || o.ts >= overrides.resetAt)
		.map((o) => (o.grader && opts.lowTrustGraders?.has(o.grader) ? { ...o, lowTrust: true } : o))
		.slice()
		.sort((a, b) => a.ts - b.ts);

	const byKc = new Map<string, Observation[]>();
	for (const o of obs) {
		if (o.kcId.startsWith(UNTAGGED_PREFIX)) continue;
		const list = byKc.get(o.kcId) ?? [];
		list.push(o);
		byKc.set(o.kcId, list);
	}
	const kcs = [...byKc].map(([id, list]) => deriveKc(id, list, overrides.kcs?.[id])).sort((a, b) => b.lastSeen - a.lastSeen);

	const judged = obs.filter((o) => typeof o.confidence === "number" && !o.dontKnow);
	let calibration: Calibration | null = null;
	if (judged.length >= CALIBRATION_MIN) {
		const p = judged.map((o) => o.confidence! / 100);
		const y = judged.map((o) => (o.correct ? 1 : 0));
		const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
		calibration = { n: judged.length, bias: mean(p) - mean(y), brier: mean(p.map((pi, i) => (pi - y[i]!) ** 2)), confidence: mean(p), accuracy: mean(y) };
	}

	const firsts = new Map<string, Observation>();
	for (const o of obs) {
		if (o.kcId.startsWith(UNTAGGED_PREFIX)) continue;
		const key = `${o.kcId}\u0000${o.sessionId}`;
		if (!firsts.has(key)) firsts.set(key, o);
	}
	const weeks = new Map<number, { hits: number; n: number }>();
	for (const o of firsts.values()) {
		const w = weekStart(o.ts);
		const agg = weeks.get(w) ?? { hits: 0, n: 0 };
		agg.n++;
		if (isUnaidedSuccess(o)) agg.hits++;
		weeks.set(w, agg);
	}
	const firstAttemptUnassistedByWeek = [...weeks].sort((a, b) => a[0] - b[0]).map(([weekStart, { hits, n }]) => ({ weekStart, rate: hits / n, n }));

	const due = kcs.filter((k) => k.nextDue !== null && k.nextDue <= now).sort((a, b) => a.nextDue! - b.nextDue!);
	return { kcs, calibration, due, firstAttemptUnassistedByWeek };
}
