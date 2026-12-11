# Camino propio — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an optional time limit, transfer evidence outside practice, a question notebook with reminders, and reading/research tasks reviewed against the professors' criteria — all with state in code ("the model proposes, the code decides and records").

**Architecture:** Pure logic in `src/core/learner/` (new files `time-budget.ts`, `questions.ts`, `tasks.ts`), JSON stores in `src/store/learner.ts`, wiring in `src/server/learner.ts` + `src/server/time-limit.ts`, agent tools in `src/agent/tools/`, prompt doctrine as new Markdown segments, UI in `components/progress-view.tsx` and a new rest screen. Agents reach tasks/questions only through a new `LearnerWorkPort` (agents must not import store adapters).

**Tech Stack:** TypeScript, Next.js app routes, Pi agent tools (TypeBox schemas), node:test via `tsx --test`, React components.

**Spec:** `docs/superpowers/specs/2026-12-10-camino-propio-design.md` (read it with this plan). Previous engine: `docs/superpowers/specs/2026-12-04-motor-de-aprendizaje-design.md`.

## Global Constraints

- Layers per `eslint.config.mjs`: pure logic in `src/core/learner/` (no IO imports), IO in `src/store/`, wiring in `src/server/`; agents get data only through ports.
- Data is local JSON under `LH_DATA_DIR`: `learner/tasks.json`, `learner/questions.json` (paths in `config.ts` next to `LEARNER_OVERRIDES_FILE`). Writes go through `writeFileAtomicSync`.
- Every (H) threshold is a named constant in `src/core/learner/params.ts`: `IDLE_GAP_MINUTES = 5`, `EVENT_MINUTES = 1`, `DAY_START_HOUR = 4`, `CLOSE_GRACE_MINUTES = 10`, `REVISIT_DAYS = 21`, `QUESTIONS_IN_CONTEXT = 3`, `TASKS_IN_CONTEXT = 3`, `MAX_OPEN_TASKS = 3`, `REVIEW_QUESTIONS_MIN = 2`, `REVIEW_QUESTIONS_MAX = 5`, `UNNAMED_WORD_MIN = 4`. Revision delay reuses `DELAY_MIN_HOURS` (20).
- `learner.timeLimit` defaults: `{ enabled: false, blockMinutes: 60, breakMinutes: 60, dailyMinutes: 180, warnMinutes: 5 }`.
- Prompt segments are in English; tool descriptions in English; learner-facing UI copy in Spanish (like the existing Progreso panel).
- No numeric grade on tasks, no streaks, no minutes shown as achievement anywhere (Progreso shows no minutes).
- The CC BY-NC-ND Uniandes text-plan material is never copied into prompts; rubrics are written in our own words with the source named.
- `GET /api/learner?export=1` includes tasks and questions; the existing reset (`overrides.resetAt`) also empties tasks and questions.
- Known environment failures to ignore when running the suite: `safe-fetch*.test.ts`, `chatgpt-dev-ipc.test.ts`. Run long suites per file with `--test-timeout=60000`.

## Review Focus

1. **Two sessions open at once** (two tabs, or a side chat while the main turn streams): active time is the *union* of activity intervals, never the sum — pinned in Task 1.
2. **Background deliveries while the learner is away** (research/PDF jobs post assistant messages): they must not count as study time — only learner-originated events anchor activity — pinned in Task 1.
3. **A session that crosses midnight** counts in the day it started until 04:00 local — pinned in Task 1.
4. **Turning the limit off during a rest** reopens input immediately; turning it on mid-day counts the day's earlier activity — pinned in Task 3.
5. **Transcribed or pasted text with accents, capitals and odd spacing** ("Reflexión" vs "reflexion ") still verifies a correct quote — pinned in Task 12.

---

## Part 1 — Time limit

### Task 1: Pure time budget

**Files:**
- Create: `src/core/learner/time-budget.ts`
- Modify: `src/core/learner/params.ts` (time constants from Global Constraints)
- Test: `tests/learner-time-budget.test.ts`

