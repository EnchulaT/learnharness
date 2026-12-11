/**
 * Camino propio, Parte 1 — server enforcement of the optional study limit.
 * The budget is derived from saved chats (learner-originated events only);
 * the gate refuses new input during rest with 423 + resumesAt. Prompt
 * doctrine is not enforcement: this module is.
 */
import { stores, effectiveSettings } from "./stores.ts";
import type { ChatRecord, ChatSummary } from "../core/contracts/chat.ts";
import { activityEvents, timeBudget, type TimeBudget, type TimeLimitSettings } from "../core/learner/time-budget.ts";

export interface TimeLimitPorts {
	listChats(): ChatSummary[];
	getChat(id: string): ChatRecord | null;
	settings(): TimeLimitSettings;
	now(): number;
}

/** What the input is, for the gate: answers to a pending item survive the soft close. */
export type TimeGateKind = "new-input" | "pending-answer" | "new-session";

const HEADER = "## Time (computed by the app)\n\n";

/** The request-tail note for the agent (English), or undefined when nothing applies. */
export function timeNote(budget: TimeBudget, s: TimeLimitSettings): string | undefined {
	if (budget.state === "warning") {
		const left = budget.minutesLeft ?? Math.max(1, Math.round(s.blockMinutes - budget.blockUsedMin));
		return `${HEADER}About ${left} minute${left === 1 ? "" : "s"} left in this block. Finish the current item; do not open new material.`;
	}
	if (budget.state === "closing") {
		return `${HEADER}The block is over. Close now: ask the learner for a two-line summary in their own words. No new questions or problems.`;
	}
	return undefined;
}

const hhmm = (t: number) => {
	const d = new Date(t);
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export function createTimeLimit(ports: TimeLimitPorts) {
	const cache = new Map<string, { updatedAt: string; events: number[] }>();

	function currentTimeBudget(): TimeBudget {
		const s = ports.settings();
		const now = ports.now();
		if (!s.enabled) return timeBudget([], now, s);
		const summaries = ports.listChats();
		const events: number[] = [];
		const live = new Set<string>();
		for (const summary of summaries) {
			live.add(summary.id);
			let entry = cache.get(summary.id);
			if (!entry || entry.updatedAt !== summary.updatedAt) {
				const chat = ports.getChat(summary.id);
				if (!chat) continue;
				entry = { updatedAt: summary.updatedAt, events: activityEvents([{ messages: chat.messages as never, sideChats: chat.sideChats as never }]) };
				cache.set(summary.id, entry);
			}
			events.push(...entry.events);
		}
		for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
		const pendingItem = summaries.some((c) => c.pendingQuestion || c.pendingProblem);
		return timeBudget(events, now, s, { pendingItem });
	}

	/** null = allowed; otherwise the 423 refusal to return as-is. */
	function timeGate(kind: TimeGateKind): Response | null {
		const budget = currentTimeBudget();
		const { state } = budget;
		if (state === "open" || state === "warning") return null;
		if (state === "closing" && kind === "pending-answer") return null;
		if (state === "closing") {
			return Response.json({ error: "Cierre del bloque: termina la respuesta pendiente.", state }, { status: 423 });
		}
		const resumesAt = budget.resumesAt ?? ports.now();
		return Response.json({ error: `Descanso: vuelve a las ${hhmm(resumesAt)}`, resumesAt, state }, { status: 423 });
	}

	return {
		currentTimeBudget,
		timeGate,
		/** This turn's time note, from the current budget. */
		currentTimeNote: () => timeNote(currentTimeBudget(), ports.settings()),
	};
}

export type TimeLimitService = ReturnType<typeof createTimeLimit>;

// ─── the app's single instance (wired to the real stores) ────────────────────

const realPorts: TimeLimitPorts = {
	listChats: () => stores.chatStore.listChats(),
	getChat: (id) => stores.chatStore.getChat(id),
	settings: () => effectiveSettings().learner.timeLimit,
	now: () => Date.now(),
};

let instance: TimeLimitService = createTimeLimit(realPorts);

/** Test seam: swap the clock/settings/chats; null restores the real wiring. */
export function setTimeLimitPortsForTests(ports: TimeLimitPorts | null): void {
	instance = createTimeLimit(ports ?? realPorts);
}

export const currentTimeBudget = (): TimeBudget => instance.currentTimeBudget();
export const timeGate = (kind: TimeGateKind): Response | null => instance.timeGate(kind);
export const currentTimeNote = (): string | undefined => instance.currentTimeNote();
