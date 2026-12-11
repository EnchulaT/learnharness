/**
 * Camino propio, Parte 4 — reading and research task tools. The agent
 * PROPOSES a task (what to look for, never the source); the learner accepts
 * or declines it in Progreso. Non-terminating.
 */
import { randomUUID } from "node:crypto";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { LearnerWorkPort } from "../../core/ports.ts";
import type { LhMessage } from "../../core/native-messages.ts";
import { briefProblems, canPropose, criteriaFor, transition } from "../../core/learner/tasks.ts";
import { normalizeForQuote } from "../../core/learner/observations.ts";
import type { LearnerTask, TaskReview, TaskSubmission } from "../../core/learner/types.ts";
import { MAX_OPEN_TASKS, REVIEW_QUESTIONS_MAX, REVIEW_QUESTIONS_MIN } from "../../core/learner/params.ts";
import { invalidInputResult, questionResult } from "../tool-execute.ts";

export interface TaskToolContext {
	chatId: string;
	chatStore: { getChat(id: string): { messages: LhMessage[]; taskId?: string } | null };
	work: LearnerWorkPort;
}

export const taskKindSchema = Type.Union([Type.Literal("summary"), Type.Literal("reading_card"), Type.Literal("review"), Type.Literal("transfer")], {
	description: "summary = faithful summary of a source; reading_card = reading card (thesis, arguments, links to what they study, what they did not understand); review = critical review with a personal position; transfer = apply the idea in another context or rewrite it as another kind of text.",
});

export const proposeTaskInput = Type.Object({
	kind: taskKindSchema,
	kcIds: Type.Array(Type.String(), { description: "Skill ids from the learner record the task works on (may be empty)." }),
	brief: Type.Object({
		topic: Type.String({ description: "REQUIRED — what the source should be about, in the learner's language." }),
		guidingQuestion: Type.String({ description: "REQUIRED — the question the source must help answer." }),
		sourceType: Type.String({ description: "The kind of source to look for (e.g. a review article, a textbook chapter, a news report) — never a specific title, author or site." }),
		searchHints: Type.Array(Type.String(), { description: "Where or how to look: kinds of places, search words, what to check. Never a link, DOI, title or the answer." }),
		withCraap: Type.Boolean({ description: "true when the learner must judge the source with CRAAP (currency, relevance, authority, accuracy, purpose) and hand that in too." }),
	}),
	dueInDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 30, description: "Suggested days to deliver once accepted (default 3)." })),
});

const craapSchema = Type.Object({
	currency: Type.String({ description: "Currency: is it recent enough for this topic — the learner's words." }),
	relevance: Type.String({ description: "Relevance: does it answer the guiding question — the learner's words." }),
	authority: Type.String({ description: "Authority: who wrote it and why they can be trusted — the learner's words." }),
	accuracy: Type.String({ description: "Accuracy: is it supported and checkable — the learner's words." }),
	purpose: Type.String({ description: "Purpose: why it exists (inform, sell, persuade) — the learner's words." }),
});

export const transcribeSubmissionInput = Type.Object({
	taskId: Type.String({ description: "REQUIRED — the task this delivery belongs to." }),
	text: Type.String({ description: "REQUIRED — your exact transcription of the learner's delivery (photo or pasted text). Copy, never improve, correct or summarise it; mark illegible words with [?]." }),
	source: Type.Optional(Type.Object({
		reference: Type.String({ description: "The source as the learner cites it." }),
		craap: craapSchema,
		verdict: Type.String({ description: "The learner's own verdict on whether the source is usable." }),
	}, { description: "The learner's source and CRAAP check, transcribed as they wrote them (when the task asks for CRAAP)." })),
});