**Interfaces:**
- Produces:
  - `interface TimeLimitSettings { enabled: boolean; blockMinutes: number; breakMinutes: number; dailyMinutes: number; warnMinutes: number }`
  - `const DEFAULT_TIME_LIMIT: TimeLimitSettings`
  - `type TimeState = "open" | "warning" | "closing" | "resting" | "dayDone"`
  - `interface TimeBudget { state: TimeState; blockUsedMin: number; dayUsedMin: number; resumesAt?: number; closingSince?: number }`
  - `function activityEvents(chats: readonly { messages: readonly { role: string; timestamp: number }[]; sideChats?: readonly { messages: readonly { role: string; at: string }[] }[] }[]): number[]` — sorted ms timestamps of learner-originated events only: `role === "user"` and `role === "toolResult"` messages, and side-chat `role === "user"` messages.
  - `function timeBudget(events: readonly number[], now: number, s: TimeLimitSettings, opts?: { pendingItem?: boolean }): TimeBudget`
  - `function dayStart(now: number): number` — local time, `DAY_START_HOUR`.

Algorithm (not determined by the signature): build intervals from consecutive events — a gap `< IDLE_GAP_MINUTES` adds the gap, otherwise each isolated event adds `EVENT_MINUTES`; merge overlapping intervals (union); a block is a run of intervals whose gaps are `< breakMinutes`; `dayUsedMin` counts intervals after `dayStart(now)`. `closing` when the current block reached `blockMinutes` (or the day reached `dailyMinutes`) and `opts.pendingItem` is true and `now - closingSince < CLOSE_GRACE_MINUTES`; otherwise `resting` (`resumesAt = blockEnd + breakMinutes`) or `dayDone` (`resumesAt = dayStart(now) + 24h`). `enabled: false` → always `open`.

- [ ] **Step 1: Write the failing tests** — `describe("timeBudget")` with cases (minutes as ms from a fixed local 10:00):
  - `disabled → open` even after 300 min of events.
  - events every 2 min for 54 min → `warning`, `blockUsedMin ≈ 54`.
  - events every 2 min for 61 min, `pendingItem: false` → `resting`, `resumesAt = lastBlockEvent + 60 min`.
  - same with `pendingItem: true` → `closing`; 11 min later still pending → `resting`.
  - two interleaved sessions with events at the same minutes → `blockUsedMin` equal to one session alone (union).
  - assistant-only messages for 90 min (via `activityEvents`) → `dayUsedMin === 0`.
  - three 60-min blocks separated by 60-min breaks → `dayDone`, `resumesAt` = next 04:00.
  - a block 23:30–00:20 → counted in the day that started at the previous 04:00.
