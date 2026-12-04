# Fases 1–2 — Modelo del alumno, agenda, panel y "sin red" · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** LearnHarness recuerda al alumno entre sesiones: proyecta cada intento calificado a observaciones, deriva niveles N0–N4 por KC, agenda los repasos, inyecta ese estado a los agentes y lo muestra en un panel.

**Architecture:** El registro de observaciones es una **proyección pura de los chats guardados** (`src/core/learner/`), recalculada y cacheada por un servicio (`src/server/learner.ts`). Así, borrar una sesión borra su evidencia, y no hay un segundo almacén que pueda desincronizarse. *Ruling sobre la spec (que pedía `observations.jsonl`): mismo contenido, fuente única; un archivo aparte duplicaría lo que ya guardan los chats.* Lo único persistido aparte son las correcciones del alumno: `<data>/learner/overrides.json` (renombrar KC, cambiar su `kind`, `resetAt`).

**Tech Stack:** TypeScript, TypeBox, node:test/tsx, Next app routes, React.

**Spec:** `docs/superpowers/specs/2026-12-04-motor-de-aprendizaje-design.md` (§Fase 1, §Fase 2)

## Global Constraints

- Lógica pura en `src/core/learner/` (sin IO). IO en `src/store/learner.ts`. Cableado en `src/server/learner.ts`.
- Umbrales (H) en `src/core/learner/params.ts`: `DELAY_MIN_HOURS = 20`, `N2_SESSIONS = 3`, `N3_TRANSFERS = 2`, `SUPPORT_START = 1`, `SUPPORT_STEP_RUN = 2`, `FIRST_INTERVAL_DAYS = 1`, `INTERVAL_GROWTH = 2.5`, `HORIZON_DAYS = 30`, `MAX_INTERVAL_FRACTION = 0.3`, `WARMUP_MAX = 3`, `CONTEXT_MAX_KCS = 40`, `CALIBRATION_MIN = 20`, `ASSISTED_RUNG_MIN = 2` (R2+ cuenta como asistido).
- Las predicciones (`type: "predict"`) nunca producen observaciones.
- Las observaciones `untagged` (sin `kc`) se guardan, pero no cuentan para niveles.
- No hay rachas, puntos ni minutos en la UI.

## Review Focus

- Chats viejos sin `kc` ni `record_grade`: el panel debe abrir vacío sin romperse, y los agentes reciben un bloque vacío o casi vacío.
- Un `record_grade` cuya cita no aparece en la respuesta → `quoteVerified:false`, que no sube nivel.
- Un chat borrado desaparece del estado en la siguiente lectura (por la caché).
- Un KC visto por primera vez hoy no puede contar como "diferido" hoy.
- `resetAt` ignora las observaciones anteriores, sin borrar los chats.

---

### Task 1: Observaciones (proyección pura)

**Files:** Create `src/core/learner/params.ts`, `src/core/learner/types.ts`, `src/core/learner/observations.ts`; Test `tests/learner-observations.test.ts`

**Interfaces — Produces:**
- `type KcKind = "recall"|"recognize_when"|"execute"|"explain"|"compose"`; `interface KcTag { id: string; label: string; kind: KcKind }`
- `interface Observation { ts: number; sessionId: string; sessionKind: "teaching"|"practice"; kcId: string; kcLabel?: string; kcKind?: KcKind; source: "quiz"|"probe"|"recall"|"explain"|"problem"; correct: boolean; dontKnow: boolean; assisted: boolean; confidence?: number; mode?: "recall"|"discrimination"|"composition"; errorType?: string; quoteVerified?: boolean; noNet?: boolean }`
- `normalizeKcTag(raw: unknown): KcTag | undefined`: slug `id` en minúsculas, kebab, máx. 64; si falta `kind`, se usa `"explain"`.
- `observationsFromChat(chat: { id: string; kind?: string; noNet?: boolean; messages: readonly LhMessage[] }): Observation[]`
  - `quiz`/`probe` respondida, no descartada, `type !== "predict"` → `correct` = `details.correct`; `dontKnow` y `confidence` desde `details`.
  - `recall`/`explain` → solo si después hay una llamada `record_grade` con `questionId` igual al toolCallId: `correct = verdict === "correct"`, `assisted = args.assisted === true`, `errorType`, `quoteVerified` = la cita está (normalizando espacios) en `details.text`/`thinking`.
  - `problem` + el siguiente `conclude` → `correct = outcome ∈ {solved, solvedWithHints}`, `assisted = outcome === "solvedWithHints" && rung ≥ R2` o `rung ≥ R2`, `errorType = missClass`, `mode` desde el problem.
  - El `kc` sale de los args de la pregunta o del problem; si no hay, `kcId = "untagged:" + chat.id`.
