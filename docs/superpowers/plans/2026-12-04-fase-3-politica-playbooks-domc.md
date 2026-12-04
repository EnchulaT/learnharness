# Fase 3 — Política, playbooks, DOMC, prueba de capacidad — plan

> Ejecución inline (superpowers:executing-plans). Pasos en orden TDD.

**Goal:** una recomendación determinista por turno, doctrina de playbooks por tipo de contenido, el formato DOMC como plugin del núcleo y una prueba de capacidad del calificador.

**Spec:** `docs/superpowers/specs/2026-12-04-motor-de-aprendizaje-design.md` §Fase 3. Fuentes: informe 4 (tabla de señales), informe 7 §4.3 (política de feedback), informe 3 §3.1–3.2 (clasificador y playbooks).

## Global Constraints
- Umbrales (H) como constantes en `src/core/learner/params.ts`.
- Doctrina en inglés; UI en español; sin rachas/puntos.
- La recomendación no rompe el caché: no entra al system prompt (que está congelado); se añade como texto al último mensaje de la petición, sin persistirse.

## Review Focus
- Sesión sin observaciones y sin vencidos → sin recomendación (null), no texto vacío.
- Varias reglas aplicables a la vez → gana la primera en el orden de la tabla.
- Peticiones encadenadas dentro de un turno → la nota va siempre en el mismo mensaje (prefijo estable).
- Plugin DOMC desactivado → ningún cambio en las preguntas nativas.
- Modelo marcado low-trust → sus notas abiertas no suben nivel, pero las de quiz sí.

### Task 1: Política (`src/core/learner/policy.ts`)
- Produces: `recommend(state: LearnerState, session: Observation[], now: number): Recommendation | null`, `Recommendation = { rule: PolicyRule; action: string }`, `renderRecommendation(r): string`.
- Orden (primera que aplica): R1 error con confianza ≥ HIGH_CONFIDENCE(75); R2 sobrecarga: OVERLOAD_RUN(2) fallos/"no sé" seguidos en la sesión; R3 acierto con confianza < LOW_CONFIDENCE(50); R4 apertura con vencidos (sesión sin observaciones y `due` no vacío, máx. 3 nombrados); R5 desvanecer: FADE_RUN(3) éxitos sin ayuda seguidos.
- Tests `tests/learner-policy.test.ts`: cada regla, precedencia R1>R2, null sin señales.

### Task 2: Inyección por turno
- `AgentBuildOptions.turnNote?: string`; en `prepareRequest` se añade un bloque de texto (clonado) al último mensaje de la primera petición, y al mismo índice en las siguientes.
- `learner.turnNoteFor(chatId)` en `src/server/learner.ts`; chat-handler lo pasa. Doctrina en `shared/45-learner-record.md`.
- Tests: servicio (nota con R4 cuando hay vencidos) y teacher-agent (la petición lleva la nota; el record no).

### Task 3: Playbooks
- `teacher/07-playbooks.md` (P1–P7, clasificador de 6 preguntas, P3 → flashcards). `kind` → playbook sugerido en el bloque del alumno. Practice recibe un resumen en `practice/15-playbooks.md`.
- Tests: prompt-overrides (lista de segmentos), learner-context (pista de playbook).

### Task 4: Plugin `domc`
- `plugins/domc` (backend: registerQuestionType con `teach`+`probe`, gradeAnswer determinista; main: renderer de opciones una a una sí/no). Registrado en `core-plugins.json`. Las observaciones leen el `correct` de la calificación del plugin.
- Tests del plugin (gradeAnswer) y de observaciones.

### Task 5: Prueba de capacidad
- `src/core/learner/capability.ts`: `cohenKappa`, fixture de 12 respuestas calificadas (es). Script `scripts/grader-capability.ts` llama al modelo fuerte, escribe `<data>/learner/grader-trust.json`. Observaciones de `record_grade` llevan `grader` (provider/id del mensaje); `isUnaidedSuccess` exige grader no low-trust.
- Tests: kappa, low-trust no sube nivel.
