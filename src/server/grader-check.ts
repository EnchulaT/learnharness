/**
 * LH2 (Fase 3) — the grader capability check, run on demand against the
 * strong model: grade 12 known answers (Cohen kappa vs. the key) and author
 * 3 items that must pass the cue validator. The result is stored per
 * "provider/model"; a low-trust model's record_grade stops raising levels.
 */
import { normalizeContext } from "@earendil-works/pi-ai";
import type { PiEngine } from "../agent/models.ts";
import { piEngineForSpec } from "../agent/models.ts";
import { evaluateGrader, GRADER_FIXTURE, graderPrompt, ITEM_PROMPT, parseGeneratedItems, parseVerdicts } from "../core/learner/capability.ts";
import { quizAuthoringProblems } from "../core/question-core.ts";
import { resolveConversationSpec } from "../core/settings-resolution.ts";
import { graderTrustStore, type GraderTrust, type GraderTrustEntry } from "../store/learner.ts";
import { effectiveSettings } from "./stores.ts";

type Item = Parameters<typeof quizAuthoringProblems>[0];
function isItem(v: unknown): v is Item {
	const it = v as Partial<Item> | null;
	return !!it && typeof it.question === "string" && Array.isArray(it.options) && it.options.every((o) => typeof o?.label === "string")
		&& (typeof it.correctAnswer === "string" || Array.isArray(it.correctAnswer));
}

async function ask(engine: PiEngine, prompt: string): Promise<string> {
	const message = await engine.streamFn(engine.model, normalizeContext({ messages: [{ role: "user", content: prompt, timestamp: Date.now() }] }), {}).result();
	if (message.stopReason === "error" || message.stopReason === "aborted") throw new Error(message.errorMessage ?? "The model call failed.");
	return message.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
}

export async function runGraderCheck(deps: {
	engine: PiEngine;
	read(): GraderTrust;
	write(trust: GraderTrust): void;
	now?: () => Date;
}): Promise<{ grader: string } & GraderTrustEntry> {
	const grader = `${deps.engine.model.provider}/${deps.engine.model.id}`;
	const evaluation = evaluateGrader(parseVerdicts(await ask(deps.engine, graderPrompt()), GRADER_FIXTURE.length));
	const items = parseGeneratedItems(await ask(deps.engine, ITEM_PROMPT));
	const validItems = items.slice(0, 3).filter((it) => isItem(it) && quizAuthoringProblems(it).length === 0).length;
	const entry: GraderTrustEntry = { ...evaluation, validItems, testedAt: (deps.now?.() ?? new Date()).toISOString() };
	deps.write({ ...deps.read(), [grader]: entry });
	return { grader, ...entry };
}

/** The app wiring: the strong slot's model. Undefined when no model is configured. */
export function graderCheckEngine(): PiEngine | undefined {
	const spec = resolveConversationSpec(undefined, effectiveSettings().models.strong);
	return spec ? piEngineForSpec(spec, false) : undefined;
}

export const graderCheckDeps = { read: () => graderTrustStore.read(), write: (t: GraderTrust) => graderTrustStore.write(t) };
