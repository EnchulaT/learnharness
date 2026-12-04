"use strict";
/**
 * DOMC (discrete-option multiple choice) — backend: schemas, validation and
 * deterministic grading. Options are shown one at a time; the learner says
 * yes/no to each. Stop rule: the first "yes" ends the item (correct only on
 * the right option); reaching the right option ends it either way.
 */

const QUESTION_TYPE_ID = "domc";
const KC_KINDS = ["recall", "recognize_when", "execute", "explain", "compose"];

/** Stable shuffled order for a question (FNV-1a seeded LCG Fisher–Yates). Mirrored in main.js. */
function order(questionId, n) {
	let h = 2166136261;
	for (let i = 0; i < questionId.length; i++) { h ^= questionId.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
	const idx = Array.from({ length: n }, (_, i) => i);
	for (let i = n - 1; i > 0; i--) {
		h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
		const j = h % (i + 1);
		[idx[i], idx[j]] = [idx[j], idx[i]];
	}
	return idx;
}

function questionProblems(payload) {
	const problems = [];
	const options = Array.isArray(payload?.options) ? payload.options : [];
	if (options.length < 3 || options.length > 6) problems.push("Give 3–6 options.");
	const norm = options.map((o) => String(o).trim().toLowerCase());
	if (new Set(norm).size !== norm.length) problems.push("Options must be distinct.");
	if (norm.some((o) => !o)) problems.push("Options cannot be empty.");
	if (norm.some((o) => /\b(all|none) of the above\b|\b(todas|ninguna) de las anteriores\b/.test(o))) problems.push("Each option is judged alone: no 'all/none of the above'.");
	if (!Number.isInteger(payload?.correctIndex) || payload.correctIndex < 0 || payload.correctIndex >= options.length) problems.push("correctIndex must point at one of the options.");
	return problems;
}

function answerProblems(payload, answer) {
	const seen = Array.isArray(answer?.seen) ? answer.seen : [];
	const n = Array.isArray(payload?.options) ? payload.options.length : 0;
	if (seen.length === 0) return ["No option was answered."];
	const used = new Set();
	for (let i = 0; i < seen.length; i++) {
		const { option, accept } = seen[i] ?? {};
		if (!Number.isInteger(option) || option < 0 || option >= n) return ["Unknown option."];
		if (used.has(option)) return ["An option was answered twice."];
		used.add(option);
		const stops = accept === true || option === payload.correctIndex;
		if (stops !== (i === seen.length - 1)) return [stops ? "Answers continue after the item ended." : "The item is not finished."];
	}
	return [];
}

function gradeDomc(payload, answer) {
	const last = answer.seen[answer.seen.length - 1];
	return { correct: last.accept === true && last.option === payload.correctIndex, accepted: last.accept ? last.option : null, shown: answer.seen.length };
}

const questionSchema = {
	type: "object",
	properties: {
		options: { type: "array", minItems: 3, maxItems: 6, items: { type: "string", pattern: "\\S" }, description: "3–6 options, each judgeable on its own. They are shuffled and shown one at a time." },
		correctIndex: { type: "integer", minimum: 0, description: "Index of the one correct option in `options`." },
		explanation: { type: "string", pattern: "\\S", description: "Why the correct option is right and what each distractor reveals. Shown after the answer." },
		kc: {
			type: "object",
			description: "The skill this question measures (same as quiz.kc).",
			properties: { id: { type: "string", pattern: "\\S" }, label: { type: "string", pattern: "\\S" }, kind: { type: "string", enum: KC_KINDS } },
			required: ["id", "label", "kind"],
			additionalProperties: false,
		},
	},
	required: ["options", "correctIndex", "explanation"],
	additionalProperties: false,
};
const answerSchema = {
	type: "object",
	properties: {
		seen: {
			type: "array", minItems: 1, maxItems: 6,
			items: { type: "object", properties: { option: { type: "integer", minimum: 0 }, accept: { type: "boolean" } }, required: ["option", "accept"], additionalProperties: false },
		},
	},
	required: ["seen"],
	additionalProperties: false,
};

const INSTRUCTIONS = "Sequential multiple choice (DOMC) is enabled. For every single-answer multiple-choice question, use the DOMC tool instead of options shown side by side: options are shuffled and shown one at a time, and the learner answers yes or no to each, so length and 'all of the above' cues disappear. Write each option so it can be judged alone. Keep the quiz tool for predictions and for questions with no single correct option.";

function activate(ctx) {
	const unregisterQuestion = ctx.registerQuestionType({
		id: QUESTION_TYPE_ID,
		label: "Sequential multiple choice",
		contractVersion: 1,
		showThinking: true,
		questionSchema,
		answerSchema,
		teach: { toolName: "domc_check", description: "Pose a single-answer multiple-choice check whose options are shown one at a time (yes/no each). Graded by the app." },
		probe: { toolName: "probe_domc", description: "Probe with a single-answer multiple-choice question whose options are shown one at a time (yes/no each). Graded by the app." },
		validateQuestion: ({ input }) => questionProblems(input.payload),
		validateAnswer: ({ input, answer }) => answerProblems(input.payload, answer),
		gradeAnswer: ({ input, answer }) => gradeDomc(input.payload, answer),
	});
	const unregisterInstructions = ctx.registerInstructions({ agents: ["teacher", "prober"], text: INSTRUCTIONS });
	return () => { try { unregisterInstructions(); } finally { unregisterQuestion(); } };
}

module.exports = { activate, gradeDomc, answerProblems, questionProblems, order, QUESTION_TYPE_ID };
