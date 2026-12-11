/**
 * Camino propio, Parte 4 — reading and research tasks (pure). The AI says
 * roughly what to look for; the learner finds and judges the source, writes,
 * and rewrites after review questions. The code holds the state: briefs
 * never carry a source, open tasks are capped, transitions are explicit.
 *
 * Criteria are written in our own words from the class materials (Vida
 * Universitaria): summary — Tenorio; reading card — Delgado Mendoza's card
 * models; review — Tenorio and Sampson; transfer — the class peer-review
 * rewriting exercise (Villalobos 2006); CRAAP — Blakeslee, CSU Chico.
 */
import { DELAY_MIN_HOURS, HOUR_MS, MAX_OPEN_TASKS, TASKS_IN_CONTEXT } from "./params.ts";
import type { LearnerTask, Observation, TaskBrief, TaskKind, TaskStatus } from "./types.ts";

export const TASK_KINDS: readonly TaskKind[] = ["summary", "reading_card", "review", "transfer"];

export const TASK_CRITERIA: Record<TaskKind, readonly { id: string; label: string }[]> = {
	summary: [
		{ id: "all-main-ideas", label: "Every main idea of the source is there, none invented" },
		{ id: "faithful-no-opinion", label: "Faithful to the author: no personal comment or judgement" },
		{ id: "follows-order", label: "Follows the source's order and its logical connections" },
		{ id: "own-words", label: "Written in the learner's own words, with only brief quotes" },
	],
	reading_card: [
		{ id: "thesis", label: "States the text's thesis" },
		{ id: "arguments", label: "Lays out the arguments that support it" },
		{ id: "contribution", label: "Says how the text contributes to what the learner is studying" },
		{ id: "convergence", label: "Names concepts that meet what the learner already knows" },
		{ id: "not-understood", label: "Lists what was not understood and what to look into" },
	],
	review: [
		{ id: "presentation", label: "Presents the text and its author" },
		{ id: "text-plan", label: "Describes how the text is organised" },
		{ id: "what-it-means", label: "Explains what the text means to say" },
		{ id: "what-it-says", label: "Reports what the text actually says" },
		{ id: "conclusion", label: "Draws a conclusion" },
		{ id: "personal-position", label: "Takes and argues a personal position" },
	],
	transfer: [
		{ id: "idea-identified", label: "Identifies the idea being carried over" },
		{ id: "new-context", label: "Applies it in a genuinely different context or kind of text" },
		{ id: "essential-kept", label: "Keeps what is essential about the idea" },
		{ id: "limits-named", label: "Names where the idea stops working in the new context" },
	],
};

export const CRAAP_CRITERIA: readonly { id: string; label: string }[] = [
	{ id: "craap-complete", label: "The source check covers currency, relevance, authority, accuracy and purpose" },
	{ id: "craap-justified", label: "Each part of the source check is justified, and the verdict follows from it" },
];

/** The criteria a review must judge, in order. */
export function criteriaFor(task: Pick<LearnerTask, "kind" | "brief">): { id: string; label: string }[] {
	return [...TASK_CRITERIA[task.kind], ...(task.brief.withCraap ? CRAAP_CRITERIA : [])];
}

const URL_RE = /https?:\/\/|www\./i;
const DOI_RE = /\b10\.\d{4,9}\/\S+/;

/** Problems that keep a brief from being saved. The AI never hands over the source. */
export function briefProblems(brief: TaskBrief): string[] {
	const problems: string[] = [];
	if (!brief.topic.trim()) problems.push("topic is empty.");
	if (!brief.guidingQuestion.trim()) problems.push("guidingQuestion is empty.");
	const fields: [string, string][] = [
		["topic", brief.topic], ["guidingQuestion", brief.guidingQuestion], ["sourceType", brief.sourceType],
		...brief.searchHints.map((h): [string, string] => ["searchHints", h]),
	];
	for (const [name, value] of fields) {
		if (URL_RE.test(value) || DOI_RE.test(value)) {
			const msg = `${name} contains a link or DOI — say what to look for, never the source itself.`;
			if (!problems.includes(msg)) problems.push(msg);
		}
	}
	return problems;
}

const OPEN: ReadonlySet<TaskStatus> = new Set(["assigned", "submitted", "reviewed", "revising"]);
export const isOpenTask = (t: Pick<LearnerTask, "status">) => OPEN.has(t.status);

export function canPropose(tasks: readonly LearnerTask[]): boolean {
	return tasks.filter(isOpenTask).length < MAX_OPEN_TASKS;
}