- [ ] **Step 2: Run to verify it fails** — `NODE_ENV=test npx tsx --test tests/learner-time-budget.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** `time-budget.ts` and the params.
- [ ] **Step 4: Run to verify it passes** — same command → all pass.
- [ ] **Step 5: Commit** — `feat(learner): pure time budget for the optional study limit`.

### Task 2: `learner.timeLimit` setting

**Files:**
- Modify: `src/core/settings.ts` (new `learner` group with `timeLimit`, defaults from `DEFAULT_TIME_LIMIT`), `src/server/settings-body.ts` (validate the `learner` group), the Settings dialog component that renders the existing groups (add a "Límite de tiempo" section: on/off switch + four number inputs)
- Test: `tests/settings-pure.test.ts` (extend), `tests/settings-body.test.ts` if present, else extend the existing settings route test

**Interfaces:**
- Consumes: `TimeLimitSettings`, `DEFAULT_TIME_LIMIT` (Task 1).
- Produces: `effectiveSettings().learner.timeLimit: TimeLimitSettings`.

- [ ] **Step 1: Failing tests** — resolved settings with no delta equal `DEFAULT_TIME_LIMIT`; a delta `{ learner: { timeLimit: { enabled: true } } }` keeps the other defaults; validation rejects `blockMinutes: 0`, `warnMinutes >= blockMinutes`, non-integers and `dailyMinutes < blockMinutes`.
- [ ] **Step 2: Run** the settings tests → FAIL.
- [ ] **Step 3: Implement** the group, validation (`ok:false` messages in the style of `workerRequestConcurrency`) and the UI section (Spanish labels: "Activar límite", "Minutos por bloque", "Descanso mínimo (min)", "Máximo al día (min)", "Avisar antes (min)").
- [ ] **Step 4: Run** → pass; `npm run typecheck` clean.
- [ ] **Step 5: Commit** — `feat(settings): learner.timeLimit (off by default)`.

### Task 3: Server enforcement, time route and closing notes

**Files:**
- Create: `src/server/time-limit.ts`, `app/api/learner/time/route.ts`
- Modify: `src/server/chat-handler.ts` (`handleChatInput`, right after the unknown-chat check), `src/server/side-chat.ts` (the ask path, next to the existing `noNet` 409), `app/api/chats/route.ts` (POST), `src/server/learner.ts` (`turnNoteFor` appends the time note), `src/server/index.ts` (export)
- Test: `tests/time-limit-gate.test.ts`

**Interfaces:**
- Consumes: `activityEvents`, `timeBudget` (Task 1); `effectiveSettings().learner.timeLimit` (Task 2).
- Produces:
  - `function currentTimeBudget(): TimeBudget` (reads all chats via `stores.chatStore`, pending item = any chat summary with `pendingQuestion || pendingProblem`)
  - `function timeGate(kind: "new-input" | "pending-answer" | "new-session"): Response | null` — `null` when allowed; else `Response.json({ error: "Descanso: vuelve a las HH:MM", resumesAt }, { status: 423 })`.
  - `function timeNote(budget: TimeBudget): string | undefined` — English, for the request tail.
- Rules: `open`/`warning` allow everything; `closing` allows only `pending-answer` (input types `answer`, `thinking`, `plugin-question-answer`, `plugin-problem-submission`) and the turn those trigger; `resting`/`dayDone` refuse all three kinds. `steers`/`continue` from background deliveries are never gated.
- Notes (exact copy): warning → `"## Time (computed by the app)\n\nAbout {n} minutes left in this block. Finish the current item; do not open new material."`; closing → `"## Time (computed by the app)\n\nThe block is over. Close now: ask the learner for a two-line summary in their own words. No new questions or problems."`

- [ ] **Step 1: Failing tests** with an injected clock and settings: a `text` input during `resting` → 423 with `resumesAt`; an `answer` to a pending quiz during `closing` → admitted; a `text` input during `closing` → 423; POST `/api/chats` during `dayDone` → 423; side-chat ask during `resting` → 423; with `enabled: false` set mid-rest → next `text` admitted; `turnNoteFor` contains the warning note in `warning`.
- [ ] **Step 2: Run** `NODE_ENV=test npx tsx --test tests/time-limit-gate.test.ts` → FAIL.
- [ ] **Step 3: Implement** (inject `now`/settings through the existing test seams the chat-flow tests use).
- [ ] **Step 4: Run** the new test plus `tests/chat-flow.test.ts tests/side-chat.test.ts tests/turn-note.test.ts` → pass.
- [ ] **Step 5: Commit** — `feat(learner): enforce the time limit on the server (423 + closing notes)`.

### Task 4: Warning, notification and rest screen

**Files:**
- Create: `components/time-limit.tsx` (hook `useTimeBudget()` polling `GET /api/learner/time` every 30 s while a session view is open; `<TimeWarning>` banner; `<RestScreen resumesAt>`)
- Modify: the chat session view that renders the composer (mount the banner and swap the composer for `<RestScreen>` in `resting`/`dayDone`); the client turn sender (on 423 show `<RestScreen>`)
- Test: `tests/time-limit-view.test.tsx`

**Interfaces:**
- Consumes: `GET /api/learner/time` → `TimeBudget` (Task 3).

- [ ] **Step 1: Failing tests** — `<TimeWarning>` renders "Quedan unos 5 minutos de este bloque" for `warning`; `<RestScreen resumesAt=...>` renders "Descanso. Puedes volver a las 15:40." and contains no minute totals; the first transition into `warning` calls `Notification` once when permission is granted and never when denied.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; ask `Notification.requestPermission()` only when the user enables the limit in Settings.
- [ ] **Step 4: Run** → pass; `npm run lint`.
- [ ] **Step 5: Commit** — `feat(ui): time-limit warning, system notification and rest screen`.

## Part 2 — Transfer

### Task 5: Transfer evidence from teaching questions

**Files:**
- Modify: the `quiz`/`probe`/`recall`/`explain` input schemas in `src/agent/tools.ts` (add optional `transfer`, placed after `kc`), `src/agent/tools/record-grade.ts` (optional `transfer`), `src/core/learner/types.ts` (`Observation.transfer?: "near" | "far"`), `src/core/learner/observations.ts`, `src/core/learner/state.ts`, `src/core/learner/params.ts`
- Test: `tests/learner-observations.test.ts`, `tests/learner-state.test.ts` (extend)

**Interfaces:**
- Produces: `function namesTheIdea(label: string, statement: string): boolean` in `observations.ts` — true when any word of `label` with ≥ `UNNAMED_WORD_MIN` letters (lowercased, accents stripped, Spanish/English stop-words removed) occurs in `statement`.
- Rule: the projection sets `transfer` only when the question statement does not name the idea; `deriveLearnerState` counts a transfer-tagged unaided success toward `transfers` only if the KC's level was ≥ 2 *before* that observation; `transfer: "far"` also counts toward `compositions`. Otherwise it is a normal attempt (no tool error).

- [ ] **Step 1: Failing tests** — a `recall` with `transfer:"near"` whose question contains the KC label word → observation without `transfer`; without the word → `transfer:"near"`; state: KC at N2 + two unaided near-transfer successes → level 3; KC at N1 + transfer success → still counts only as N1 evidence; `transfer:"far"` at N3 → level 4; `namesTheIdea("Regla de la cadena", "Aplica la regla...")` → true.
- [ ] **Step 2: Run** the two test files → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them plus `tests/question-tools.test.ts tests/record-grade.test.ts` → pass.
- [ ] **Step 5: Commit** — `feat(learner): transfer evidence from teaching questions`.

### Task 6: Transfer policy rule, doctrine and panel marks

**Files:**
- Modify: `src/core/learner/policy.ts` (rule `R6-transfer`, after R4 and before R5), `src/agent/prompts/shared/45-learner-record.md` (transfer paragraph), `components/progress-view.tsx` (per-KC marks)
- Test: `tests/learner-policy.test.ts`, `tests/progress-view.test.tsx` (extend)

**Interfaces:**
- Consumes: `KcState.transfers`, `KcState.level`.
- R6 fires when a KC observed in this session has `level >= 2` and `transfers === 0`. Action copy: `"A skill in this session is retained but never used in a new context: {label} ({kcId}). Ask it in a situation from another subject or a new surface, without naming the idea, and tag it transfer — or propose a transfer task."`
- Doctrine paragraph (English, ≤ 90 words): with KCs at N2+, prefer items in a new context that do not name the principle; link to other subjects the learner studies (other sessions' KCs are in the block); tag them `transfer`.
- Panel: each KC row shows "Retenido" when level ≥ 2 and, separately, "Lo usas en otros contextos" when level ≥ 3; never a combined score.

- [ ] **Step 1: Failing tests** — R6 returned for the case above and not when `transfers > 0`; R1–R4 still win when they apply; panel renders both marks for a level-3 KC and only "Retenido" for level 2.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** plus `tests/prompt-overrides.test.ts` → pass.
- [ ] **Step 5: Commit** — `feat(learner): transfer rule, doctrine and separate panel marks`.

## Part 3 — Question notebook

### Task 7: Question records, store and port

**Files:**
- Create: `src/core/learner/questions.ts`
- Modify: `src/core/learner/types.ts`, `src/core/ports.ts` (`LearnerWorkPort`), `src/store/learner.ts` (`learnerQuestionsStore`), `config.ts` (`LEARNER_QUESTIONS_FILE`, `LEARNER_TASKS_FILE`), `src/server/learner.ts` (port instance, reset empties questions, export includes them)
- Test: `tests/learner-questions.test.ts`

**Interfaces:**
- Produces:
  - `interface OpenQuestion { id: string; text: string; createdAt: number; origin: "learner" | "agent" | "task"; sessionId?: string; taskId?: string; kcIds?: string[]; status: "open" | "answered" | "dropped"; revisitAt?: number; answeredAt?: number; answerNote?: string }`
  - `function parseQuestions(raw: unknown): OpenQuestion[]` (drops malformed entries)
  - `function questionsForContext(qs: readonly OpenQuestion[], sessionKcIds: readonly string[], now: number): OpenQuestion[]` — open only; due (`revisitAt <= now`) first by `revisitAt`, then open ones sharing a KC with the session; at most `QUESTIONS_IN_CONTEXT`.
  - `interface LearnerWorkPort { listQuestions(): OpenQuestion[]; saveQuestion(q: OpenQuestion): void; now(): number }` — Task 10 adds `listTasks(): LearnerTask[]` and `saveTask(t: LearnerTask): void`.

- [ ] **Step 1: Failing tests** — `parseQuestions` drops an entry with empty text; `questionsForContext` orders due before related, caps at 3, ignores answered/dropped; store round-trips through a temp file; reset (`resetAt`) empties the questions file; export JSON has a `questions` array.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** plus `tests/learner-routes.test.ts tests/learner-service.test.ts` → pass.
- [ ] **Step 5: Commit** — `feat(learner): question notebook records, store and port`.

### Task 8: Notebook tools, context block and doctrine

**Files:**
- Create: `src/agent/tools/questions.ts`, `src/agent/prompts/shared/47-question-notebook.md`
- Modify: `src/agent/tools.ts` (teacher + prober registries), `src/agent/tools/practice.ts` (`practiceTools`), `src/agent/prompt-segments.ts` (`PRACTICE_SHARED_FRAGMENTS` += `"47-question-notebook.md"`), `src/agent/prompts/prober/10-probe-doctrine.md` (pretest: 1–3 own questions before teaching a new topic), `src/core/learner/context.ts` (`renderLearnerContext` gets `opts.questions?: OpenQuestion[]` → section "### Open questions from the learner's notebook"), `src/server/learner.ts` (`contextFor` passes `questionsForContext`)
- Test: `tests/question-notebook-tools.test.ts`, `tests/learner-context.test.ts` (extend)

**Interfaces:**
- Consumes: `LearnerWorkPort`, `questionsForContext` (Task 7).
- Produces tools (non-terminating, like `record_grade`):
  - `note_question { text: string; origin: "learner" | "agent"; kcIds?: string[]; revisitInDays?: number }` → saves `status:"open"`, `revisitAt = now + (revisitInDays ?? REVISIT_DAYS) days`.
  - `update_question { id: string; status: "answered" | "open"; answerQuote?: string; revisitInDays?: number }` — `answered` requires `answerQuote` that occurs (normalized as in Task 12) in a learner message of this session; else `invalidInputResult`.
- Doctrine copy rules (English): never answer a notebook question for the learner; offer due ones at session start ("can you answer this now?"); point to where to look or propose a task.

- [ ] **Step 1: Failing tests** — `note_question` saves through a fake port; `update_question answered` with a quote absent from learner messages → invalid input; present → saved with `answeredAt`; context block lists due questions first and omits the section when empty; the practice prompt composes `47-question-notebook.md`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** plus `tests/practice-agents.test.ts tests/prompt-overrides.test.ts tests/plugin-question-registrations.test.ts` (registry snapshot lists may need the new names) → pass.
- [ ] **Step 5: Commit** — `feat(learner): question notebook tools, reminders in the learner block, pretest doctrine`.

### Task 9: Notebook route and panel section

**Files:**
- Create: `app/api/learner/questions/route.ts` (GET list; POST create `{ text }` with `origin:"learner"`; PATCH `{ id, status?, text?, revisitAt? }`)
- Modify: `components/progress-view.tsx` (section "Preguntas abiertas": add, edit, mark answered, drop; due ones on top with "¿Ya puedes responder esto?")
- Test: `tests/learner-routes.test.ts`, `tests/progress-view.test.tsx` (extend)

- [ ] **Step 1: Failing tests** — POST with empty text → 400; PATCH unknown id → 404; panel renders due question first with the prompt text.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** — `feat(ui): open-questions section in Progreso`.

## Part 4 — Reading and research tasks

### Task 10: Task records, transitions and store

**Files:**
- Create: `src/core/learner/tasks.ts`
- Modify: `src/core/learner/types.ts`, `src/core/ports.ts` (port gains `listTasks`, `saveTask`), `src/store/learner.ts` (`learnerTasksStore`), `src/server/learner.ts` (port, reset, export)
- Test: `tests/learner-tasks.test.ts`

**Interfaces:**
- Produces:
  - `type TaskKind = "summary" | "reading_card" | "review" | "transfer"`
  - `type TaskStatus = "proposed" | "assigned" | "submitted" | "reviewed" | "revising" | "done" | "dropped"`
  - `interface TaskBrief { topic: string; guidingQuestion: string; sourceType: string; searchHints: string[]; withCraap: boolean }`
  - `interface TaskSubmission { at: number; sessionId: string; text: string; transcribed: boolean; source?: { reference: string; craap: { currency: string; relevance: string; authority: string; accuracy: string; purpose: string }; verdict: string } }`
  - `interface TaskReview { at: number; sessionId: string; criteria: { id: string; met: boolean; quote?: string; quoteVerified: boolean }[]; questions: string[]; grader?: string }`
  - `interface LearnerTask { id: string; kind: TaskKind; kcIds: string[]; brief: TaskBrief; createdAt: number; dueAt?: number; status: TaskStatus; submissions: TaskSubmission[]; reviews: TaskReview[]; revisionAfter?: number }`
  - `const TASK_CRITERIA: Record<TaskKind, readonly { id: string; label: string }[]>` — ids exactly: summary `all-main-ideas`, `faithful-no-opinion`, `follows-order`, `own-words`; reading_card `thesis`, `arguments`, `contribution`, `convergence`, `not-understood`; review `presentation`, `text-plan`, `what-it-means`, `what-it-says`, `conclusion`, `personal-position`; transfer `idea-identified`, `new-context`, `essential-kept`, `limits-named`; plus `craap-complete`, `craap-justified` appended when `brief.withCraap`.
  - `function briefProblems(brief: TaskBrief): string[]` — rejects any field containing a URL (`/https?:\/\//i` or `www.`) or a DOI (`/\b10\.\d{4,9}\/\S+/`), empty `topic`/`guidingQuestion`.
  - `function canPropose(tasks: readonly LearnerTask[]): boolean` — open (`assigned|submitted|reviewed|revising`) count `< MAX_OPEN_TASKS`.
  - `function transition(task: LearnerTask, to: TaskStatus, now: number): LearnerTask` — allowed: proposed→assigned|dropped; assigned→submitted|dropped; submitted→reviewed; reviewed→revising|done; revising→submitted|done|dropped; throws otherwise. Entering `revising` sets `revisionAfter = now + DELAY_MIN_HOURS h`.
  - `function tasksForContext(tasks: readonly LearnerTask[], now: number): LearnerTask[]` — overdue `assigned`, `revising` with `revisionAfter <= now`, due today; at most `TASKS_IN_CONTEXT`.