- [ ] Tests (fixtures de mensajes construidos a mano): quiz correcta con kc → 1 obs; predict → 0; recall sin `record_grade` → 0; recall con grade y cita real → `quoteVerified:true`; cita inventada → `false`; problem+conclude `solvedWithHints` R3 → `assisted:true`; descartada → 0; sin kc → `untagged:`.
- [ ] Rojo → implementar → verde → commit `feat(learner): project graded attempts from chat records into observations`.

### Task 2: Estado derivado y agenda

**Files:** Create `src/core/learner/state.ts`; Test `tests/learner-state.test.ts`

**Interfaces — Produces:** `interface KcState { kcId; label; kind; level: 0|1|2|3|4; support: 0|1|2|3; attempts; correctUnassisted; lapses; lastSeen: number; nextDue: number|null; errors: Record<string, number>; delayedSessions: number; transfers: number }`; `interface LearnerState { kcs: KcState[]; calibration: { n; bias; brier } | null; due: KcState[]; firstAttemptUnassistedByWeek: Array<{ weekStart: number; rate: number; n: number }> }`; `deriveLearnerState(obs: Observation[], now: number, overrides?: LearnerOverrides): LearnerState`; `interface LearnerOverrides { resetAt?: number; kcs?: Record<string, { label?: string; kind?: KcKind }> }`.

Reglas (de la spec; todas H):
- **"Diferida":** primera observación del KC en otra sesión y ≥ `DELAY_MIN_HOURS` antes.
- **N1:** cualquier acierto sin ayuda.
- **N2:** aciertos diferidos sin ayuda en ≥ `N2_SESSIONS` sesiones distintas, separadas ≥ `DELAY_MIN_HOURS` entre sí.
- **N3:** N2 y ≥ `N3_TRANSFERS` aciertos sin ayuda con `mode` discrimination o composition.
- **N4:** N3 y ≥1 acierto sin ayuda en composition.
- **Lapso:** un fallo diferido con nivel ≥2 lo baja a 1, incrementa `lapses` y reinicia el conteo de sesiones diferidas.
- **Apoyo:** empieza en `SUPPORT_START`. Baja 1 (más ayuda) tras 2 fallos seguidos y sube 1 tras 2 aciertos sin ayuda seguidos. Rango 0–3.
- **Agenda:** intervalo = `FIRST_INTERVAL_DAYS × GROWTH^(sesiones diferidas exitosas)`, con tope `HORIZON_DAYS × MAX_INTERVAL_FRACTION`. Un fallo lo reinicia a 1 día. Si el último intento fue asistido, `nextDue = lastSeen + DELAY_MIN_HOURS`. Los `untagged` y los KC sin acierto no se agendan.
- **`due`:** KC con `nextDue ≤ now`, ordenados por `nextDue`.
- **Calibración:** solo observaciones con `confidence` y sin `dontKnow`. `bias = media(conf/100) − media(correct)`; `brier = media((conf/100 − correct)²)`. `null` si n < `CALIBRATION_MIN`.
- [ ] Tests: 3 sesiones diferidas → N2; 3 aciertos en una sola sesión → N1 (el dato de la auditoría: 68 % vs 26 %); lapso; asistido no sube; agenda 1→2,5→6,25 días con tope de 9; `resetAt`; override de label y kind; calibración null con n<20.
- [ ] Rojo → verde → commit `feat(learner): derive mastery levels, support and review schedule`.

### Task 3: Etiquetas `kc` y herramienta `record_grade`

**Files:** Modify `src/core/question-core.ts` (campo `kc` opcional en `quizInputBase` y `explainInputBase`), `src/core/practice-problems.ts` (`kc` en `practiceProblemInputSchema`); Create `src/agent/tools/record-grade.ts`; Modify `src/agent/tools.ts` (prober y teacher incluyen `record_grade`; no se puede desactivar), `src/core/pending.ts` solo si hace falta para que no cuente como pregunta; Test `tests/record-grade.test.ts`

**Interfaces — Produces:**
- Schema `kcField = Type.Optional(Type.Object({ id: Type.String(), label: Type.String(), kind: Type.Union([...5 literales]) }))`, con descripción: "Reuse an id from the learner record when this is the same skill."
- `recordGradeTool(ctx: { chatId: string; chatStore }): AgentTool`. Args: `{ questionId: string; verdict: "correct"|"partial"|"incorrect"; quote: string; assisted: boolean; errorType?: "slip"|"misconception"|"strategy"|"prerequisite"|"reading"|"unknown" }`.
  - `execute` valida que `questionId` sea un `recall`/`explain` **respondido** en el chat y no calificado antes. Si es así, devuelve `"Recorded."` y el bloque de estado del KC (el de la Task 4).
  - Si no, devuelve un error corregible.
  - No termina el turno.
