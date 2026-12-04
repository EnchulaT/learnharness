# Motor de aprendizaje LH2 — diseño

Fecha: 2026-12-04 · Rama: `lh2` (fork propio; `upstream` = amosblomqvist/learnharness)

Fuentes: `../investigación/informes/` (7 ramas + auditoría con evidencia primaria). Este documento traduce la síntesis auditada a cambios concretos en este código. Todo umbral marcado **(H)** es heurística de ingeniería, no evidencia: vive en una constante o en un ajuste para poder cambiarlo.

## Intención

LearnHarness mide bien dentro de una sesión, pero no sabe si alguien aprendió. El fork convierte "aprendido" en algo medible (recuperación sin ayuda, diferida, en varias sesiones; transferencia aparte), recuerda al alumno entre sesiones, y adapta el apoyo y el método al tipo de contenido. Debe funcionar con cualquier modelo: **el modelo propone, el código decide y registra.**

## Metas, no-metas, anti-metas

- **Metas:** doctrina corregida (Fase 0); registro de intentos y modelo del alumno persistente (Fase 1); agenda de repasos, panel de progreso y sesión "sin red" (Fase 2); política de adaptación determinista, playbooks por tipo de contenido y formato DOMC (Fase 3).
- **No-metas:** detectar emociones a partir del texto; un puntaje global de "atención" o "capacidad"; modelos profundos de knowledge tracing; detectar el uso de IA externa.
- **Anti-metas:** rachas, XP o minutos como logro; bloquear pistas con temporizador; bloquear el pegado de texto; optimizar comodidad o permanencia; adaptar a "estilos de aprendizaje".

## Restricciones

- Los datos son locales y en JSON bajo `LH_DATA_DIR`, igual que el resto (`src/store/`). El alumno puede verlos, exportarlos y borrarlos.
- Se respetan las capas de `eslint.config.mjs`: la lógica pura vive en `src/core/learner/`, el IO en `src/store/learner.ts` y el cableado en `src/server/`.
- Los prompts siguen siendo segmentos Markdown (`src/agent/prompts/`) que se pueden sobrescribir.
- Los 463 tests existentes deben seguir pasando. Cada pieza nueva lleva sus propios tests.

## Enfoques considerados

1. **Todo como plugin.** Es lo más aislado, pero el plugin no ve las respuestas nativas de quiz/recall, no puede inyectar contexto en el teacher y la síntesis pide expresamente que los plugins no escriban niveles de dominio. Descartado.
2. **Solo doctrina (prompts).** Es barato, pero el estado vive en el modelo y no se puede medir. No sirve más allá de la Fase 0.
3. **Núcleo determinista en core + doctrina + un plugin para DOMC.** ← **Elegido.** El registro, el modelo y la agenda viven en el núcleo; los agentes reciben un bloque de estado y una recomendación, y proponen notas mediante una herramienta. DOMC es un tipo de pregunta, y la API de plugins ya contempla tipos de pregunta.

## Fase 0 — Doctrina y validador

| # | Cambio | Archivos |
|---|---|---|
| 0.1 | Eliminar "se siente obviamente cierto" como condición de término. La sesión cierra con 2 recuperaciones mezcladas (primero la confianza, después el resultado) y deja claro que "aprendido" se confirma en sesiones posteriores | `system-prompt.md`, `teacher/05-method.md`, `teacher/20-teaching.md`, `docs/teaching-methodology.md` |
| 0.2 | Presupuesto de texto (H): unidades de ~90 palabras, párrafos de ≤3 líneas, y cada unidad termina en una acción del alumno. Primero el ejemplo concreto y después el nombre; primero el veredicto y después la explicación | `teacher/20`, `shared/40-formatting.md`, `shared/10-voice.md` |
| 0.3 | Método según el tipo de contenido: derivar solo lo que tiene un porqué. Los hechos y convenciones se afirman y se recuperan. Los procedimientos siguen la secuencia ejemplo resuelto → completar pasos → problema. Las predicciones van solo en pasos conceptuales | `teacher/05`, `teacher/28-predictions.md` |
| 0.4 | Frecuencia de verificación según lo demostrado: al principio en cada paso; cada 2–3 pasos tras 2 aciertos sin ayuda (H). Ante la duda, más apoyo | `teacher/20` |
| 0.5 | Recuerdo con pista por defecto: una pregunta corta con contexto suficiente. La opción múltiple solo se usa para diagnosticar un error concreto | `teacher/30`, `shared/20`, `prober/10` |
| 0.6 | Intento antes de pista: en el side chat y en las verificaciones, la primera pista requiere un intento o un "no sé", sin temporizador | `side-chat/00-base.md`, `shared/20` |
| 0.7 | Validador de pistas en la opción múltiple. Rechaza el ítem si la correcta mide más de 1,25× la mediana de las demás o si es la única más larga por un margen claro (H); si alguna opción es "todas/ninguna de las anteriores"; si la correcta repite palabras del enunciado claramente más que las demás (H). El error vuelve al modelo y este regenera | `src/core/question-core.ts` (`quizProblems`) + tests |

