# Fase 0 — Doctrina y validador · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corregir la doctrina del teacher, el prober y el side chat según la investigación auditada, y rechazar en código los ítems de opción múltiple que filtran la respuesta.

**Architecture:** Cambios en segmentos Markdown de `src/agent/prompts/` (en inglés, el idioma de los prompts) y una regla nueva dentro de `quizInputProblems` (`src/core/question-core.ts`), que ya devuelve los errores al modelo para que regenere.

**Tech Stack:** TypeScript, node:test vía tsx.

**Spec:** `docs/superpowers/specs/2026-12-04-motor-de-aprendizaje-design.md` (§Fase 0)

## Global Constraints

- Umbrales (H) como constantes con nombre, no números sueltos.
- Los prompts siguen siendo segmentos `NN-name.md`; no se renombran ni se crean archivos fuera de esa convención.
- Los fallos de tests que ya existían antes (línea base en el scratchpad `test0.log`) no cuentan como regresión. Ningún test nuevo puede fallar.

## Review Focus

- Las respuestas numéricas cortas (`$2$` contra `$-12$`) no deben dispararse por longitud: se exige una diferencia absoluta mínima.
- Las preguntas de selección múltiple (`multiSelect`) no deben pasar por la regla de "la correcta es la más larga".
- Las etiquetas con LaTeX se miden por su longitud visible aproximada, quitando `$` y las barras de comandos.
- "All of the above", "none of the above", "todas las anteriores" y "ninguna de las anteriores" se detectan sin importar mayúsculas ni el punto final.
- Los quiz de los tests existentes que hoy son válidos pero violan la regla nueva se corrigen en el fixture, no relajando la regla.

---

### Task 1: Validador de pistas en opción múltiple

**Files:**
- Modify: `src/core/question-core.ts` (`quizInputProblems` y helpers nuevos junto a ella)
- Test: `tests/question-core.test.ts`

**Interfaces:**
- Produces: `quizCueProblems(input: { question?: string; options: Array<{label:string; value?:string}>; correctAnswer: string|string[]; multiSelect?: boolean }): string[]` (exportada). `quizInputProblems` la llama cuando no hay problemas estructurales.
- Constantes exportadas: `CUE_LENGTH_RATIO = 1.25`, `CUE_LENGTH_MIN_DIFF = 12`, `CUE_STEM_OVERLAP_MARGIN = 2`.

- [ ] **Step 1: Tests que fallan** en `describe("quizCueProblems")`:
  - correcta de 60 caracteres frente a tres de ~20 → 1 problema que contiene `"longest"`.
  - mismas longitudes aproximadas → `[]`.
  - `$2$` frente a `$-12$`, `$4$`, `$0$` → `[]` (diferencia < 12).
  - `multiSelect: true` con la correcta larga → no aparece el problema de longitud.
  - opción `"All of the above"` u opción `"Ninguna de las anteriores."` → problema que contiene `"of the above"`.
  - la correcta comparte 4 palabras de ≥4 letras con el enunciado y las demás 0 → problema que contiene `"stem"`.
  - `quizInputProblems` con la correcta larga → incluye el problema de longitud.
- [ ] **Step 2:** `NODE_ENV=test npx tsx --test tests/question-core.test.ts` → FAIL (`quizCueProblems` no existe).
- [ ] **Step 3: Implementar.**
  - `visibleLength(label)` quita `$` y `\comando`, y colapsa espacios.
  - Regla de longitud: solo con single-select y ≥2 opciones. La correcta debe ser estrictamente la más larga, `len > ratio × mediana(otras)` y `len − max(otras) ≥ MIN_DIFF`.
  - Regla "of the above": regex sobre cualquier opción, en inglés y español.
  - Regla del enunciado: tokens en minúscula de ≥4 letras. Problema si `overlap(correcta) ≥ 3` y `overlap(correcta) ≥ max(overlap(otras)) + MARGIN`.
  - Mensajes en inglés, y cada uno termina con "Regenerate the options so no surface feature identifies the answer."
