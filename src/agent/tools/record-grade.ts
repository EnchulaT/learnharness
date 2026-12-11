/**
 * LH2 learner engine — `record_grade`: the agent PROPOSES a verdict on a
 * free-recall answer; the app records it. The learner record projects it
 * into an observation (core/learner/observations.ts), verifying that the
 * quoted evidence really appears in the learner's answer — an unverified
 * quote never raises a mastery level. Non-terminating: the turn goes on.
 */
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ChatStore } from "../../core/ports.ts";
import { invalidInputResult } from "../tool-execute.ts";

export const recordGradeInput = Type.Object({
	questionId: Type.String({ description: "REQUIRED — the tool call id of the answered recall/explain question you are grading." }),
	verdict: Type.Union([Type.Literal("correct"), Type.Literal("partial"), Type.Literal("incorrect")], {
		description: "REQUIRED — correct, partial or incorrect, judged strictly against your committed answer (bare word).",
	}),
	quote: Type.String({
		description: "REQUIRED — a short verbatim excerpt of the learner's own answer that justifies the verdict. Copy it exactly; the app checks it.",
	}),
	assisted: Type.Boolean({ description: "REQUIRED — true if the learner got a hint or help on this question before answering." }),
	errorType: Type.Optional(
		Type.Union([Type.Literal("slip"), Type.Literal("misconception"), Type.Literal("strategy"), Type.Literal("prerequisite"), Type.Literal("reading"), Type.Literal("unknown")], {
			description: "For partial/incorrect: slip (right method, wrong execution), misconception, strategy (wrong method chosen), prerequisite (an earlier skill failed), reading (misread the question), unknown.",
		}),
	),
	transfer: Type.Optional(
		Type.Union([Type.Literal("near"), Type.Literal("far")], {
			description: "Set when the question put the idea in a new context without naming it: near = new surface, far = another subject or a combination.",
		}),
	),
});

const GRADABLE = new Set(["recall", "explain"]);

export function recordGradeTool(ctx: { chatId: string; chatStore: Pick<ChatStore, "getChat"> }): AgentTool<typeof recordGradeInput> {
	return {
		name: "record_grade",
		label: "record_grade",
		description:
			"Record your verdict on an answered free-recall question in the learner record (kept across sessions). " +
			"Call it right after reading each recall/explain answer, before replying. Does not end the turn.",
		parameters: recordGradeInput,
		executionMode: "sequential",
		execute: async (_toolCallId, input) => {
			const record = ctx.chatStore.getChat(ctx.chatId);
			const messages = record?.messages ?? [];
			let question: string | undefined;
			let answered = false;
			let alreadyGraded = false;
			for (const m of messages) {
				if (m.role === "assistant") {
					for (const block of m.content) {
						if (block.type !== "toolCall") continue;
						if (block.id === input.questionId) question = block.name;
						if (block.name === "record_grade" && (block.arguments as { questionId?: unknown })?.questionId === input.questionId) alreadyGraded = true;
					}
				} else if (m.role === "toolResult" && m.toolCallId === input.questionId) {
					answered = (m.details as { dismissed?: unknown } | null)?.dismissed !== true;
				}
			}
			const problems: string[] = [];
			if (!question) problems.push(`questionId "${input.questionId}" matches no question in this session.`);
			else if (!GRADABLE.has(question)) problems.push(`"${question}" answers are graded by the app — record_grade is only for recall/explain.`);
			else if (!answered) problems.push("That question has no learner answer yet.");
			else if (alreadyGraded) problems.push("That answer is already graded.");
			if (!input.quote.trim()) problems.push("quote is empty — copy a short excerpt of the learner's answer.");
			if (problems.length > 0) return invalidInputResult("record_grade", problems);
			return { content: [{ type: "text", text: "Recorded." }], details: null };
		},
	};
}
