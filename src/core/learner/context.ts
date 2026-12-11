/**
 * LH2 learner engine — the learner-record block given to the agents.
 * Computed by the app; frozen per session by the server so the system
 * prompt stays stable (provider prompt caching).
 */
import { CONTEXT_MAX_KCS, DAY_MS, WARMUP_MAX } from "./params.ts";
import type { KcState, LearnerState } from "./state.ts";
import type { LearnerTask, OpenQuestion } from "./types.ts";

/** Suggested playbook per kind (teacher/07-playbooks.md); P4/P6/P7 come from the agent's own classification. */
export const PLAYBOOK_BY_KIND = { recall: "P3", execute: "P2", explain: "P1", recognize_when: "P5", compose: "P5" } as const;

const LEVEL_NAMES = ["N0 seen", "N1 understood in session", "N2 retained", "N3 near transfer", "N4 far transfer"] as const;

function line(k: KcState): string {
	const errors = Object.entries(k.errors).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([e, n]) => `${e}×${n}`).join(", ");
	return `- \`${k.kcId}\` · ${k.label} · ${k.kind} (${PLAYBOOK_BY_KIND[k.kind]}) · ${LEVEL_NAMES[k.level]} · support S${k.support}` +
		(k.lapses ? ` · lapses ${k.lapses}` : "") + (errors ? ` · errors: ${errors}` : "");
}

function questionsSection(qs: readonly OpenQuestion[] | undefined, now: number): string | undefined {
	if (!qs?.length) return undefined;
	return "### Open questions from the learner's notebook (offer due ones: \"can you answer this now?\" — never answer them for the learner)\n" +
		qs.map((q) => `- \`${q.id}\` · ${q.text}` + (q.revisitAt !== undefined && q.revisitAt <= now ? " · due" : "") + (q.kcIds?.length ? ` · skills: ${q.kcIds.join(", ")}` : "")).join("\n");
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

function tasksSection(tasks: readonly LearnerTask[] | undefined, now: number): string | undefined {
	if (!tasks?.length) return undefined;
	return "### Tasks (remind the learner briefly; they deliver in Progreso → Tareas → Entregar)\n" + tasks.map((t) => {
		const when = t.status === "revising" ? "rewrite ready" : t.dueAt !== undefined && t.dueAt < now ? `overdue since ${day(t.dueAt)}` : "due today";
		return `- \`${t.id}\` · ${t.kind} · ${t.brief.topic} · ${when}`;
	}).join("\n");
}

function taskUnderReviewSection(r: { task: LearnerTask; criteria: readonly { id: string; label: string }[] }): string {
	const { task, criteria } = r;
	const b = task.brief;
	const lines = [
		`### Task under review — \`${task.id}\` (${task.kind}${task.status === "revising" ? ", rewrite" : ""})`,
		`Topic: ${b.topic}`,
		`Guiding question: ${b.guidingQuestion}`,
		...(b.sourceType ? [`Source type asked for: ${b.sourceType}`] : []),
		...(b.withCraap ? ["The learner also hands in a CRAAP check of their source."] : []),
		"Criteria (judge each; ids are exact):",
		...criteria.map((c) => `- \`${c.id}\` — ${c.label}`),
	];
	const last = task.reviews.at(-1);
	if (last) lines.push("Questions from the previous review (check the rewrite against them):", ...last.questions.map((q) => `- ${q}`));
	return lines.join("\n");
}

export function renderLearnerContext(state: LearnerState, now: number, opts: {
	noNet?: boolean;
	questions?: readonly OpenQuestion[];
	tasks?: readonly LearnerTask[];
	taskUnderReview?: { task: LearnerTask; criteria: readonly { id: string; label: string }[] };
} = {}): string {
	const parts = ["## Learner record (computed by the app from past sessions — do not contradict it)"];
	if (opts.taskUnderReview) parts.push(taskUnderReviewSection(opts.taskUnderReview));
	if (opts.noNet) {
		parts.push("**This is a no-net session.** No hints, no nudges, no comments on partial attempts. The learner works alone; give the verdict and the solution only when they conclude or ask to end the problem.");
	}
	if (state.kcs.length === 0) {
		parts.push("No record yet. Tag every graded question and problem with `kc` so the next session can build on this one.");
		const qs = questionsSection(opts.questions, now);
		if (qs) parts.push(qs);
		const ts = tasksSection(opts.tasks, now);
		if (ts) parts.push(ts);
		return parts.join("\n\n");
	}
	const due = state.due.slice(0, WARMUP_MAX);
	if (due.length) {
		parts.push(
			`### Due for review (open the session with these, cued recall, one each, before new material)\n` +
			due.map((k) => `${line(k)} · overdue ${Math.max(0, Math.round((now - k.nextDue!) / DAY_MS))}d`).join("\n") +
			(state.due.length > due.length ? `\n(${state.due.length - due.length} more due — spread them over later sessions; never mention a backlog.)` : ""),
		);
	}
	const known = state.kcs.slice(0, CONTEXT_MAX_KCS);
	parts.push(
		"### Known skills (reuse these ids when a question measures the same skill)\n" + known.map(line).join("\n") +
		(state.kcs.length > known.length ? `\n(${state.kcs.length - known.length} older skills omitted.)` : ""),
	);
	const qs = questionsSection(opts.questions, now);
	if (qs) parts.push(qs);
	const ts = tasksSection(opts.tasks, now);
	if (ts) parts.push(ts);
	if (state.calibration) {
		const pct = Math.round(state.calibration.bias * 100);
		parts.push(`### Calibration\nOver ${state.calibration.n} rated answers the learner's confidence is ${pct >= 0 ? `${pct} points above` : `${-pct} points below`} their accuracy (Brier ${state.calibration.brier.toFixed(2)}).`);
	}
	return parts.join("\n\n");
}