const ALLOWED: Record<TaskStatus, readonly TaskStatus[]> = {
	proposed: ["assigned", "dropped"],
	assigned: ["submitted", "dropped"],
	submitted: ["reviewed"],
	reviewed: ["revising", "done"],
	revising: ["submitted", "done", "dropped"],
	done: [],
	dropped: [],
};

export class TaskTransitionError extends Error {}

export function transition(task: LearnerTask, to: TaskStatus, now: number): LearnerTask {
	if (!ALLOWED[task.status].includes(to)) throw new TaskTransitionError(`A task cannot go from ${task.status} to ${to}.`);
	const next: LearnerTask = { ...task, status: to };
	if (to === "revising") next.revisionAfter = now + DELAY_MIN_HOURS * HOUR_MS;
	return next;
}

const endOfLocalDay = (now: number) => {
	const d = new Date(now);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
};

/** Reminders for the learner block: overdue, rewrite ready, due today — in that order. */
export function tasksForContext(tasks: readonly LearnerTask[], now: number): LearnerTask[] {
	const overdue = tasks.filter((t) => t.status === "assigned" && t.dueAt !== undefined && t.dueAt < now).sort((a, b) => a.dueAt! - b.dueAt!);
	const rewrite = tasks.filter((t) => t.status === "revising" && t.revisionAfter !== undefined && t.revisionAfter <= now);
	const today = tasks.filter((t) => t.status === "assigned" && t.dueAt !== undefined && t.dueAt >= now && t.dueAt <= endOfLocalDay(now));
	return [...overdue, ...rewrite, ...today].slice(0, TASKS_IN_CONTEXT);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const STATUSES = new Set<string>(["proposed", "assigned", "submitted", "reviewed", "revising", "done", "dropped"]);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Valid tasks only; malformed entries are dropped. */
export function parseTasks(raw: unknown): LearnerTask[] {
	if (!Array.isArray(raw)) return [];
	const out: LearnerTask[] = [];
	for (const r of raw) {
		if (!isRecord(r) || typeof r.id !== "string" || !r.id || !TASK_KINDS.includes(r.kind as TaskKind) || !STATUSES.has(r.status as string)) continue;
		if (typeof r.createdAt !== "number" || !isRecord(r.brief)) continue;
		const b = r.brief;
		if (typeof b.topic !== "string" || typeof b.guidingQuestion !== "string") continue;
		const task: LearnerTask = {
			id: r.id,
			kind: r.kind as TaskKind,
			kcIds: strings(r.kcIds),
			brief: { topic: b.topic, guidingQuestion: b.guidingQuestion, sourceType: typeof b.sourceType === "string" ? b.sourceType : "", searchHints: strings(b.searchHints), withCraap: b.withCraap === true },
			createdAt: r.createdAt,
			status: r.status as TaskStatus,
			submissions: Array.isArray(r.submissions) ? (r.submissions.filter(isRecord) as unknown as LearnerTask["submissions"]) : [],
			reviews: Array.isArray(r.reviews) ? (r.reviews.filter(isRecord) as unknown as LearnerTask["reviews"]) : [],
		};
		if (typeof r.dueAt === "number") task.dueAt = r.dueAt;
		if (typeof r.revisionAfter === "number") task.revisionAfter = r.revisionAfter;
		if (typeof r.proposedDueInDays === "number") task.proposedDueInDays = r.proposedDueInDays;
		out.push(task);
	}
	return out;
}

export function upsertTask(tasks: readonly LearnerTask[], t: LearnerTask): LearnerTask[] {
	const i = tasks.findIndex((x) => x.id === t.id);
	return i < 0 ? [...tasks, t] : tasks.map((x, j) => (j === i ? t : x));
}

/** Every task review becomes evidence: one observation per KC per review. Correct only
 *  when every criterion is met and every met quote was found in the confirmed text.
 *  A transfer task is near transfer (it counts only on an N2+ skill, deriveLearnerState). */
export function observationsFromTasks(tasks: readonly LearnerTask[]): Observation[] {
	const out: Observation[] = [];
	for (const t of tasks) {
		for (const r of t.reviews) {
			const met = r.criteria.filter((c) => c.met);
			const quoteVerified = met.every((c) => c.quoteVerified === true);
			const correct = r.criteria.length > 0 && r.criteria.every((c) => c.met) && quoteVerified;
			for (const kcId of t.kcIds) {
				out.push({
					ts: r.at, sessionId: r.sessionId, sessionKind: "practice", kcId, source: "task",
					correct, dontKnow: false, assisted: false, quoteVerified,
					...(t.kind === "transfer" ? { transfer: "near" as const } : {}),
				});
			}
		}
	}
	return out;
}