- [ ] **Step 1: Failing tests** — `briefProblems` flags a hint containing `https://x.org` and a DOI; `canPropose` false with 3 open; `transition` assigned→reviewed throws; reviewed→revising sets `revisionAfter` 20 h later; criteria for a `summary` with CRAAP end in the two CRAAP ids; store round-trip; reset empties tasks.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** — `feat(learner): task records, criteria and transitions`.

### Task 11: Proposing, accepting and opening a delivery session

**Files:**
- Create: `src/agent/tools/tasks.ts` (`propose_task`), `app/api/learner/tasks/route.ts` (GET list; PATCH `{ id, action: "accept" | "decline" | "drop" | "close", dueAt? }`)
- Modify: `src/core/contracts/chat.ts` (`ChatRecord.taskId?: string`), `src/store/chats.ts` (`createChat` opts `taskId`), `app/api/chats/route.ts` (accept `taskId` for practice), `components/start-session.ts` (`SessionCreation.taskId`), `src/core/learner/context.ts` (when the chat has `taskId`: section "### Task under review" with kind, brief, the criteria ids+labels, and the previous review's questions), `src/server/learner.ts` (`contextFor` passes the task; also lists `tasksForContext`), teacher + practice registries
- Test: `tests/learner-task-tools.test.ts`, `tests/learner-context.test.ts`, `tests/learner-routes.test.ts`

**Interfaces:**
- Consumes: Task 10 functions; `LearnerWorkPort`.
- `propose_task { kind: TaskKind; kcIds: string[]; brief: TaskBrief; dueInDays?: number }` → `briefProblems` + `canPropose` checked → saved `status:"proposed"`; result text tells the agent the learner must accept it in the panel or say yes in chat. Non-terminating.
- Accept in chat: the doctrine tells the agent to call `propose_task` and then ask; acceptance itself is only through the PATCH route (panel button), so the learner always decides.

- [ ] **Step 1: Failing tests** — `propose_task` with a URL in `searchHints` → invalid input naming the field; with 3 open tasks → invalid input; PATCH accept sets `assigned` and `dueAt`; POST `/api/chats` with `kind:"practice", taskId` stores `taskId`; the learner block for that chat contains the brief and the criteria labels.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** plus `tests/desktop-payload.test.ts tests/chat-kind.test.ts` → pass; regenerate `docs/plugin-api` (`node scripts/build-plugin-types.mjs <tmp> && node scripts/build-plugin-api-reference.mjs <tmp> docs/plugin-api`) because `ChatRecord` changed, then `tests/plugin-api-reference.test.ts` passes.
- [ ] **Step 5: Commit** — `feat(learner): propose tasks, accept them, open a delivery session`.

### Task 12: Confirmed transcription and review with verified quotes

**Files:**
- Modify: `src/agent/tools/tasks.ts` (`transcribe_submission`, `review_task`), the free-text answer dock component used by `explain` (optional `prefill` shown editable), `src/core/learner/observations.ts` (export `normalizeForQuote`)
- Test: `tests/learner-task-review.test.ts`

**Interfaces:**
- Produces:
  - `function normalizeForQuote(s: string): string` — lowercase, NFD accent strip, collapse whitespace, trim; `squash` in observations.ts is replaced by it.
  - `transcribe_submission { taskId: string; text: string; source?: TaskSubmission["source"] }` — a **terminating question tool** on the same mechanism as `explain`: the dock shows `text` prefilled and editable with the prompt "¿Esto es lo que escribiste? Corrige lo que haya leído mal y confirma."; the learner's submitted text is the confirmed text. Used for photos **and** pasted text (one uniform path).
  - `review_task { taskId: string; transcriptionId: string; criteria: { id: string; met: boolean; quote?: string }[]; questions: string[] }` — non-terminating. Checks: `transcriptionId` is an answered `transcribe_submission` call for that task in this session (else invalid: "the transcription is not confirmed yet"); criteria ids exactly `TASK_CRITERIA[kind]` (+ CRAAP ids); `questions.length` within `REVIEW_QUESTIONS_MIN..MAX`, each ending in `?`; a `met:true` criterion's `quote` must occur in `normalizeForQuote(confirmedText)` or it is stored `met:false, quoteVerified:false`. On success: appends the `TaskSubmission` (`transcribed: true`) and the `TaskReview`, then `transition` submitted→reviewed→(all met ? done : revising).
  - No field accepts rewritten text.

- [ ] **Step 1: Failing tests** — review before the transcription is answered → invalid; criteria ids mismatch → invalid listing expected ids; a quote `"Reflexión  sobre"` against confirmed text `"…reflexion sobre…"` → verified; an invented quote → stored `met:false`; 1 question → invalid; all met → task `done`, otherwise `revising` with `revisionAfter` = +20 h.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** plus `tests/learner-observations.test.ts tests/record-grade.test.ts` (squash replacement) → pass.
- [ ] **Step 5: Commit** — `feat(learner): confirmed transcription and task review with verified quotes`.

### Task 13: Task evidence in the learner state

**Files:**
- Modify: `src/core/learner/tasks.ts` (`observationsFromTasks`), `src/core/learner/types.ts` (`ObservationSource` += `"task"`), `src/server/learner.ts` (`observations()` merges task observations), `src/core/learner/state.ts` (no change expected beyond the source union)
- Test: `tests/learner-tasks.test.ts`, `tests/learner-state.test.ts` (extend)

**Interfaces:**
- Produces: `function observationsFromTasks(tasks: readonly LearnerTask[]): Observation[]` — one observation per KC per review: `source:"task"`, `sessionKind:"practice"`, `ts = review.at`, `sessionId = review.sessionId`, `correct = every criterion met && every met quote verified`, `assisted:false`, `dontKnow:false`, `quoteVerified` = all met quotes verified; `kind:"transfer"` tasks set `transfer:"near"` (counted only at level ≥ 2, per Task 5's rule).
- "Not understood / to investigate" content is turned into questions by the agent through `note_question` with `origin:"task"` (doctrine, Task 14) — not parsed by code.

- [ ] **Step 1: Failing tests** — a reviewed task with all criteria met and verified → one correct `task` observation per KC; one unverified quote → `correct:false`; a transfer task on an N2 KC → counts toward `transfers`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** plus `tests/progress-view.test.tsx tests/learner-service.test.ts` → pass.
- [ ] **Step 5: Commit** — `feat(learner): task reviews feed the learner state`.

### Task 14: Task doctrine, rubrics and the Tareas panel

**Files:**
- Create: `src/agent/prompts/shared/48-tasks.md` (when to propose; how to write a brief without serving the source; review tone: questions, never corrections or numeric grades; turn "what I didn't understand / what to investigate" into `note_question` with `origin:"task"`), `src/agent/prompts/practice/30-task-review.md` (rubric per kind in our own words, CRAAP criteria, source attribution: Tenorio; Tenorio & Sampson; Delgado Mendoza's reading-card models; Blakeslee/CSU Chico CRAAP; Villalobos 2006 peer-review exercise)
- Modify: `src/agent/prompt-segments.ts` (practice allowlist += `"48-tasks.md"`), `components/progress-view.tsx` (section "Tareas": proposed → Aceptar (date picker, default +3 days) / Rechazar; assigned/revising → Entregar (starts `startDraftSession` seeded with "Entrega de la tarea: {topic}" and `taskId`); reviewed/revising → the review's questions; Cerrar)
- Test: `tests/progress-view.test.tsx`, `tests/practice-agents.test.ts` (composition includes both segments), `tests/learner-context.test.ts` (tasks reminder section)

- [ ] **Step 1: Failing tests** — panel shows Aceptar/Rechazar for a proposed task and Entregar for an assigned one; Entregar calls the starter with `taskId`; the practice prompt composes `30-task-review.md` and `48-tasks.md`; the learner block lists an overdue task under "### Tasks".
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** — `feat(learner): task doctrine, rubrics and the Tareas panel`.

### Task 15: Whole-branch verification and live smoke test

- [ ] **Step 1:** `npm run typecheck && npm run lint` → 0 errors.
- [ ] **Step 2:** run every `tests/*.test.ts(x)` per file with `--test-timeout=60000`; only the known environment failures may remain.
- [ ] **Step 3:** `npm run plugins:setup`, then `LH_DATA_DIR=<scratch>/data LH_AUTH_FILE=<scratch>/auth.json npm run dev`; in the browser: enable the limit with `blockMinutes: 2, breakMinutes: 2, warnMinutes: 1` and see warning → rest screen → reopen; add a notebook question in Progreso; verify the DOMC plugin loads (pending item from the 2026-12-04 ledger).
- [ ] **Step 4:** push `lh2` to `origin`.