## Fase 1 — Registro y modelo del alumno

### Unidad de medida: KC (componente de conocimiento)

El agente etiqueta cada pregunta calificada (`quiz`/`probe`/`recall`/`explain`) y cada `problem` con un campo opcional `kc: { id, label, kind }`:
- `id` es un slug estable.
- `kind` ∈ `recall | recognize_when | execute | explain | compose`.
- El agente puede reutilizar KC existentes, porque recibe la lista en su contexto.

El registro hace un upsert por `id` y no se borra nada. Si el agente no etiqueta, la observación se guarda bajo un KC `untagged:<sessionId>`, que no cuenta para niveles.

### Observaciones (registro de solo-añadir)

Se guardan en `<data>/learner/observations.jsonl`. Cada línea registra: `ts, sessionId, sessionKind, kcId, source (quiz|recall|explain|problem|probe), evidence (immediate|delayed|transfer), correct (true|false|null), partial, confidence?, dontKnow, assisted, hints, errorType?, errorId?, grader (deterministic|model|self), quoteVerified?`.

- **Opción múltiple:** la corrección es determinista y ya existe en `question-core`. La observación se escribe en el servidor al aceptar la respuesta.
- **Respuesta abierta (recall/explain) y práctica:** la nota la propone el agente con una herramienta nueva, `record_grade`, que recibe el veredicto, el tipo de error y una cita literal del alumno que justifique el veredicto. El código comprueba que la cita existe en la respuesta. Si no existe, la observación queda como `quoteVerified:false` y no cuenta para subir de nivel. El `conclude` de práctica también emite una observación (`hints` sale del ladder; `assisted` si se usó R3+ (H)).
- **Evidencia:** `delayed` si el KC tuvo su primera observación en otra sesión hace ≥20 h (H). `transfer` si viene de práctica o el agente la marca como transferencia, el KC ya estaba en N2+ y el enunciado no nombraba la idea.

### Estado derivado (función pura, recalculable desde el registro)

Por KC se calcula:
- **Nivel N0–N4:**
  - N1: un acierto sin ayuda en sesión.
  - N2: un acierto sin ayuda y diferido en cada una de ≥3 sesiones distintas, separadas ≥20 h (auditoría: recuperación sucesiva).
  - N3: 2 aciertos de transferencia sin ayuda.
  - N4: 1 acierto en transferencia lejana o composición.
  - Un fallo diferido en N2+ baja el KC a N1.
- **Apoyo S0–S3 (H):** baja tras 2 fallos y sube tras 2 aciertos sin ayuda. Arranca en S1 y, ante la duda, se queda con más apoyo.
- **Calibración:** Brier y sesgo sobre las observaciones con confianza. Se muestra solo con ≥20 juicios.
- **Errores:** conteo por `errorId`.
- **Último y próximo repaso:** vienen de la Fase 2.

Que la respuesta sea "éxito asistido" no anula el historial: no sube nivel, pero agenda una re-prueba en la próxima sesión.

### Contexto para los agentes

Al construir cada turno del prober, el teacher y la práctica se añade un bloque compacto `learner-state`:
- los KC relevantes (los de la sesión y los vencidos), con nivel, apoyo, errores frecuentes y calibración;
- la lista de KC conocidos, para que el agente los reutilice.

Es el mecanismo con el que "LH te conoce" entre sesiones. Tiene un presupuesto de tokens fijo (H: ≤40 KC).

### Privacidad

