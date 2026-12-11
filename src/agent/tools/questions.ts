/**
 * Camino propio, Parte 3 — the open-question notebook tools. The agent
 * PROPOSES (notes a question, marks one answered with the learner's own
 * words); the app checks and records through the LearnerWorkPort. Both
 * are non-terminating: the turn goes on.
 */
import { randomUUID } from "node:crypto";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { LearnerWorkPort } from "../../core/ports.ts";
import type { LhMessage } from "../../core/native-messages.ts";
import { normalizeForQuote } from "../../core/learner/observations.ts";
import { DAY_MS, REVISIT_DAYS } from "../../core/learner/params.ts";
import { invalidInputResult } from "../tool-execute.ts";

export interface QuestionToolContext {
	chatId: string;
	chatStore: { getChat(id: string): { messages: LhMessage[] } | null };
	work: LearnerWorkPort;
}

const MAX_TEXT = 600;
const revisitDays = Type.Optional(Type.Integer({ minimum: 1, maximum: 365, description: `Days until the notebook offers it again (default ${REVISIT_DAYS}).` }));

export const noteQuestionInput = Type.Object({
	text: Type.String({ description: "REQUIRED — the question in the learner's own words (verbatim when they said it; otherwise a close paraphrase of what they said)." }),
	origin: Type.Union([Type.Literal("learner"), Type.Literal("agent"), Type.Literal("task")], {
		description: "learner = the learner asked to note it; agent = you are noting a doubt the learner left open; task = an item from the \"not understood / to look into\" part of a task delivery.",
	}),
	kcIds: Type.Optional(Type.Array(Type.String(), { description: "Skill ids from the learner record this question touches." })),
	revisitInDays: revisitDays,
});

export const updateQuestionInput = Type.Object({
	id: Type.String({ description: "REQUIRED — the notebook question id (as listed in the learner record block)." }),
	status: Type.Union([Type.Literal("answered"), Type.Literal("open")], {
		description: "answered = the learner answered it in their own words in this session; open = keep it open (use revisitInDays to postpone).",
	}),
	answerQuote: Type.Optional(Type.String({ description: "REQUIRED for answered — a short verbatim excerpt of the learner's own answer in this session. The app checks it." })),
	revisitInDays: revisitDays,
});

/** Everything the learner wrote in this session: messages, answers, thinking fields. */
function learnerText(messages: readonly LhMessage[]): string {
	const parts: string[] = [];
	for (const m of messages) {
		if (m.role === "user") {
			const content = (m as { content: unknown }).content;
			if (typeof content === "string") parts.push(content);
			else if (Array.isArray(content)) for (const b of content) if ((b as { type?: string }).type === "text") parts.push(String((b as { text?: unknown }).text ?? ""));
		} else if (m.role === "toolResult") {
			const d = (m as { details?: unknown }).details;
			if (d && typeof d === "object") for (const key of ["text", "thinking", "note", "readingThinking"]) {
				const v = (d as Record<string, unknown>)[key];
				if (typeof v === "string") parts.push(v);
			}
		}
	}
	return normalizeForQuote(parts.join(" \n "));
}

export function questionNotebookTools(ctx: QuestionToolContext): Record<string, AgentTool<any>> {
	const noteQuestion: AgentTool<typeof noteQuestionInput> = {
		name: "note_question",
		label: "note_question",
		description:
			"Save a question to the learner's open-question notebook (kept across sessions; the app brings it back when it is due). " +
			"Never answer it for them. Does not end the turn.",
		parameters: noteQuestionInput,
		executionMode: "sequential",
		execute: async (_id, input) => {
			const text = input.text.trim();
			const problems: string[] = [];
			if (!text) problems.push("text is empty — write the learner's question.");
			if (text.length > MAX_TEXT) problems.push(`text is longer than ${MAX_TEXT} characters — keep the question itself.`);
			if (problems.length) return invalidInputResult("note_question", problems);
			const now = ctx.work.now();
			const id = `q_${randomUUID().slice(0, 8)}`;
			ctx.work.saveQuestion({
				id, text, createdAt: now, origin: input.origin, sessionId: ctx.chatId, status: "open",
				...(input.kcIds?.length ? { kcIds: input.kcIds } : {}),
				revisitAt: now + (input.revisitInDays ?? REVISIT_DAYS) * DAY_MS,
			});
			return { content: [{ type: "text", text: `Saved to the notebook as ${id}.` }], details: null };
		},
	};

	const updateQuestion: AgentTool<typeof updateQuestionInput> = {
		name: "update_question",
		label: "update_question",
		description:
			"Mark a notebook question answered (with a verbatim quote of the learner's own answer) or keep it open and postpone it. Does not end the turn.",
		parameters: updateQuestionInput,
		executionMode: "sequential",
		execute: async (_id, input) => {
			const q = ctx.work.listQuestions().find((x) => x.id === input.id);
			if (!q) return invalidInputResult("update_question", [`id "${input.id}" matches no notebook question.`]);
			const now = ctx.work.now();
			if (input.status === "answered") {
				const quote = normalizeForQuote(input.answerQuote ?? "");
				if (!quote) return invalidInputResult("update_question", ["answerQuote is required to mark it answered — copy the learner's own words."]);
				const said = learnerText(ctx.chatStore.getChat(ctx.chatId)?.messages ?? []);
				if (!said.includes(quote)) return invalidInputResult("update_question", ["answerQuote is not in the learner's messages in this session — the learner must answer it in their own words first."]);
				ctx.work.saveQuestion({ ...q, status: "answered", answeredAt: now, answerNote: input.answerQuote!.trim() });
				return { content: [{ type: "text", text: "Marked answered." }], details: null };
			}
			ctx.work.saveQuestion({ ...q, status: "open", ...(input.revisitInDays ? { revisitAt: now + input.revisitInDays * DAY_MS } : {}) });
			return { content: [{ type: "text", text: input.revisitInDays ? `Postponed ${input.revisitInDays} days.` : "Kept open." }], details: null };
		},
	};

	return { note_question: noteQuestion, update_question: updateQuestion };
}
