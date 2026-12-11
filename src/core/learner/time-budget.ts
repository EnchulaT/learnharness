/**
 * Optional study time limit (camino propio, Parte 1). Pure: active time is
 * derived from learner-originated message timestamps, never stored. Time is
 * a limit only — nothing here is meant to be shown as an achievement.
 */
import { CLOSE_GRACE_MINUTES, DAY_START_HOUR, EVENT_MINUTES, IDLE_GAP_MINUTES } from "./params.ts";

export interface TimeLimitSettings {
	enabled: boolean;
	blockMinutes: number;
	breakMinutes: number;
	dailyMinutes: number;
	warnMinutes: number;
}

export const DEFAULT_TIME_LIMIT: TimeLimitSettings = Object.freeze({
	enabled: false,
	blockMinutes: 60,
	breakMinutes: 60,
	dailyMinutes: 180,
	warnMinutes: 5,
});

export type TimeState = "open" | "warning" | "closing" | "resting" | "dayDone";

export interface TimeBudget {
	state: TimeState;
	blockUsedMin: number;
	dayUsedMin: number;
	resumesAt?: number;
	closingSince?: number;
	/** In `warning`: whole minutes left in the block (at least 1). */
	minutesLeft?: number;
}

const MIN = 60_000;

type ActivityChat = {
	messages: readonly { role: string; timestamp: number }[];
	sideChats?: readonly { messages: readonly { role: string; at: string }[] }[];
};

/** Sorted timestamps of learner-originated events (user input, answered tools, side-chat questions). */
export function activityEvents(chats: readonly ActivityChat[]): number[] {
	const out: number[] = [];
	for (const chat of chats) {
		for (const m of chat.messages) {
			if ((m.role === "user" || m.role === "toolResult") && Number.isFinite(m.timestamp)) out.push(m.timestamp);
		}
		for (const side of chat.sideChats ?? []) {
			for (const m of side.messages) {
				if (m.role !== "user") continue;
				const t = Date.parse(m.at);
				if (Number.isFinite(t)) out.push(t);
			}
		}
	}
	return out.sort((a, b) => a - b);
}

/** Start of the study day containing `now` (local `DAY_START_HOUR`). */
export function dayStart(now: number): number {
	const d = new Date(now);
	const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), DAY_START_HOUR, 0, 0, 0);
	if (start.getTime() > now) start.setDate(start.getDate() - 1);
	return start.getTime();
}

function nextDayStart(now: number): number {
	const d = new Date(dayStart(now));
	d.setDate(d.getDate() + 1);
	return d.getTime();
}

type Interval = [number, number];

/** Union of active intervals: steady activity spans its gaps, isolated events count a fixed minute. */
function activeIntervals(events: readonly number[]): Interval[] {
	const sorted = [...events].sort((a, b) => a - b);
	const raw: Interval[] = [];
	sorted.forEach((t, i) => {
		raw.push([t, t + EVENT_MINUTES * MIN]);
		const next = sorted[i + 1];
		if (next !== undefined && next - t < IDLE_GAP_MINUTES * MIN) raw.push([t, next]);
	});
	raw.sort((a, b) => a[0] - b[0]);
	const merged: Interval[] = [];
	for (const iv of raw) {
		const last = merged[merged.length - 1];
		if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
		else merged.push([iv[0], iv[1]]);
	}
	return merged;
}

/** The moment cumulative time over `intervals` (clipped from `from`) reaches `limitMs`, if it does. */
function crossing(intervals: readonly Interval[], limitMs: number, from = -Infinity): number | undefined {
	let used = 0;
	for (const [a0, b] of intervals) {
		const a = Math.max(a0, from);
		if (b <= a) continue;
		if (used + (b - a) >= limitMs) return a + (limitMs - used);
		used += b - a;
	}
	return undefined;
}

const total = (intervals: readonly Interval[], from = -Infinity) =>
	intervals.reduce((s, [a, b]) => s + Math.max(0, b - Math.max(a, from)), 0);

export function timeBudget(
	events: readonly number[],
	now: number,
	s: TimeLimitSettings,
	opts: { pendingItem?: boolean } = {},
): TimeBudget {
	const intervals = activeIntervals(events.filter((t) => t <= now));
	const day0 = dayStart(now);
	const dayUsedMs = total(intervals, day0);

	// The current block: the trailing run of intervals whose gaps are shorter than the break.
	let block: Interval[] = [];
	for (const iv of intervals) {
		const last = block[block.length - 1];
		if (last && iv[0] - last[1] >= s.breakMinutes * MIN) block = [];
		block.push(iv);
	}
	const blockEnd = block.at(-1)?.[1];
	if (blockEnd !== undefined && now - blockEnd >= s.breakMinutes * MIN) block = [];
	const blockUsedMs = total(block);

	const base = { blockUsedMin: blockUsedMs / MIN, dayUsedMin: dayUsedMs / MIN };
	if (!s.enabled) return { state: "open", ...base };

	const dayOver = dayUsedMs >= s.dailyMinutes * MIN;
	const blockOver = blockUsedMs >= s.blockMinutes * MIN;
	if (dayOver || blockOver) {
		const since = dayOver
			? crossing(intervals, s.dailyMinutes * MIN, day0)
			: crossing(block, s.blockMinutes * MIN);
		const closingSince = since ?? now;
		if (opts.pendingItem && now - closingSince < CLOSE_GRACE_MINUTES * MIN) {
			return { state: "closing", ...base, closingSince };
		}
		if (dayOver) return { state: "dayDone", ...base, resumesAt: nextDayStart(now) };
		return { state: "resting", ...base, resumesAt: (blockEnd ?? now) + s.breakMinutes * MIN };
	}
	if (blockUsedMs >= (s.blockMinutes - s.warnMinutes) * MIN) {
		return { state: "warning", ...base, minutesLeft: Math.max(1, Math.round(s.blockMinutes - blockUsedMs / MIN)) };
	}
	return { state: "open", ...base };
}
