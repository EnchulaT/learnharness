"use client";

/**
 * LH2 — the "Progreso" panel: what the learner record says, honestly.
 * Retained (N2+) and usable (N3+) over seen, calibration as "you say /
 * you get", first-attempt-unaided trend, due reviews. No streaks, no
 * points, no minutes (anti-goals of the research synthesis).
 */
import { useCallback, useEffect, useState } from "react";
import { HostDialog } from "@/components/host-dialog";
import { KC_KINDS, type KcKind, type KcState, type LearnerState, type LearnerTask, type OpenQuestion } from "@/src/core";

export const LEVEL_LABELS = ["Visto", "Entendido hoy", "Retenido", "Transferido cerca", "Transferido lejos"] as const;
const KIND_LABELS: Record<KcKind, string> = {
	recall: "Recordar",
	recognize_when: "Saber cuándo aplica",
	execute: "Ejecutar",
	explain: "Explicar por qué",
	compose: "Combinar",
};

export function reviewSeedText(due: readonly KcState[]): string {
	return `Sesión de repaso. Habilidades pendientes: ${due.map((k) => `${k.label} (${k.kcId})`).join("; ")}. ` +
		"Hazme recuperar cada una sin pistas primero, mezcladas, con problemas que no nombren la idea.";
}

export function noNetSeedText(kcs: readonly KcState[]): string {
	const pick = kcs.filter((k) => k.level >= 1).slice(0, 6);
	return `Sesión sin red. Problemas mezclados, sin pistas, sobre: ${pick.map((k) => `${k.label} (${k.kcId})`).join("; ")}. ` +
		"Veredicto y solución solo al terminar cada problema.";
}

/** Camino propio, Parte 3 — "Preguntas abiertas": the learner's notebook.
 *  Due questions first, each with "¿Ya puedes responder esto?". The learner
 *  decides when a question is answered; nothing here answers it for them. */
export function QuestionsSection({ questions, now, onAdd, onEdit, onStatus }: {
	questions: readonly OpenQuestion[];
	now: number;
	onAdd?: (text: string) => void;
	onEdit?: (id: string, text: string) => void;
	onStatus?: (id: string, status: OpenQuestion["status"]) => void;
}) {
	const [draft, setDraft] = useState("");
	const open = questions.filter((q) => q.status === "open");
	const isDue = (q: OpenQuestion) => q.revisitAt !== undefined && q.revisitAt <= now;
	const due = open.filter(isDue).sort((a, b) => a.revisitAt! - b.revisitAt!);
	const rest = open.filter((q) => !isDue(q)).sort((a, b) => b.createdAt - a.createdAt);
	const answered = questions.filter((q) => q.status === "answered");
	const add = () => { const t = draft.trim(); if (t) { onAdd?.(t); setDraft(""); } };
	return (
		<section data-testid="progress-questions">
			<h3 className="font-medium">Preguntas abiertas</h3>
			<p className="text-xs text-muted-foreground">Tus dudas, guardadas para volver a ellas. Las respondes tú, con tus palabras.</p>
			<ul className="mt-2 flex flex-col gap-2">
				{[...due, ...rest].map((q) => (
					<li key={q.id} data-testid={`question-${q.id}`} className="rounded-md border px-3 py-2">
						{isDue(q) && <p className="text-xs font-medium">¿Ya puedes responder esto?</p>}
						<input aria-label="Editar pregunta" defaultValue={q.text} className="w-full bg-transparent"
							onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== q.text) onEdit?.(q.id, v); }} />
						<div className="mt-1 flex gap-3 text-xs">
							<button type="button" onClick={() => onStatus?.(q.id, "answered")} className="text-muted-foreground hover:text-foreground">Ya la respondí</button>
							<button type="button" onClick={() => onStatus?.(q.id, "dropped")} className="text-muted-foreground hover:text-foreground">Descartar</button>
						</div>
					</li>
				))}
			</ul>
			<div className="mt-2 flex gap-2">
				<input aria-label="Nueva pregunta" value={draft} placeholder="Escribe una pregunta tuya…" onChange={(e) => setDraft(e.currentTarget.value)}
					onKeyDown={(e) => { if (e.key === "Enter") add(); }} className="flex-1 rounded-md border bg-transparent px-2 py-1" />
				<button type="button" data-testid="question-add" onClick={add} disabled={!draft.trim()} className="rounded-md border px-3 py-1 transition-colors hover:bg-accent disabled:opacity-40">Anotar pregunta</button>
			</div>
			{answered.length > 0 && (
				<details className="mt-2 text-xs">
					<summary className="cursor-pointer text-muted-foreground">Respondidas ({answered.length})</summary>
					<ul className="mt-1 flex flex-col gap-1">
						{answered.map((q) => (
							<li key={q.id}>{q.text}{q.answerNote && <span className="text-muted-foreground"> — “{q.answerNote}”</span>}
								<button type="button" onClick={() => onStatus?.(q.id, "open")} className="ml-2 text-muted-foreground hover:text-foreground">Reabrir</button></li>
						))}
					</ul>
				</details>
			)}
		</section>
	);
}