export const reviewTaskInput = Type.Object({
	taskId: Type.String({ description: "REQUIRED — the task under review." }),
	transcriptionId: Type.String({ description: "REQUIRED — the tool call id of the transcribe_submission the learner confirmed." }),
	criteria: Type.Array(Type.Object({
		id: Type.String({ description: "A criterion id from the Task under review block." }),
		met: Type.Boolean({ description: "true only when the confirmed text clearly meets it." }),
		quote: Type.Optional(Type.String({ description: "REQUIRED when met — a short verbatim excerpt of the confirmed text that shows it. The app checks it; without it the criterion counts as not met." })),
	}), { description: "REQUIRED — every criterion of the task, each exactly once." }),
	questions: Type.Array(Type.String(), { description: `REQUIRED — ${REVIEW_QUESTIONS_MIN} to ${REVIEW_QUESTIONS_MAX} questions that help the learner improve the text themselves. Questions only: never a correction, a rewritten sentence or a grade.` }),
});

/** The confirmed text of a transcription call in this session, or why there is none. */
function confirmedTranscription(messages: readonly LhMessage[], taskId: string, callId: string): { text: string; source?: TaskSubmission["source"] } | string {
	let call: { arguments: Record<string, unknown> } | undefined;
	for (const m of messages) {
		if (m.role === "assistant") {
			for (const b of m.content) if (b.type === "toolCall" && b.id === callId && b.name === "transcribe_submission") call = b as unknown as { arguments: Record<string, unknown> };
		} else if (m.role === "toolResult" && m.toolCallId === callId && call) {
			const d = (m.details ?? {}) as { text?: unknown; dismissed?: unknown };
			if (d.dismissed === true || typeof d.text !== "string" || !d.text.trim()) return "the transcription is not confirmed yet — the learner dismissed it or left it empty.";
			if (call.arguments.taskId !== taskId) return "that transcription belongs to another task.";
			const source = call.arguments.source as TaskSubmission["source"] | undefined;
			return { text: d.text, ...(source && typeof source === "object" ? { source } : {}) };
		}
	}
	return call ? "the transcription is not confirmed yet — wait for the learner to correct and confirm it." : `transcriptionId "${callId}" matches no transcribe_submission call in this session.`;
}

