/**
 * LH2 learner engine — server composition: scan saved chats, project
 * observations (cached per chat by updatedAt), derive the state, and hand
 * each session a FROZEN learner-record block.
 */
import { stores } from "./stores.ts";
import { currentTimeNote } from "./time-limit.ts";
import { graderTrustStore, learnerOverridesStore } from "../store/learner.ts";
import type { ChatRecord, ChatSummary } from "../core/contracts/chat.ts";
import { observationsFromChat } from "../core/learner/observations.ts";
import { deriveLearnerState, type LearnerState } from "../core/learner/state.ts";
import { renderLearnerContext } from "../core/learner/context.ts";
import { recommend, renderRecommendation } from "../core/learner/policy.ts";
import { mergeLearnerOverrides } from "../core/learner/overrides.ts";
import type { LearnerOverrides, Observation } from "../core/learner/types.ts";

export interface LearnerPorts {
	listChats(): ChatSummary[];
	getChat(id: string): ChatRecord | null;
	readOverrides(): LearnerOverrides;
	writeOverrides(overrides: LearnerOverrides): void;
	/** "provider/model" ids that failed the grader capability check. */
	lowTrustGraders?(): ReadonlySet<string>;
	/** Camino propio: this turn's time-limit note (warning/closing), if any. */
	timeNote?(): string | undefined;
	now(): number;
}

export function createLearnerService(ports: LearnerPorts) {
	const projected = new Map<string, { updatedAt: string; obs: Observation[] }>();
	const frozen = new Map<string, string>();

	function observations(): Observation[] {
		const live = new Set<string>();
		const all: Observation[] = [];
		for (const summary of ports.listChats()) {
			live.add(summary.id);
			let entry = projected.get(summary.id);
			if (!entry || entry.updatedAt !== summary.updatedAt) {
				const chat = ports.getChat(summary.id);
				if (!chat) continue;
				entry = { updatedAt: summary.updatedAt, obs: observationsFromChat({ id: chat.id, kind: chat.kind, noNet: chat.noNet, messages: chat.messages }) };
				projected.set(summary.id, entry);
			}
			all.push(...entry.obs);
		}
		for (const id of projected.keys()) if (!live.has(id)) projected.delete(id);
		return all;
	}

	function state(): LearnerState {
		return deriveLearnerState(observations(), ports.now(), ports.readOverrides(), { lowTrustGraders: ports.lowTrustGraders?.() });
	}

	return {
		observations,
		state,
		/** The session's learner-record block, frozen the first time it is asked for in this process. */
		contextFor(chatId: string): string {
			let text = frozen.get(chatId);
			if (text === undefined) {
				const chat = ports.getChat(chatId);
				text = renderLearnerContext(state(), ports.now(), { noNet: chat?.noNet === true });
				frozen.set(chatId, text);
			}
			return text;
		},
		/** This turn's policy recommendation (Fase 3), or undefined when no rule applies.
		 *  NOT frozen: it rides the request tail, never the cached system prompt. */
		turnNoteFor(chatId: string): string | undefined {
			const all = observations();
			const session = all.filter((o) => o.sessionId === chatId).sort((a, b) => a.ts - b.ts);
			const r = recommend(deriveLearnerState(all, ports.now(), ports.readOverrides(), { lowTrustGraders: ports.lowTrustGraders?.() }), session, ports.now());
			const notes = [r ? renderRecommendation(r) : undefined, ports.timeNote?.()].filter((n): n is string => !!n);
			return notes.length ? notes.join("\n\n") : undefined;
		},
		updateOverrides(patch: LearnerOverrides): LearnerOverrides {
			const next = mergeLearnerOverrides(ports.readOverrides(), patch);
			ports.writeOverrides(next);
			return next;
		},
	};
}

export type LearnerService = ReturnType<typeof createLearnerService>;

// ─── the app's single instance (wired to the real stores) ────────────────────

export const learner: LearnerService = createLearnerService({
	listChats: () => stores.chatStore.listChats(),
	getChat: (id) => stores.chatStore.getChat(id),
	readOverrides: () => learnerOverridesStore.read(),
	writeOverrides: (o) => learnerOverridesStore.write(o),
	lowTrustGraders: () => new Set(Object.entries(graderTrustStore.read()).filter(([, e]) => e.lowTrust).map(([id]) => id)),
	timeNote: () => currentTimeNote(),
	now: () => Date.now(),
});