/** The opening message of a task delivery session. */
export function taskSeedText(task: Pick<LearnerTask, "brief">): string {
	return `Entrega de la tarea: ${task.brief.topic}`;
}

const TASK_KIND_LABELS: Record<LearnerTask["kind"], string> = {
	summary: "Resumen",
	reading_card: "Ficha de lectura",
	review: "Reseña",
	transfer: "Llevar la idea a otro contexto",
};
const DAY = 86_400_000;
const dateInput = (t: number) => {
	const d = new Date(t);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fromDateInput = (v: string) => { const [y, m, d] = v.split("-").map(Number); return new Date(y!, m! - 1, d!, 23, 59).getTime(); };
const shortDate = (t: number) => new Date(t).toLocaleDateString("es", { day: "numeric", month: "long" });

/** Camino propio, Parte 4 — "Tareas": the learner accepts or declines, delivers,
 *  and reads the review's questions. No grades; the source is theirs to find. */
export function TasksSection({ tasks, now, onAccept, onDecline, onDeliver, onClose }: {
	tasks: readonly LearnerTask[];
	now: number;
	onAccept?: (id: string, dueAt: number) => void;
	onDecline?: (id: string) => void;
	onDeliver?: (task: LearnerTask) => void;
	onClose?: (id: string) => void;
}) {
	const shown = tasks.filter((t) => t.status === "proposed" || t.status === "assigned" || t.status === "revising");
	const done = tasks.filter((t) => t.status === "done");
	return (
		<section data-testid="progress-tasks">
			<h3 className="font-medium">Tareas</h3>
			<p className="text-xs text-muted-foreground">Lecturas que buscas, lees y escribes tú. Las entregas en una sesión de práctica, en foto o pegando el texto.</p>
			{shown.length === 0 && <p className="mt-2 text-xs text-muted-foreground">No hay tareas abiertas.</p>}
			<ul className="mt-2 flex flex-col gap-2">
				{shown.map((t) => <TaskItem key={t.id} task={t} now={now} onAccept={onAccept} onDecline={onDecline} onDeliver={onDeliver} onClose={onClose} />)}
			</ul>
			{done.length > 0 && (
				<details className="mt-2 text-xs">
					<summary className="cursor-pointer text-muted-foreground">Terminadas ({done.length})</summary>
					<ul className="mt-1 flex flex-col gap-1">{done.map((t) => <li key={t.id}>{TASK_KIND_LABELS[t.kind]}: {t.brief.topic}</li>)}</ul>
				</details>
			)}
		</section>
	);
}

function TaskItem({ task: t, now, onAccept, onDecline, onDeliver, onClose }: {
	task: LearnerTask; now: number;
	onAccept?: (id: string, dueAt: number) => void; onDecline?: (id: string) => void;
	onDeliver?: (task: LearnerTask) => void; onClose?: (id: string) => void;
}) {
	const [due, setDue] = useState(() => dateInput(now + (t.proposedDueInDays ?? 3) * DAY));
	const last = t.reviews.at(-1);
	const waiting = t.status === "revising" && t.revisionAfter !== undefined && t.revisionAfter > now;
	const b = t.brief;
	return (
		<li data-testid={`task-${t.id}`} className="rounded-md border px-3 py-2 text-sm">
			<p className="font-medium">{TASK_KIND_LABELS[t.kind]}: {b.topic}</p>
			<p>Pregunta guía: {b.guidingQuestion}</p>
			<p className="text-xs text-muted-foreground">Busca: {b.sourceType}{b.searchHints.length > 0 && ` · Pistas: ${b.searchHints.join("; ")}`}{b.withCraap && " · Evalúa la fuente con CRAAP"}</p>
			{t.status !== "proposed" && t.dueAt !== undefined && <p className="text-xs text-muted-foreground">Para el {shortDate(t.dueAt)}</p>}
			{t.status === "revising" && last && (
				<div className="mt-1 text-xs">
					<p className="font-medium">Preguntas para tu reescritura</p>
					<ul className="list-disc pl-4">{last.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
				</div>
			)}
			<div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
				{t.status === "proposed" ? (
					<>
						<label className="flex items-center gap-1">Para el
							<input type="date" aria-label="Fecha de entrega" value={due} min={dateInput(now)} onChange={(e) => setDue(e.currentTarget.value)} className="rounded-md border bg-transparent px-1" />
						</label>
						<button type="button" onClick={() => onAccept?.(t.id, fromDateInput(due))} className="rounded-md border px-3 py-1 transition-colors hover:bg-accent">Aceptar</button>
						<button type="button" onClick={() => onDecline?.(t.id)} className="text-muted-foreground hover:text-foreground">Rechazar</button>
					</>
				) : (
					<>
						<button type="button" disabled={waiting} onClick={() => onDeliver?.(t)} className="rounded-md border px-3 py-1 transition-colors hover:bg-accent disabled:opacity-40">Entregar</button>
						{waiting && <span className="text-muted-foreground">La reescritura se entrega a partir de mañana.</span>}
						<button type="button" onClick={() => onClose?.(t.id)} className="text-muted-foreground hover:text-foreground">Cerrar</button>
					</>
				)}
			</div>
		</li>
	);
}

/** GET /api/learner → graders (src/store/learner.ts GraderTrust; the browser cannot import the store). */
export type GraderTrustView = Record<string, { kappa: number; agreement: number; lowTrust: boolean; validItems: number; testedAt: string }>;

export function ProgressBody({ state, graders = {}, graderStatus, onGraderCheck, onRename, onKind, onReset, onReview, onExport, onNoNet, notebook, tasks }: {
	/** Camino propio: the Tareas section (absent = not shown). */
	tasks?: React.ComponentProps<typeof TasksSection>;
	state: LearnerState;
	/** Camino propio: the open-question notebook section (absent = not shown). */
	notebook?: React.ComponentProps<typeof QuestionsSection>;
	graders?: GraderTrustView;
	graderStatus?: string;
	onGraderCheck?: () => void;
	onRename?: (kcId: string, label: string) => void;
	onKind?: (kcId: string, kind: KcKind) => void;
	onReset?: () => void;
	onReview?: () => void;
	onExport?: () => void;
	onNoNet?: () => void;
}) {
	const [confirmReset, setConfirmReset] = useState(false);
	const seen = state.kcs.length;
	const byLevel = [0, 1, 2, 3, 4].map((l) => state.kcs.filter((k) => k.level === l).length);
	const retained = state.kcs.filter((k) => k.level >= 2).length;
	const usable = state.kcs.filter((k) => k.level >= 3).length;
	const cal = state.calibration;
	const weeks = state.firstAttemptUnassistedByWeek.slice(-8);

	return (
		<div data-testid="progress-panel" className="flex max-h-[80vh] w-[min(720px,92vw)] flex-col gap-5 overflow-y-auto rounded-xl border bg-card p-6 text-sm shadow-xl">
			<h2 className="text-base font-semibold">Progreso</h2>
			{seen === 0 ? (
				<p data-testid="progress-empty" className="text-muted-foreground">
					Todavía no hay registro. Cada pregunta calificada en tus sesiones alimenta este panel; lo aprendido se confirma cuando lo recuerdas sin ayuda en sesiones posteriores.
				</p>
			) : (
				<>
					<section>
						<p className="text-lg font-semibold" data-testid="progress-retained">Retenidos {retained} de {seen} vistos · utilizables {usable}</p>
						<p className="text-xs text-muted-foreground">Retenido = recordado sin ayuda en 3 sesiones separadas. Acertar hoy es entender hoy, todavía no aprender.</p>
						<div className="mt-3 grid grid-cols-5 gap-2 text-center">
							{LEVEL_LABELS.map((label, l) => (
								<div key={label} className="rounded-md border p-2">
									<div className="text-lg font-semibold">{byLevel[l]}</div>
									<div className="text-[11px] text-muted-foreground">{label}</div>
								</div>
							))}
						</div>
					</section>
					<section className="flex flex-wrap items-center gap-3">
						<button type="button" data-testid="progress-review" disabled={state.due.length === 0} onClick={onReview}
							className="rounded-md border px-3 py-1.5 text-xs transition-colors hover:bg-accent disabled:opacity-40">
							Repasar ({state.due.length})
						</button>
						<button type="button" data-testid="progress-no-net" disabled={!state.kcs.some((k) => k.level >= 1)} onClick={onNoNet}
							title="Práctica sin pistas ni chat lateral: mide lo que haces solo"
							className="rounded-md border px-3 py-1.5 text-xs transition-colors hover:bg-accent disabled:opacity-40">
							Sesión sin red
						</button>
						{state.due.length > 0 && (
							<span className="text-xs text-muted-foreground">Pendientes: {state.due.slice(0, 5).map((k) => k.label).join(", ")}{state.due.length > 5 ? "…" : ""}</span>
						)}
					</section>
					<section data-testid="progress-calibration">
						<h3 className="font-medium">Calibración</h3>
						{cal ? (
							<p>Dices {Math.round(cal.confidence * 100)} %, aciertas {Math.round(cal.accuracy * 100)} % <span className="text-xs text-muted-foreground">({cal.n} respuestas con confianza)</span></p>
						) : (
							<p className="text-xs text-muted-foreground">Aparece después de 20 respuestas con confianza.</p>
						)}
					</section>
					{weeks.length > 0 && (
						<section>
							<h3 className="font-medium">Primer intento sin ayuda, por semana</h3>
							<div className="mt-2 flex items-end gap-1" data-testid="progress-weeks">
								{weeks.map((w) => (
									<div key={w.weekStart} title={`${new Date(w.weekStart).toLocaleDateString()}: ${Math.round(w.rate * 100)} % (${w.n})`} className="flex w-8 flex-col items-center gap-1">
										<div className="w-5 rounded-sm bg-primary/70" style={{ height: `${Math.max(4, Math.round(w.rate * 48))}px` }} />
										<span className="text-[10px] text-muted-foreground">{Math.round(w.rate * 100)}</span>
									</div>
								))}
							</div>
						</section>
					)}
					<section>
						<h3 className="font-medium">Habilidades</h3>
						<table className="mt-2 w-full text-xs">
							<thead className="text-left text-muted-foreground"><tr><th className="py-1">Habilidad</th><th>Tipo</th><th>Nivel</th><th>Marcas</th><th>Apoyo</th></tr></thead>
							<tbody>
								{state.kcs.map((k) => (
									<tr key={k.kcId} className="border-t">
										<td className="py-1 pr-2">
											<input aria-label={`Nombre de ${k.kcId}`} defaultValue={k.label} className="w-full bg-transparent"
												onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== k.label) onRename?.(k.kcId, v); }} />
										</td>
										<td>
											<select aria-label={`Tipo de ${k.kcId}`} value={k.kind} className="bg-transparent" onChange={(e) => onKind?.(k.kcId, e.currentTarget.value as KcKind)}>
												{KC_KINDS.map((kind) => <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>)}
											</select>
										</td>
										<td>{LEVEL_LABELS[k.level]}</td>
										<td data-testid={`progress-marks-${k.kcId}`} className="pr-2">
											{k.level >= 2 && <span className="mr-1 rounded-sm border px-1">Retenido</span>}
											{k.level >= 3 && <span className="rounded-sm border px-1">Lo usas en otros contextos</span>}
										</td>
										<td>S{k.support}</td>
									</tr>
								))}
							</tbody>
						</table>
					</section>
				</>
			)}
			{tasks && <TasksSection {...tasks} />}
			{notebook && <QuestionsSection {...notebook} />}
			<section data-testid="progress-grader" className="text-xs">
				<h3 className="text-sm font-medium">Calificador</h3>
				<p className="text-muted-foreground">Las respuestas abiertas las califica el modelo. Esta prueba compara sus notas con 12 respuestas ya calificadas; por debajo de κ 0,6 sus notas abiertas dejan de subir niveles.</p>
				{Object.entries(graders).map(([id, g]) => (
					<p key={id}>{id}: κ {g.kappa.toFixed(2).replace(".", ",")} · {g.lowTrust ? "poco fiable: sus notas abiertas no suben nivel" : "fiable"} · {g.validItems}/3 ítems sin pistas</p>
				))}
				<div className="mt-1 flex items-center gap-2">
					<button type="button" data-testid="progress-grader-check" disabled={graderStatus === "running"} onClick={onGraderCheck}
						className="rounded-md border px-3 py-1 transition-colors hover:bg-accent disabled:opacity-40">
						{graderStatus === "running" ? "Probando…" : "Probar calificador"}
					</button>
					{graderStatus && graderStatus !== "running" && <span className="text-muted-foreground">{graderStatus}</span>}
				</div>
			</section>
			<section className="flex gap-3 border-t pt-3 text-xs">
				<button type="button" data-testid="progress-export" onClick={onExport} className="text-muted-foreground hover:text-foreground">Exportar registro</button>
				{confirmReset ? (
					<>
						<span>¿Reiniciar? Las sesiones se conservan; el registro empieza de cero.</span>
						<button type="button" data-testid="progress-reset-confirm" onClick={() => { setConfirmReset(false); onReset?.(); }} className="text-destructive">Sí, reiniciar</button>
						<button type="button" onClick={() => setConfirmReset(false)} className="text-muted-foreground">Cancelar</button>
					</>
				) : (
					<button type="button" data-testid="progress-reset" onClick={() => setConfirmReset(true)} className="text-muted-foreground hover:text-foreground">Reiniciar registro</button>
				)}
			</section>
		</div>
	);
}

