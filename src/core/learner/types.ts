/** LH2 learner engine — shared types (pure, no IO). */

export const KC_KINDS = ["recall", "recognize_when", "execute", "explain", "compose"] as const;
export type KcKind = (typeof KC_KINDS)[number];

/** A knowledge component: the unit of measurement. Proposed by the agent, held by the app. */
export interface KcTag {
	id: string;
	label: string;
	kind: KcKind;
}

export type ObservationSource = "quiz" | "probe" | "recall" | "explain" | "problem";
export type PracticeMode = "recall" | "discrimination" | "composition";

/** One graded attempt, projected from a saved chat. */
export interface Observation {
	ts: number;
	sessionId: string;
	sessionKind: "teaching" | "practice";
	kcId: string;
	kcLabel?: string;
	kcKind?: KcKind;
	source: ObservationSource;
	correct: boolean;
	dontKnow: boolean;
	assisted: boolean;
	confidence?: number;
	mode?: PracticeMode;
	errorType?: string;
	quoteVerified?: boolean;
	noNet?: boolean;
	/** record_grade only: "provider/model" of the grading assistant message. */
	grader?: string;
	/** Set by deriveLearnerState when the grader failed the capability check. */
	lowTrust?: boolean;
	/** Camino propio: a teaching question in a new context that does not name the idea.
	 *  Counts toward transfer only when the KC was already at N2+ (deriveLearnerState). */
	transfer?: "near" | "far";
}

export const UNTAGGED_PREFIX = "untagged:";

/** The learner's own corrections, persisted apart from the chats. */
export interface LearnerOverrides {
	resetAt?: number;
	kcs?: Record<string, { label?: string; kind?: KcKind }>;
}

/** Camino propio (Parte 3): one entry of the learner's open-question notebook. */
export interface OpenQuestion {
	id: string;
	text: string;
	createdAt: number;
	origin: "learner" | "agent" | "task";
	sessionId?: string;
	taskId?: string;
	kcIds?: string[];
	status: "open" | "answered" | "dropped";
	revisitAt?: number;
	answeredAt?: number;
	answerNote?: string;
}
