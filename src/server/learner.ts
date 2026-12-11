/**
 * LH2 learner engine — server composition: scan saved chats, project
 * observations (cached per chat by updatedAt), derive the state, and hand
 * each session a FROZEN learner-record block.
 */
import { randomUUID } from "node:crypto";
import { stores } from "./stores.ts";
import { DAY_MS, REVISIT_DAYS } from "../core/learner/params.ts";

/** Default days to deliver an accepted task when neither the learner nor the proposal sets one. */
const DEFAULT_DUE_DAYS = 3;
import { currentTimeNote } from "./time-limit.ts";
import { graderTrustStore, learnerOverridesStore, learnerQuestionsStore, learnerTasksStore } from "../store/learner.ts";
import type { ChatRecord, ChatSummary } from "../core/contracts/chat.ts";
import { observationsFromChat } from "../core/learner/observations.ts";
import { deriveLearnerState, type LearnerState } from "../core/learner/state.ts";
import { renderLearnerContext } from "../core/learner/context.ts";
import { recommend, renderRecommendation } from "../core/learner/policy.ts";
import { mergeLearnerOverrides } from "../core/learner/overrides.ts";
import type { LearnerOverrides, LearnerTask, Observation, OpenQuestion } from "../core/learner/types.ts";
import { criteriaFor, observationsFromTasks, tasksForContext, transition, TaskTransitionError, upsertTask } from "../core/learner/tasks.ts";
import { questionsForContext, upsertQuestion } from "../core/learner/questions.ts";
import type { LearnerWorkPort } from "../core/ports.ts";

export interface LearnerPorts {
	listChats(): ChatSummary[];
	getChat(id: string): ChatRecord | null;
	readOverrides(): LearnerOverrides;
	writeOverrides(overrides: LearnerOverrides): void;
	/** "provider/model" ids that failed the grader capability check. */
	lowTrustGraders?(): ReadonlySet<string>;
	/** Camino propio: the open-question notebook (absent = an empty, read-only notebook). */
	readQuestions?(): OpenQuestion[];
	writeQuestions?(questions: OpenQuestion[]): void;
	/** Camino propio: reading/research tasks (absent = none). */
	readTasks?(): LearnerTask[];
	writeTasks?(tasks: LearnerTask[]): void;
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
		// Camino propio: reviewed task deliveries are evidence too.
		all.push(...observationsFromTasks(ports.readTasks?.() ?? []));
		return all;
	}

	const listQuestions = (): OpenQuestion[] => ports.readQuestions?.() ?? [];
	const listTasks = (): LearnerTask[] => ports.readTasks?.() ?? [];
	const work: LearnerWorkPort = {
		listQuestions,
		saveQuestion: (q) => ports.writeQuestions?.(upsertQuestion(listQuestions(), q)),
		listTasks,
		saveTask: (t) => ports.writeTasks?.(upsertTask(listTasks(), t)),
		now: () => ports.now(),
	};

	function state(): LearnerState {
		return deriveLearnerState(observations(), ports.now(), ports.readOverrides(), { lowTrustGraders: ports.lowTrustGraders?.() });
	}

	return {
		observations,
		state,
		/** The agents' port onto the learner's notebook (and, later, tasks). */
		work,
		/** The notebook as the learner sees it in Progreso. */
		listQuestions,
		/** Progreso → "Anotar pregunta": a learner question, back in REVISIT_DAYS. */
		addQuestion(text: string): OpenQuestion {
			const now = ports.now();
			const q: OpenQuestion = { id: `q_${randomUUID().slice(0, 8)}`, text: text.trim(), createdAt: now, origin: "learner", status: "open", revisitAt: now + REVISIT_DAYS * DAY_MS };
			work.saveQuestion(q);
			return q;
		},
		/** Progreso edits: text, status (the learner decides), revisit date. null = unknown id. */
		patchQuestion(id: string, patch: { text?: string; status?: OpenQuestion["status"]; revisitAt?: number }): OpenQuestion | null {
			const q = listQuestions().find((x) => x.id === id);
			if (!q) return null;
			const next: OpenQuestion = { ...q };
			if (patch.text !== undefined) next.text = patch.text.trim();
			if (patch.revisitAt !== undefined) next.revisitAt = patch.revisitAt;
			if (patch.status !== undefined && patch.status !== q.status) {
				next.status = patch.status;
				if (patch.status === "answered") next.answeredAt = ports.now();
				else delete next.answeredAt;
			}
			work.saveQuestion(next);
			return next;
		},
		/** Progreso → Tareas. */
		listTasks,
		/** The learner's decision on a task. "unknown" = no such id; "conflict" = not allowed from its state. */
		taskAction(id: string, action: "accept" | "decline" | "drop" | "close", dueAt?: number): LearnerTask | "unknown" | "conflict" {
			const task = listTasks().find((t) => t.id === id);
			if (!task) return "unknown";
			const now = ports.now();
			try {
				let next: LearnerTask;
				if (action === "accept") {
					next = { ...transition(task, "assigned", now), dueAt: dueAt ?? now + (task.proposedDueInDays ?? DEFAULT_DUE_DAYS) * DAY_MS };
				} else if (action === "decline") {
					if (task.status !== "proposed") return "conflict";
					next = transition(task, "dropped", now);
				} else if (action === "drop") {
					next = transition(task, "dropped", now);
				} else {
					next = transition(task, "done", now);
				}
				work.saveTask(next);
				return next;
			} catch (error) {
				if (error instanceof TaskTransitionError) return "conflict";
				throw error;
			}
		},
		/** GET /api/learner?export=1 — everything the record holds. */
		exportRecord() {
			return { exportedAt: new Date(ports.now()).toISOString(), observations: observations(), state: state(), questions: listQuestions(), tasks: listTasks() };
		},
		/** The session's learner-record block, frozen the first time it is asked for in this process. */
		contextFor(chatId: string): string {
			let text = frozen.get(chatId);
			if (text === undefined) {
				const chat = ports.getChat(chatId);
				const sessionKcIds = observations().filter((o) => o.sessionId === chatId).map((o) => o.kcId);
				const tasks = listTasks();
				const underReview = chat?.taskId ? tasks.find((t) => t.id === chat.taskId) : undefined;
				text = renderLearnerContext(state(), ports.now(), {
					noNet: chat?.noNet === true,
					questions: questionsForContext(listQuestions(), sessionKcIds, ports.now()),
					tasks: tasksForContext(tasks, ports.now()),
					...(underReview ? { taskUnderReview: { task: underReview, criteria: criteriaFor(underReview) } } : {}),
				});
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
			// A reset starts the record from zero: the notebook empties too.
			if (patch.resetAt !== undefined) {
				ports.writeQuestions?.([]);
				ports.writeTasks?.([]);
			}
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
	readQuestions: () => learnerQuestionsStore.read(),
	writeQuestions: (qs) => learnerQuestionsStore.write(qs),
	readTasks: () => learnerTasksStore.read(),
	writeTasks: (ts) => learnerTasksStore.write(ts),
	timeNote: () => currentTimeNote(),
	now: () => Date.now(),
});
