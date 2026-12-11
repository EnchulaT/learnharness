"use client";

/**
 * Camino propio, Parte 1 — the optional study limit in the session view:
 * a quiet warning banner, a one-time system notification, and the rest
 * screen that replaces the composer. Never shows minute totals: time is a
 * limit, not an achievement.
 */
import { useEffect, useRef, useState } from "react";
import type { TimeBudget, TimeState } from "@/src/core";

/** Fired by the turn sender on a 423 so the view refreshes at once. */
export const TIME_LIMIT_EVENT = "lh-time-limit";

const POLL_MS = 30_000;

const hhmm = (t: number) => {
	const d = new Date(t);
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const warningText = (b: TimeBudget) => {
	const n = b.minutesLeft ?? 5;
	return `Quedan unos ${n} minuto${n === 1 ? "" : "s"} de este bloque. Termina lo que estás haciendo.`;
};

export function TimeWarning({ budget }: { budget: TimeBudget | null }) {
	if (budget?.state !== "warning") return null;
	return (
		<p role="status" data-testid="time-warning" className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
			{warningText(budget)}
		</p>
	);
}

export const isResting = (b: TimeBudget | null): boolean => b?.state === "resting" || b?.state === "dayDone";

export function RestScreen({ budget }: { budget: TimeBudget }) {
	const at = budget.resumesAt !== undefined ? hhmm(budget.resumesAt) : undefined;
	return (
		<div data-testid="rest-screen" className="pointer-events-auto mx-auto mb-4 max-w-md rounded-lg border border-border bg-card px-5 py-4 text-center font-prose">
			<p className="text-base text-foreground">
				{budget.state === "dayDone" ? "Por hoy es suficiente." : "Descanso."}
				{at && ` Puedes volver a las ${at}.`}
			</p>
			<p className="mt-1 text-sm text-muted-foreground">Levántate, camina, mira lejos. Lo que leas o escribas fuera de la app no cuenta.</p>
		</div>
	);
}

/** Minimal surface of the browser Notification API (injectable for tests). */
export interface WarningNotifier {
	permission: string;
	create(body: string): void;
}

/** Notify on the first transition into `warning` only; returns whether it notified. */
export function maybeNotifyWarning(prev: TimeState | undefined, next: TimeBudget, api: WarningNotifier | undefined): boolean {
	if (next.state !== "warning" || prev === "warning" || prev === undefined) return false;
	if (!api || api.permission !== "granted") return false;
	api.create(warningText(next));
	return true;
}

function browserNotifier(): WarningNotifier | undefined {
	if (typeof Notification === "undefined") return undefined;
	return { permission: Notification.permission, create: (body) => { new Notification("LearnHarness", { body }); } };
}

/** Ask for notification permission (only when the learner turns the limit on). */
export function requestWarningPermission(): void {
	if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
}

/** Poll GET /api/learner/time while a session view is open. */
export function useTimeBudget(): TimeBudget | null {
	const [budget, setBudget] = useState<TimeBudget | null>(null);
	const prev = useRef<TimeState | undefined>(undefined);
	useEffect(() => {
		let alive = true;
		const load = () => {
			fetch("/api/learner/time", { cache: "no-store" })
				.then((r) => (r.ok ? (r.json() as Promise<TimeBudget>) : null))
				.then((b) => {
					if (!alive || !b) return;
					// The first read only sets the baseline: opening the app mid-warning does not notify.
					maybeNotifyWarning(prev.current ?? (b.state === "warning" ? "warning" : "open"), b, browserNotifier());
					prev.current = b.state;
					setBudget(b);
				})
				.catch(() => {});
		};
		load();
		const id = setInterval(load, POLL_MS);
		window.addEventListener(TIME_LIMIT_EVENT, load);
		return () => { alive = false; clearInterval(id); window.removeEventListener(TIME_LIMIT_EVENT, load); };
	}, []);
	return budget;
}
