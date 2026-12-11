/**
 * LH2 learner engine — observations as a PURE projection of a saved chat.
 *
 * The chat record already holds every graded attempt (quiz verdicts,
 * confidence, "I don't know", free-recall answers and the agent's
 * record_grade proposals, practice conclusions). Projecting from it keeps
 * one source of truth: deleting a session deletes its evidence, and there
 * is no second store to drift out of sync.
 */
import type { LhMessage } from "../native-messages.ts";
import { ASSISTED_RUNG_MIN, UNNAMED_WORD_MIN } from "./params.ts";
import { KC_KINDS, UNTAGGED_PREFIX, type KcKind, type KcTag, type Observation, type ObservationSource, type PracticeMode } from "./types.ts";

interface ToolCallBlock {
	type: "toolCall";
	id: string;
	name: string;
	arguments: Record<string, unknown>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Agent-proposed kc → a stable tag, or undefined when unusable. */
export function normalizeKcTag(raw: unknown): KcTag | undefined {
	if (!isRecord(raw) || typeof raw.id !== "string") return undefined;
	const id = raw.id.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
	if (!id) return undefined;
	const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : id;
	const kind = (KC_KINDS as readonly string[]).includes(raw.kind as string) ? (raw.kind as KcKind) : "explain";
	return { id, label, kind };
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Quote matching: lowercase, accents stripped, whitespace collapsed, trimmed.
 *  "Reflexión  sobre" and "reflexion sobre" compare equal. */
export function normalizeForQuote(s: string): string {
	return fold(s).replace(/\s+/g, " ").trim();
}

/** Common Spanish/English words that never identify an idea. */
const STOP_WORDS = new Set([
	"para", "como", "sobre", "entre", "desde", "hasta", "pero", "porque", "cuando", "donde", "cada", "este", "esta", "estos", "estas", "esto", "otro", "otra", "todo", "toda", "tipo", "forma", "caso",
	"with", "from", "that", "this", "what", "when", "into", "your", "their", "which", "about", "each", "other", "type", "form", "case",
]);

/** True when any significant word of the KC label (≥ UNNAMED_WORD_MIN letters, no stop-words)
 *  occurs in the statement, accents and case ignored. Imperfect by design (H), but deterministic. */
export function namesTheIdea(label: string, statement: string): boolean {
	const text = fold(statement);
	return fold(label).split(/[^a-z0-9ñ]+/).some((w) => w.length >= UNNAMED_WORD_MIN && !STOP_WORDS.has(w) && text.includes(w));
}

const transferTag = (v: unknown): "near" | "far" | undefined => (v === "near" || v === "far" ? v : undefined);

/** The transfer tag a question earns: claimed by the agent AND its statement does not name the idea. */
function transferOf(question: Record<string, unknown>, claimed: unknown): { transfer?: "near" | "far" } {
	const tag = transferTag(claimed);
	if (!tag) return {};
	const kc = normalizeKcTag(question.kc);
	const statement = [question.question, question.details].filter((x) => typeof x === "string").join(" ");
	if (!kc || namesTheIdea(kc.label, statement)) return {};
	return { transfer: tag };
}
const rungNumber = (rung: unknown) => (typeof rung === "string" && /^R[0-5]$/.test(rung) ? Number(rung.slice(1)) : 0);

export function observationsFromChat(chat: {
	id: string;
	kind?: string;
	noNet?: boolean;
	messages: readonly LhMessage[];
}): Observation[] {
	const sessionKind = chat.kind === "practice" ? "practice" : "teaching";
	const calls = new Map<string, ToolCallBlock>();
	const answers = new Map<string, { details: Record<string, unknown>; ts: number }>();
	const graded = new Set<string>();
	const out: Observation[] = [];
	let activeProblem: ToolCallBlock | undefined;

	const base = (args: Record<string, unknown>, source: ObservationSource, ts: number) => {
		const tag = normalizeKcTag(args.kc);
		return {
			ts,
			sessionId: chat.id,
			sessionKind,
			kcId: tag?.id ?? UNTAGGED_PREFIX + chat.id,
			...(tag ? { kcLabel: tag.label, kcKind: tag.kind } : {}),
			source,
			...(chat.noNet ? { noNet: true } : {}),
		} as const;
	};

	for (const message of chat.messages) {
		if (message.role === "assistant") {
			for (const block of message.content) {
				if (block.type !== "toolCall") continue;
				const tc = block as unknown as ToolCallBlock;
				const args = isRecord(tc.arguments) ? tc.arguments : {};
				calls.set(tc.id, { ...tc, arguments: args });
				if (tc.name === "problem") activeProblem = { ...tc, arguments: args };
				else if (tc.name === "conclude" && activeProblem) {
					const outcome = args.outcome;
					if (outcome !== "dismissed") {
						const rung = rungNumber(args.rung);
						const correct = outcome === "solved" || outcome === "solvedWithHints";
						const mode = activeProblem.arguments.mode;
						out.push({
							...base(activeProblem.arguments, "problem", message.timestamp),
							correct,
							dontKnow: false,
							assisted: correct && rung >= ASSISTED_RUNG_MIN,
							...(mode === "recall" || mode === "discrimination" || mode === "composition" ? { mode: mode as PracticeMode } : {}),
							...(typeof args.missClass === "string" ? { errorType: args.missClass } : {}),
						});
					}
					activeProblem = undefined;
				} else if (tc.name === "record_grade") {
					const qid = args.questionId;
					const q = typeof qid === "string" ? calls.get(qid) : undefined;
					const answer = typeof qid === "string" ? answers.get(qid) : undefined;
					if (!q || !answer || graded.has(q.id) || (q.name !== "recall" && q.name !== "explain")) continue;
					graded.add(q.id);
					const said = squash([answer.details.text, answer.details.thinking, answer.details.note].filter((x) => typeof x === "string").join(" "));
					const quote = typeof args.quote === "string" ? squash(args.quote) : "";
					const grader = message as { provider?: unknown; model?: unknown };
					out.push({
						...base(q.arguments, q.name as ObservationSource, answer.ts),
						...(typeof grader.provider === "string" && typeof grader.model === "string" ? { grader: `${grader.provider}/${grader.model}` } : {}),
						correct: args.verdict === "correct",
						dontKnow: answer.details.dontKnow === true,
						assisted: args.assisted === true,
						...(typeof args.errorType === "string" ? { errorType: args.errorType } : {}),
						quoteVerified: quote.length > 0 && said.includes(quote),
						...transferOf(q.arguments, args.transfer ?? q.arguments.transfer),
					});
				}
			}
			continue;
		}
		if (message.role !== "toolResult" || !isRecord(message.details)) continue;
		const details = message.details;
		const q = calls.get(message.toolCallId);
		if (!q || details.dismissed === true) continue;
		if (q.name === "recall" || q.name === "explain") {
			answers.set(q.id, { details, ts: message.timestamp });
		} else if (details.kind === "plugin-question" && details.typeId === "domc" && q.arguments.type !== "predict") {
			// DOMC (plugin, Fase 3): deterministic app grading, recorded like a quiz.
			const grading = isRecord(details.grading) && isRecord(details.grading.result) ? details.grading.result : undefined;
			const payload = isRecord(q.arguments.payload) ? q.arguments.payload : {};
			if (grading && typeof grading.correct === "boolean") {
				out.push({ ...base(payload, "quiz", message.timestamp), correct: grading.correct, dontKnow: false, assisted: false });
			}
		} else if ((q.name === "quiz" || q.name === "probe") && q.arguments.type !== "predict" && typeof details.correct === "boolean") {
			out.push({
				...base(q.arguments, q.name, message.timestamp),
				correct: details.correct,
				dontKnow: details.dontKnow === true,
				assisted: false,
				...(typeof details.confidence === "number" ? { confidence: details.confidence } : {}),
				...transferOf(q.arguments, q.arguments.transfer),
			});
		}
	}
	return out;
}
