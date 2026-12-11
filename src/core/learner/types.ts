/** LH2 learner engine — shared types (pure, no IO). */

export const KC_KINDS = ["recall", "recognize_when", "execute", "explain", "compose"] as const;
export type KcKind = (typeof KC_KINDS)[number];

/** A knowledge component: the unit of measurement. Proposed by the agent, held by the app. */
export interface KcTag {
	id: string;
	label: string;
	kind: KcKind;
}

export type ObservationSource = "quiz" | "probe" | "recall" | "explain" | "problem" | "task";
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

/** Camino propio (Parte 4): reading and research tasks. */
export type TaskKind = "summary" | "reading_card" | "review" | "transfer";
export type TaskStatus = "proposed" | "assigned" | "submitted" | "reviewed" | "revising" | "done" | "dropped";

/** What to look for — never the source itself. */
export interface TaskBrief {
	topic: string;
	guidingQuestion: string;
	sourceType: string;
	searchHints: string[];
	withCraap: boolean;
}

export interface CraapRecord {
	currency: string;
	relevance: string;
	authority: string;
	accuracy: string;
	purpose: string;
}

export interface TaskSubmission {
	at: number;
	sessionId: string;
	/** The learner-confirmed text (transcribed from a photo or pasted, then confirmed). */
	text: string;
	transcribed: boolean;
	/** The transcribe_submission call this text was confirmed in (one review per transcription). */
	transcriptionId?: string;
	source?: { reference: string; craap: CraapRecord; verdict: string };
}

export interface TaskReview {
	at: number;
	sessionId: string;
	criteria: { id: string; met: boolean; quote?: string; quoteVerified: boolean }[];
	questions: string[];
	grader?: string;
}

export interface LearnerTask {
	id: string;
	kind: TaskKind;
	kcIds: string[];
	brief: TaskBrief;
	createdAt: number;
	dueAt?: number;
	status: TaskStatus;
	submissions: TaskSubmission[];
	reviews: TaskReview[];
	revisionAfter?: number;
	/** The agent's suggested deadline, applied only when the learner accepts. */
	proposedDueInDays?: number;
}
