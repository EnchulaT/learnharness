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
import { briefProblems, canPropose } from "../../core/learner/tasks.ts";
import { MAX_OPEN_TASKS } from "../../core/learner/params.ts";
import { invalidInputResult } from "../tool-execute.ts";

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
	return { propose_task: proposeTask };
}