export function taskTools(ctx: TaskToolContext): Record<string, AgentTool<any>> {
	const proposeTask: AgentTool<typeof proposeTaskInput> = {
		name: "propose_task",
		label: "propose_task",
		description:
			"Propose a reading/research task to the learner (kept across sessions). Say roughly what to look for; the learner finds and judges the source. " +
			"It starts as a proposal: the learner accepts or declines it in Progreso. Does not end the turn.",
		parameters: proposeTaskInput,
		executionMode: "sequential",
		execute: async (_id, input) => {
			const brief = { ...input.brief, searchHints: input.brief.searchHints.map((h) => h.trim()).filter(Boolean) };
			const problems = briefProblems(brief);
			if (!canPropose(ctx.work.listTasks())) problems.push(`The learner already has ${MAX_OPEN_TASKS} open tasks — let them finish one before proposing another.`);
			if (problems.length) return invalidInputResult("propose_task", problems);
			const id = `t_${randomUUID().slice(0, 8)}`;
			ctx.work.saveTask({
				id, kind: input.kind, kcIds: input.kcIds, brief, createdAt: ctx.work.now(), status: "proposed", submissions: [], reviews: [],
				...(input.dueInDays ? { proposedDueInDays: input.dueInDays } : {}),
			});
			return {
				content: [{ type: "text", text: `Proposed as ${id}. The learner decides: they accept or decline it in Progreso (Tareas). Tell them briefly what it asks and that it waits there; do not assume it is accepted.` }],
				details: null,
			};
		},
	};
	const openTask = (taskId: string): LearnerTask | string => {
		const task = ctx.work.listTasks().find((t) => t.id === taskId);
		if (!task) return `taskId "${taskId}" matches no task.`;
		// A delivery is reviewed only in the practice session opened for it (where the
		// rewrite delay and the Task under review block apply).
		if (ctx.chatStore.getChat(ctx.chatId)?.taskId !== taskId) {
			return `this session is not the delivery session for task ${taskId}. The learner delivers it from Progreso → Tareas → Entregar.`;
		}
		if (task.status !== "assigned" && task.status !== "revising") return `task ${taskId} is not waiting for a delivery (it is ${task.status}).`;
		return task;
	};

	const transcribeSubmission: AgentTool<typeof transcribeSubmissionInput> = {
		name: "transcribe_submission",
		label: "transcribe_submission",
		description:
			"Show the learner your transcription of their delivery (photo or pasted text) so they correct and confirm it. " +
			"Ends the turn; their confirmed text arrives as this call's result and is the only text you review.",
		parameters: transcribeSubmissionInput,
		executionMode: "sequential",
		execute: async (_id, input) => {
			const task = openTask(input.taskId);
			const problems = typeof task === "string" ? [task] : [];
			if (!input.text.trim()) problems.push("text is empty — transcribe the delivery.");
			if (problems.length) return invalidInputResult("transcribe_submission", problems);
			return questionResult();
		},
	};

	const reviewTask: AgentTool<typeof reviewTaskInput> = {
		name: "review_task",
		label: "review_task",
		description:
			"Record your review of a confirmed task delivery: each criterion met or not (with a verbatim quote when met) and questions for the learner's rewrite. Does not end the turn.",
		parameters: reviewTaskInput,
		executionMode: "sequential",
		execute: async (_id, input) => {
			const task = openTask(input.taskId);
			if (typeof task === "string") return invalidInputResult("review_task", [task]);
			const chat = ctx.chatStore.getChat(ctx.chatId);
			const confirmed = confirmedTranscription(chat?.messages ?? [], input.taskId, input.transcriptionId);
			if (typeof confirmed === "string") return invalidInputResult("review_task", [confirmed]);
			const problems: string[] = [];
			if (task.submissions.some((s) => s.transcriptionId === input.transcriptionId)) problems.push("that transcription is already reviewed — ask the learner for the rewrite.");
			const expected = criteriaFor(task).map((c) => c.id);
			const given = input.criteria.map((c) => c.id);
			if (given.length !== expected.length || new Set(given).size !== given.length || !expected.every((id) => given.includes(id))) {
				problems.push(`criteria must be exactly these ids, each once: ${expected.join(", ")}.`);
			}
			const qs = input.questions.map((q) => q.trim()).filter(Boolean);
			if (qs.length < REVIEW_QUESTIONS_MIN || qs.length > REVIEW_QUESTIONS_MAX) problems.push(`give ${REVIEW_QUESTIONS_MIN} to ${REVIEW_QUESTIONS_MAX} questions.`);
			if (qs.some((q) => !/[?？]$/.test(q))) problems.push("every entry of questions must be a question (ending in ?) — no corrections or statements.");
			if (problems.length) return invalidInputResult("review_task", problems);

			const now = ctx.work.now();
			const text = normalizeForQuote(confirmed.text);
			const criteria: TaskReview["criteria"] = expected.map((id) => {
				const c = input.criteria.find((x) => x.id === id)!;
				const quote = c.quote?.trim() ?? "";
				const verified = c.met && quote.length > 0 && text.includes(normalizeForQuote(quote));
				return verified ? { id, met: true, quote, quoteVerified: true } : { id, met: false, quoteVerified: false };
			});
			const submission: TaskSubmission = {
				at: now, sessionId: ctx.chatId, text: confirmed.text, transcribed: true, transcriptionId: input.transcriptionId,
				...(confirmed.source ? { source: confirmed.source } : {}),
			};
			const review: TaskReview = { at: now, sessionId: ctx.chatId, criteria, questions: qs };
			const allMet = criteria.every((c) => c.met);
			let next = transition(task, "submitted", now);
			next = transition({ ...next, submissions: [...task.submissions, submission], reviews: [...task.reviews, review] }, "reviewed", now);
			next = transition(next, allMet ? "done" : "revising", now);
			ctx.work.saveTask(next);
			const unverified = input.criteria.filter((c) => c.met && !criteria.find((x) => x.id === c.id)!.met).map((c) => c.id);
			return {
				content: [{ type: "text", text:
					(allMet ? "Recorded. Every criterion is met; the task is done." : "Recorded. The task waits for a rewrite (the learner can deliver it from tomorrow).") +
					(unverified.length ? ` Not verified (quote not found in the confirmed text), counted as not met: ${unverified.join(", ")}.` : "") +
					" Now give the learner your questions — not corrections." }],
				details: null,
			};
		},
	};

	return { propose_task: proposeTask, transcribe_submission: transcribeSubmission, review_task: reviewTask };
}