- [ ] **Step 4:** el mismo comando → PASS.
- [ ] **Step 5:** `NODE_ENV=test npx tsx --test tests/question-tools.test.ts tests/tool-heal.test.ts tests/tool-parts.test.ts` → corregir los fixtures que ahora violen la regla (igualar longitudes) → PASS.
- [ ] **Step 6:** commit `feat(questions): reject multiple-choice items whose surface cues leak the answer`.

### Task 2: Doctrina del teacher (0.1–0.5)

**Files:**
- Modify: `src/agent/system-prompt.md`, `src/agent/prompts/teacher/05-method.md`, `teacher/20-teaching.md`, `teacher/28-predictions.md`, `teacher/30-question-principles.md`, `shared/20-question-tools.md`, `shared/40-formatting.md`, `shared/10-voice.md`, `prober/10-probe-doctrine.md`, `docs/teaching-methodology.md`

Contenido exigido (redacción del implementador; mantener la voz seca existente):
- [ ] **Step 1:** `system-prompt.md` y `05-method.md`: la meta es la recuperación sin ayuda, diferida y transferible, no "que se sienta obviamente cierto" (citar el hallazgo: sensación y aprendizaje real divergen). Añadir una sección **"Match the method to the content"**: derivar solo lo que tiene un porqué; afirmar y luego recuperar hechos y convenciones; en procedimientos, ejemplo resuelto → completar pasos → problema; ante la duda, más apoyo.
- [ ] **Step 2:** `20-teaching.md`: unidad ≤~90 palabras y párrafos de ≤3 líneas (H), cada unidad termina en una acción del alumno, primero el ejemplo y luego el nombre. Frecuencia de verificación: en cada paso hasta 2 aciertos sin ayuda en esa línea, luego cada 2–3 pasos, y volver a cada paso tras un fallo. **Cierre de sesión:** 2 recuperaciones mezcladas de lo de hoy, primero la confianza; decir que "aprendido" se confirma en sesiones posteriores. Eliminar "if a step needs three paragraphs and a demo…" y sustituirlo por "partir el paso en unidades".
- [ ] **Step 3:** `28-predictions.md`: hacer predicciones solo en pasos conceptuales (con un porqué) cuando el alumno tiene la base. Nunca antes de un procedimiento nuevo ni con un novato sin prerrequisitos.
- [ ] **Step 4:** `30-question-principles.md`, `shared/20-question-tools.md` y `prober/10`: preferir el recuerdo con pista (pregunta corta con el contexto justo) para comprobar. La opción múltiple solo cuando cada distractor diagnostica un error nombrable. Mencionar que el validador rechaza las pistas de longitud, de "of the above" y de solapamiento con el enunciado. Intento antes de pista: una pista solo tras un intento o un "no sé".
- [ ] **Step 5:** `40-formatting.md`: cambiar "default is a structured document" por "default is the shortest unit that does the job". Mantener las herramientas (LaTeX, mermaid, callouts). `10-voice.md`: veredicto primero; sin rellenos.
- [ ] **Step 6:** `docs/teaching-methodology.md`: añadir al inicio la sección "LH2 amendments (2026-12-04)" con los cambios y sus fuentes. No reescribir la teoría original.
- [ ] **Step 7:** `NODE_ENV=test npx tsx --test tests/prompt-overrides.test.ts` y `grep -rn "obviously true" src/agent` → solo quedan menciones que la niegan explícitamente. Commit `docs(doctrine): LH2 phase 0 teaching doctrine`.

### Task 3: Side chat — intento antes de pista (0.6)

**Files:**
- Modify: `src/agent/prompts/side-chat/00-base.md`
- [ ] **Step 1:** Si el alumno pide la respuesta de una verificación o un problema abierto (el helper ve las preguntas abiertas sin la clave): pedir un intento de una línea o un "no sé". Luego dar la pista más gruesa que desbloquee, una por petición. Nunca la solución completa mientras la pregunta siga abierta.
- [ ] **Step 2:** `NODE_ENV=test npx tsx --test tests/side-chat*.test.ts` → PASS. Commit `docs(side-chat): attempt before hint`.