- [ ] Tests: un id desconocido da error; una pregunta sin responder da error; un doble grade da error; el caso válido da ok; un quiz con `kc` pasa la validación del schema; los tests existentes de schemas siguen pasando.
- [ ] Commit `feat(learner): kc tags on graded questions and the record_grade tool`.

### Task 4: Servicio, bloque de contexto y doctrina

**Files:** Create `src/store/learner.ts` (lee y escribe `overrides.json` con atomic-write), `src/server/learner.ts`, `src/core/learner/context.ts`, `src/agent/prompts/shared/45-learner-record.md`; Modify `src/agent/prompt-segments.ts` (añadir `45-learner-record.md` a la allowlist de práctica), `src/agent/teacher-agent.ts` (`AgentBuildOptions.learnerContext?: string`, que se añade al final del system prompt con `---`), `src/server/chat-handler.ts` (`learnerContext: learnerContextFor(chatId)`); Test `tests/learner-context.test.ts`, `tests/learner-service.test.ts`

**Interfaces — Produces:**
- `learnerState(): LearnerState`: escanea `chatStore.listChats()` y lee cada chat. La caché se guarda por `id+updatedAt`.
- `learnerContextFor(chatId: string): string`: **congelado en memoria por chat** la primera vez que se pide en el proceso. Así el system prompt no cambia dentro de la sesión y no rompe el caché del proveedor.
- `renderLearnerContext(state: LearnerState, now: number): string`. Encabezado `## Learner record (computed by the app — do not contradict it)`. Hasta `WARMUP_MAX` KC vencidos con la instrucción de abrir con recuerdo con pista. Hasta `CONTEXT_MAX_KCS` KC por `lastSeen` descendente, en el formato `id · label · kind · N2 · support S1 · errors: misconception×2`. Calibración si existe. Si no hay datos: "No record yet."
- La doctrina de `45-learner-record.md`:
  - etiquetar cada pregunta calificada y cada problema con `kc`, reutilizando los ids;
  - llamar a `record_grade` justo después de leer cada respuesta de `recall`/`explain`, antes de responder;
  - usar el nivel y el apoyo de los KC (N≥2 → no reenseñar; S0–S1 → ejemplo resuelto);
  - abrir con los vencidos;
  - nunca anunciar niveles como juicio sobre la persona.
- [ ] Tests: el render con estado vacío, con vencidos y con truncado a 40; el congelado (dos llamadas devuelven lo mismo aunque cambie el estado); la caché invalida por `updatedAt`; la composición de práctica incluye `45-learner-record`.
- [ ] Commit `feat(learner): learner record service, context block and doctrine`.

### Task 5: API, panel "Progreso" y botón de repaso

**Files:** Create `app/api/learner/route.ts` (GET estado + `?export=1`), `app/api/learner/overrides/route.ts` (PUT parcial: `resetAt`, `kcs[id]`), `app/progress/page.tsx`, `components/progress-view.tsx`; Modify la navegación lateral para enlazar "Progreso" (siguiendo cómo se enlaza el grafo); Test `tests/learner-routes.test.ts`, `tests/progress-view.test.tsx`
- El panel muestra:
  - conteo por nivel ("Visto / Entendido hoy / Retenido / Transferido cerca / lejos");
  - "Retenidos X de Y vistos";
  - la calibración en forma de "Dices 80 %, aciertas 55 %", solo si no es null;
  - la tendencia semanal de primeros intentos sin ayuda;
  - la lista de pendientes;
  - una tabla de KC con label y kind editables y un "Reiniciar registro" con confirmación.
- **Botón "Repasar (n)":** crea una sesión de práctica con el texto semilla `Review session. Due skills: <label (id)>…` usando el mismo endpoint de creación de chats que usa la práctica libre.
- Textos de la UI en español.
- [ ] Tests: las rutas devuelven el estado y aplican overrides con validación (kind inválido → 400); el panel renderiza vacío y con datos sin rachas (comprobar que no aparece "racha"/"streak").
- [ ] Commit `feat(learner): progress panel, review sessions and learner API`.

### Task 6: Sesión "sin red"

**Files:** Modify el tipo `ChatRecord` (`noNet?: boolean`), la creación de chats de práctica (aceptar `noNet`), `src/server/side-chat.ts` (rechazar con 409 y el mensaje "Sesión sin red: el chat lateral está desactivado" si el chat tiene `noNet`), el composer de práctica (casilla "Sin red" al crear); Create `src/agent/prompts/practice/20-no-net.md` (aplica solo si el contexto lo indica: no dar pistas, no comentar intentos parciales, verificación al concluir; doctrina condicionada mediante una línea de contexto inyectada por `learnerContext` cuando `noNet`). `observationsFromChat` marca `noNet`. Test `tests/no-net.test.ts`
- [ ] Tests: el side chat rechaza en `noNet`; las observaciones llevan `noNet:true`; un chat sin la marca no cambia.
- [ ] Commit `feat(practice): no-net sessions`.