export function ProgressDialog({ open, onClose, onReviewStart, onNoNetStart, onTaskStart }: {
	open: boolean; onClose: () => void; onReviewStart: (seed: string) => void; onNoNetStart: (seed: string) => void;
	/** Camino propio: deliver a task (a practice session carrying its id). */
	onTaskStart?: (task: LearnerTask) => void;
}) {
	const [state, setState] = useState<LearnerState | null>(null);
	const [graders, setGraders] = useState<GraderTrustView>({});
	const [graderStatus, setGraderStatus] = useState<string | undefined>();
	const [error, setError] = useState("");
	const [questions, setQuestions] = useState<{ now: number; questions: OpenQuestion[] }>({ now: 0, questions: [] });
	const [tasks, setTasks] = useState<{ now: number; tasks: LearnerTask[] }>({ now: 0, tasks: [] });
	const load = useCallback(async () => {
		try {
			const [res, qres, tres] = await Promise.all([fetch("/api/learner"), fetch("/api/learner/questions"), fetch("/api/learner/tasks")]);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const body = (await res.json()) as { state: LearnerState; graders?: GraderTrustView };
			setState(body.state);
			setGraders(body.graders ?? {});
			if (qres.ok) setQuestions((await qres.json()) as { now: number; questions: OpenQuestion[] });
			if (tres.ok) setTasks((await tres.json()) as { now: number; tasks: LearnerTask[] });
			setError("");
		} catch (e) { setError(e instanceof Error ? e.message : String(e)); }
	}, []);
	useEffect(() => { if (open) void load(); }, [open, load]);
	const patch = async (body: unknown) => {
		await fetch("/api/learner/overrides", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		await load();
	};
	const question = async (method: "POST" | "PATCH", body: unknown) => {
		await fetch("/api/learner/questions", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		await load();
	};
	const taskAction = async (body: { id: string; action: "accept" | "decline" | "close"; dueAt?: number }) => {
		await fetch("/api/learner/tasks", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		await load();
	};
	const checkGrader = async () => {
		setGraderStatus("running");
		try {
			const res = await fetch("/api/learner/grader-check", { method: "POST" });
			const body = (await res.json()) as { error?: string };
			setGraderStatus(res.ok ? "Listo." : `No se pudo: ${body.error ?? res.status}`);
			await load();
		} catch (e) { setGraderStatus(`No se pudo: ${e instanceof Error ? e.message : String(e)}`); }
	};
	if (!open) return null;
	return (
		<HostDialog open onClose={() => { onClose(); return "closed"; }} aria-label="Progreso"
			backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80" }}>
			{state ? (
				<ProgressBody state={state} graders={graders} graderStatus={graderStatus} onGraderCheck={() => void checkGrader()}
					onRename={(id, label) => void patch({ kcs: { [id]: { label } } })}
					onKind={(id, kind) => void patch({ kcs: { [id]: { kind } } })}
					onReset={() => void patch({ resetAt: Date.now() })}
					onExport={() => { window.location.href = "/api/learner?export=1"; }}
					onReview={() => onReviewStart(reviewSeedText(state.due))}
					onNoNet={() => onNoNetStart(noNetSeedText(state.kcs))}
					tasks={{
						...tasks,
						onAccept: (id, dueAt) => void taskAction({ id, action: "accept", dueAt }),
						onDecline: (id) => void taskAction({ id, action: "decline" }),
						onClose: (id) => void taskAction({ id, action: "close" }),
						...(onTaskStart ? { onDeliver: onTaskStart } : {}),
					}}
					notebook={{
						...questions,
						onAdd: (text) => void question("POST", { text }),
						onEdit: (id, text) => void question("PATCH", { id, text }),
						onStatus: (id, status) => void question("PATCH", { id, status }),
					}} />
			) : (
				<div className="rounded-xl border bg-card p-6 text-sm">{error ? `No se pudo cargar el registro: ${error}` : "Cargando…"}</div>
			)}
		</HostDialog>
	);
}
