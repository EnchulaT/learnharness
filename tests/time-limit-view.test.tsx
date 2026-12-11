/** Camino propio, Parte 1 — the warning banner, the rest screen and the one-time system notification. */
import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RestScreen, TimeWarning, maybeNotifyWarning } from "../components/time-limit.tsx";
import type { TimeBudget } from "../src/core/learner/time-budget.ts";

const warning: TimeBudget = { state: "warning", blockUsedMin: 55, dayUsedMin: 120, minutesLeft: 5 };

it("the warning banner says how long is left, in Spanish", () => {
	const html = renderToStaticMarkup(<TimeWarning budget={warning} />);
	assert.match(html, /Quedan unos 5 minutos de este bloque/);
});

it("no banner outside the warning", () => {
	assert.equal(renderToStaticMarkup(<TimeWarning budget={{ state: "open", blockUsedMin: 1, dayUsedMin: 1 }} />), "");
});

it("the rest screen says when to come back and shows no minute totals", () => {
	const resumesAt = new Date(2026, 11, 10, 15, 40).getTime();
	const html = renderToStaticMarkup(<RestScreen budget={{ state: "resting", blockUsedMin: 61, dayUsedMin: 121, resumesAt }} />);
	assert.match(html, /Descanso\. Puedes volver a las 15:40\./);
	assert.doesNotMatch(html, /121|61|minutos (estudiados|usados)/);
});

it("the first transition into warning notifies once when permitted, never when denied", () => {
	const calls: string[] = [];
	const granted = { permission: "granted", create: (body: string) => { calls.push(body); } };
	assert.equal(maybeNotifyWarning("open", warning, granted), true);
	assert.equal(maybeNotifyWarning("warning", warning, granted), false);
	assert.equal(calls.length, 1);
	assert.match(calls[0]!, /Quedan unos 5 minutos/);
	const denied = { permission: "denied", create: () => { throw new Error("must not notify"); } };
	assert.equal(maybeNotifyWarning("open", warning, denied), false);
	assert.equal(maybeNotifyWarning(undefined, warning, undefined), false);
});