Rutas `GET /api/learner` (estado), `GET /api/learner/export` (registro completo) y `DELETE /api/learner` (borrar todo). Todo queda en local.

## Fase 2 — Agenda, panel, sin red

- **Agenda:** intervalos crecientes por KC ligados a un horizonte de retención (ajuste `learner.retentionHorizonDays`, por defecto 30). El primer intervalo es de 1 día y luego crece ×2,5 (H), con tope ≈ 0,3 × horizonte (Cepeda). Un fallo reinicia a 1 día; un éxito asistido agenda la re-prueba en la siguiente sesión.
- **Calentamiento:** al empezar una sesión de enseñanza, la doctrina abre con ≤3 recuperaciones de KC vencidos, en recuerdo con pista. El resto se reparte, sin contador en rojo.
- **Sesión de repaso:** un botón "Repasar (n)" crea una sesión de práctica sembrada con los KC vencidos. Reutiliza el arranque libre que ya tiene la práctica.
- **Panel "Progreso"** (vista nueva), con los KC por nivel:
  - retenidos (N2+) y utilizables (N3+) sobre el total visto;
  - la calibración en forma de "dices 80 %, aciertas 55 %";
  - la tendencia de primeros intentos sin ayuda;
  - la lista de repasos pendientes.

  No hay rachas, puntos ni minutos.
- **Sesión "sin red":** una práctica con un indicador `noNet`. No tiene pistas ni side chat, y la verificación se ve al final. La primera vez que se usa sirve como línea base. Las observaciones llevan `noNet:true`.

## Fase 3 — Política, playbooks, DOMC

- **Política determinista:** una función pura que, a partir del estado y de los eventos de la sesión (fallos seguidos, respuestas muy rápidas, "no sé", errores con confianza ≥75, vencidos…), produce **una** recomendación con su regla aplicada. Usa la tabla ordenada de la síntesis (§6), con umbrales (H). La recomendación se inyecta en el bloque `learner-state`; el agente la sigue o explica por qué no.
- **Playbooks:** P1 conceptual, P2 procedimental/código, P3 hechos, P4 idiomas, P5 transferencia, P6 interpretativo y P7 motor/perceptivo. Viven en un segmento de doctrina nuevo (`teacher/07-playbooks.md`). El playbook se elige por el `kind` del KC y una clasificación que el agente propone; el usuario puede corregirla desde el panel. Para P3, la doctrina sugiere las flashcards (plugin con FSRS que ya existe).
- **DOMC (opción múltiple secuencial):** un tipo de pregunta en el plugin del núcleo `domc`. Las opciones aparecen de una en una y el alumno responde sí o no a cada una; la pregunta termina al aceptar la correcta o al rechazarla. Se activa con el ajuste `learner.multipleChoiceFormat = "domc"`. La calificación es determinista.
- **Prueba de capacidad del modelo:** un script/ruta que califica 12 respuestas con nota conocida (matemáticas y conceptos, en español) y genera 3 ítems que pasan por el validador. Si el acuerdo es menor de 0,6 (H), `record_grade` de ese modelo se marca como `low-trust` y sus notas abiertas no suben nivel.

## Decisiones tomadas por mí (para revisar)

- La lógica del alumno va en el núcleo, no en un plugin (ver Enfoques).
- Los KC los propone el agente con un slug. No hay matriz Q revisada por humanos en la v1: el panel permite renombrar y cambiar el `kind`.
- **Fuera de alcance, con motivo:**
  - A/B locales: un usuario no tiene potencia estadística (lo dicen la síntesis y la auditoría).
  - Elo/PFA: no hay evidencia de que superen a los conteos con un solo usuario.
  - Banco formal de variantes reservadas: la práctica ya exige superficies nuevas en las re-pruebas.
  - Votación de 3 muestras del calificador: triplica el costo. Se reemplaza por la cita verificada y la prueba de capacidad.
  - Programa por etapas de lectura y escritura: la auditoría no encontró evidencia de intervenciones. Se queda como doctrina en el modo "sin red" (bloques más largos de forma gradual), sin prometer nada.
- Los umbrales (H) son constantes en `src/core/learner/params.ts`.

## Lo que queda al implementador

Nombres internos, la forma exacta de los componentes UI del panel siguiendo los existentes y la redacción final de los segmentos de doctrina (en inglés, como el resto de los prompts).
