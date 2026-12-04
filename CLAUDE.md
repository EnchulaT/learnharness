# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

LearnHarness is an agent harness for learning: a Next.js app (with an Electron desktop host) where AI agents probe what a learner understands, plan a minimal dependency path to their goal, teach one reasoning step at a time, run practice sessions, and accumulate a knowledge graph of propositions across sessions.

## Ground rules (from AGENTS.md)

- **No guessing.** All design authority belongs to the human. If naming, behavior, data shapes, UX, defaults, scope or prompt wording is ambiguous, stop and ask. Investigate → plan → get approval → implement mechanically.
- **This is not the Next.js you know.** The pinned Next version has breaking changes; read the relevant guide in `node_modules/next/dist/docs/` before writing Next code. `next dev` re-adds a block to `AGENTS.md`; commit it rather than fighting it.

## Commands

Node 26 (CI/release). Fresh checkout:

```sh
npm ci
npm run plugins:setup   # generates plugin .sdk/ and installs plugin deps; rerun after public API / plugin lockfile changes
npm run dev             # stages core plugins, then next dev on http://localhost:3000
npm run desktop:dev     # dev server + Electron
npm run dev:fresh       # dev against a fresh data dir (scripts/dev-fresh.sh)
npm test                # all tests: tsx --test tests/*.test.ts(x), NODE_ENV=test, fixtures + fake providers
npm run lint
npm run typecheck
npm run build
```

Single test file: `NODE_ENV=test npx tsx --test tests/chat-flow.test.ts`  (filter by name with `--test-name-pattern "..."`).

Never run raw `next dev`/`next build`: core plugins listed in `core-plugins.json` must be staged into generated `core-plugins/` first (the npm scripts do it). No plugin hot reload — restart after plugin edits.

For safe local experiments use a disposable data root and empty auth file: `LH_DATA_DIR=/abs/scratch/data LH_AUTH_FILE=/abs/scratch/auth.json npm run dev`. Defaults are repo `data/` and repo-root `auth.json`.

## Architecture

Read `docs/architecture.md` (runtime) and `docs/teaching-methodology.md` (the canonical pedagogy — the prompts are a compression of it) before changing behavior.

**Layers** (enforced by `eslint.config.mjs`): `app/` pages + HTTP routes → `src/server/` composition, admission, liveness, jobs → `src/agent/` agents, tools, providers, subagents → `src/core/` contracts/projections/domain algorithms (no IO imports) → `src/store/` filesystem adapters. `components/` is browser state/UI; `electron/` is the desktop host. Dependencies are injected through contexts/ports; agents must not import server/store adapters.

**Conversations and turns.** A durable `ChatRecord` (JSON on disk) holds native `LhMessage[]`, settings, plan, usage. Each turn builds a fresh Pi `Agent` from saved history (`src/server/chat-handler.ts`); input is saved before inference, output and usage at settlement. A competing turn gets 409. Two projections of the record: `toLlmMessages` (`src/core/native-messages.ts`, model-facing) and `projectView` (`src/core/view.ts`, UI). Streaming/replay: `src/server/pi/ui-stream.ts`, client reattach in `components/session-core.ts`.

**Agent phases** (`src/agent/teacher-agent.ts`, registry `src/agent/tools.ts`, tools in `src/agent/tools/`):
- **Prober** — `probe`/`recall`, `ask_user_question`, `probe_done`. Brackets current understanding and makes the goal concrete. A successful `probe_done` hands off to the teacher.
- **Teacher** — `plan_init` (validated Mermaid DAG), `quiz`/`explain` tagged with plan nodes, plus background dispatch (research, PDF, demo, visual) and `show_image`.
- **Practitioner** (practice sessions, `kind: "practice"`) — `problem` commits statement+solution, `conclude` reveals it; one active problem at a time.
- **Side chat** — per-step tool-less helper (`src/server/side-chat.ts`, `src/core/side-chat.ts`); exchanges are later injected into the main agent as attributed `side-question` entries.

Question tools return a terminating placeholder; the learner's actual answer (choice, `confidence`, `dontKnow`, free-text "thinking" field) becomes the tool result on a later turn. The thinking fields are treated as the primary evidence about the learner.

**Prompts** live in `src/agent/system-prompt.md` and `src/agent/prompts/{prober,teacher,practice,shared,side-chat}/NN-name.md`, composed by filename order (see `src/agent/prompts/README.md`). Practice gets only an allowlisted subset of `shared/`. Users can override any segment under `<data>/prompts/` with an explicit settings switch. Prompt doctrine is not enforcement — check tool schemas before claiming a behavior is enforced.

**Background work.** Research/PDF/demo/visual jobs persist, run in `src/agent/subagents/runner.ts`, and are delivered into sessions by `src/server/jobs.ts`. A global FIFO gate (`agent.workerRequestConcurrency`, default 8) limits worker model requests. Single-process coordination over JSON files, not a transactional queue.

**Knowledge graph.** Post-hoc pipeline: extractor (`src/agent/subagents/extraction.ts`) → identity auditor → deterministic merge (`src/core/graph.ts`, coverage in `src/core/coverage.ts`). Stores propositions and reasoning chains with provenance — **not** learner mastery levels. Prober/practice can read it via gated graph tools; the teacher cannot. Notes import (`POST /api/graph/import`) feeds the same pipeline.

**Plugins.** Trusted-local plugin API v1 (questions, problems, views, workers, model calls). Start at `docs/plugin-authoring.md`; sources in `plugins/`, templates in `examples/plugins/`, host internals in `docs/plugin-architecture.md`. Flashcards (spaced review) is planned as a plugin — see `docs/flashcards-vision.md`.

**Settings** are deltas in `<data>/settings.json`, resolved through `src/core/settings.ts` / `settings-resolution.ts`. Models (Strong/Cheap/Vision slots) are settings, not env vars.
