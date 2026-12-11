# Camino propio: tareas, transferencia, cuaderno de preguntas y límite de tiempo — diseño

Fecha: 2026-12-10 · Rama: `lh2` · Sigue a `2026-12-04-motor-de-aprendizaje-design.md` (Fases 0–3, implementadas).

Fuentes: los informes de `../investigación/informes/` (sobre todo el 6, lectura y escritura, y la síntesis auditada), la investigación del usuario "¿Hasta qué punto una buena calificación permite establecer que un estudiante realmente aprendió y puede transferir ese conocimiento?" (Salmerón 2013: la transferencia no es espontánea, requiere actividades diseñadas para ella) y los materiales de clase de Vida Universitaria (`../Vida universitaria documentos/`: criterios de resumen y reseña, fichas de lectura, CRAAP, búsqueda estratégica, coevaluación). Todo umbral marcado **(H)** es heurística, no evidencia: vive en `src/core/learner/params.ts` o en un ajuste.

## Intención

El usuario lo dijo así: LearnHarness debe ser **un centro de aprendizaje que muestra hacia dónde abrir el camino; el camino lo construye él** —lo camina, le echa grava, lo prepara, lo redirige—. La IA no debe fabricar un camino artificial donde él crea que aprendió sin haber hecho nada, ni servir la información "en bandeja de plata".

De ahí salen cuatro partes:

1. **Tareas de lectura e investigación.** La IA encarga qué buscar; el alumno busca la fuente, la evalúa con CRAAP, produce un texto (resumen, ficha, reseña, aplicación a otro contexto), lo entrega, recibe preguntas para mejorar y lo reescribe al día siguiente.
2. **Transferencia como eje.** Usar lo aprendido en contextos nuevos es la prueba que una nota no da (conclusión de su investigación). Hoy solo la práctica puede producir evidencia de transferencia (N3/N4) y casi nunca ocurre.
3. **Cuaderno de preguntas abiertas con recordatorios.** La curiosidad no se fabrica, pero se cuida: las dudas del alumno se guardan, orientan las próximas tareas y vuelven cuando toca ("¿ya puedes responder esto?").
4. **Límite de tiempo opcional.** LearnHarness suelta mucho texto y en sesiones largas le da dolor de cabeza. Máximo 1 h seguida, al menos 1 h de descanso, máximo 3 h al día, con aviso 5 min antes y cierre suave.

## Metas, no-metas, anti-metas

- **Metas:** las cuatro partes de arriba, con estado en código (el modelo propone, el código decide y registra), evidencia de las tareas en los KC y recordatorios confiables entre sesiones.
- **No-metas:** voz o audio directo al modelo (idea para otro momento: pausas, dudas, tono como información); que la IA busque fuentes en internet por el alumno; hoja imprimible (imprimir es asunto personal del usuario); implementarlo como plugin.
- **Anti-metas:**
  - Que la IA entregue la fuente, un enlace, un resumen de la fuente o el texto corregido. Eso es el camino artificial.
  - Notas numéricas en las tareas como objetivo. La revisión son criterios cumplidos o no y preguntas, no un puntaje (la investigación del usuario: la nota no certifica aprendizaje).
  - El tiempo como logro: rachas, "minutos estudiados", contadores. El tiempo solo es un límite.
  - Montañas de pendientes que generan culpa: tareas y recordatorios tienen tope.

## Restricciones

- Las del spec anterior siguen: datos locales en JSON bajo `LH_DATA_DIR`, capas de `eslint.config.mjs` (lógica pura en `src/core/learner/`, IO en `src/store/`, cableado en `src/server/`), prompts como segmentos Markdown sobrescribibles y en inglés, cada pieza con tests, los tests existentes siguen pasando.
- `GET /api/learner?export=1` y `DELETE /api/learner` deben incluir y borrar también tareas, preguntas y el estado del límite.
- El material de la Universidad de los Andes (plan de texto) tiene licencia CC BY-NC-ND: no se copia en los prompts. Los criterios se redactan con palabras propias y se cita la fuente.

## Enfoques considerados

1. **En el núcleo, como el motor del alumno.** ← **Elegido por el usuario.** Registros locales en `src/core/learner/` + herramientas para que la IA proponga + el servidor hace cumplir el límite. Sigue "el modelo propone, el código decide" y mide de verdad. Es lo que más código lleva.
2. **Tareas y cuaderno como plugin.** Aislado, pero un plugin no inyecta contexto en el teacher ni escribe en los KC, y la síntesis pide que los plugins no toquen niveles de dominio. Las tareas no contarían como evidencia. Descartado.
3. **Solo doctrina + límite de tiempo en código.** Barato, pero las tareas y preguntas vivirían en la memoria del modelo: sin recordatorios confiables ni registro. Descartado.

Orden de construcción (acordado): **1. límite de tiempo → 2. transferencia → 3. cuaderno de preguntas → 4. tareas.**

---

## Parte 1 — Límite de tiempo

**Lo que decidió el usuario:** opcional; bloques de máximo 60 min; al menos 60 min de descanso entre bloques; máximo 180 min al día; aviso 5 min antes; luego para (cierre suave). Solo cuenta el tiempo en la app; leer y escribir tareas fuera no cuenta.

**Ajuste** `learner.timeLimit` (nuevo grupo `learner` en settings, validado en `settings-body.ts`):
`{ enabled: false, blockMinutes: 60, breakMinutes: 60, dailyMinutes: 180, warnMinutes: 5 }`. Apagado por defecto. Se edita en Settings.

**Tiempo activo (función pura, sin archivo nuevo).** Se deriva de las marcas de tiempo de los mensajes ya guardados en todas las sesiones (enseñanza y práctica) y de los mensajes del side chat. Entre dos eventos consecutivos se cuenta el intervalo solo si es menor que `IDLE_GAP_MINUTES` **(H: 5)**; si no, se cuenta un mínimo fijo `EVENT_MINUTES` **(H: 1)** por evento aislado. Un **bloque** es una racha de tiempo activo cuyas pausas internas son menores que `breakMinutes`. El **día** corta a las `DAY_START_HOUR` **(H: 4:00)** hora local, para que una sesión de medianoche cuente en el día en que empezó.

`timeBudget(events, now, settings) → { state, blockUsed, dayUsed, resumesAt? }` con `state ∈ open | warning | closing | resting | dayDone`:
- `warning`: el bloque llega a `blockMinutes − warnMinutes`.
- `closing`: el bloque llega a `blockMinutes` o el día a `dailyMinutes`, y hay un ítem pendiente (pregunta o problema sin responder) o falta el turno de cierre.
- `resting`: bloque cerrado; `resumesAt = fin del bloque + breakMinutes`.
- `dayDone`: se llegó al máximo diario; `resumesAt` = próximo corte de día.

**Cumplimiento (servidor, no prompt).**
- `chat-handler` (admisión del turno), la ruta del side chat y `POST /api/chats` rechazan entrada nueva en `resting`/`dayDone` con **423** y `{ resumesAt }`. Los trabajos en segundo plano ya admitidos (investigación, PDF, extracción) terminan normalmente.
- **Cierre suave:** en `closing` solo se admiten (a) la respuesta al ítem pendiente y (b) el turno de cierre. Gracia máxima `CLOSE_GRACE_MINUTES` **(H: 10)**; pasada la gracia, `resting` igual.
- **Nota de turno** (mismo mecanismo que la recomendación de política, `prepareRequest`): en `warning` → "quedan ~5 min: termina el ítem actual, no abras material nuevo"; en `closing` → "cierra: pide al alumno un resumen de dos líneas con sus palabras, sin preguntas nuevas".

**UI.**
- En `warning`: aviso dentro de la app y notificación del sistema (API de Notification del navegador/Electron, pidiendo permiso la primera vez; si se niega, solo el aviso en la app).
- En `resting`/`dayDone`: pantalla de descanso con la hora a la que se puede volver. Sin cuenta regresiva grande ni totales de minutos. El panel de Progreso **no** muestra minutos.
- `GET /api/learner/time` devuelve el `timeBudget` actual para la UI.

**Decisión mía (revisar):** el ajuste se puede apagar en cualquier momento, también durante un descanso. Es una herramienta opcional del usuario y bloquear su propio ajuste sería la clase de fricción que el spec descarta.

## Parte 2 — Transferencia

**Hoy:** N3 = 2 aciertos de transferencia sin ayuda; N4 = 1 en transferencia lejana o composición. Solo cuentan los `problem` de práctica con `mode` `discrimination`/`composition`. El panel ya muestra "retenidos (N2+)" y "utilizables (N3+)".

**Cambios.**
- **Evidencia de transferencia también en enseñanza.** Las herramientas calificadas (`quiz`, `recall`, `explain`, `probe`) y `record_grade` aceptan un campo opcional `transfer: "near" | "far"`. El código lo acepta como transferencia solo si (a) el KC ya estaba en N2+ en el momento del intento y (b) el enunciado no nombra la idea: ninguna palabra significativa del `label` del KC (≥4 letras, sin palabras vacías) aparece en el enunciado **(H)**. Si falla alguna, la observación se guarda como intento normal (sin error para el modelo, para no inducir trampas).
- **Política.** Nueva regla en la tabla de `policy.ts`: si un KC de la sesión está en N2+ y tiene 0 intentos de transferencia, recomendar un ítem en un contexto nuevo que no nombre el principio (o una tarea de transferencia, Parte 4).
- **Doctrina** (segmento nuevo o ampliación de `shared/45-learner-record.md`): con KC en N2+, preferir ítems en contexto nuevo sin nombrar la idea; vincular con otras materias que el alumno estudia (los KC de otras sesiones están en el bloque `learner-state`).
- **Panel.** Por KC, una marca distinta para "retenido" y para "lo usas en otros contextos"; nunca un puntaje combinado.

## Parte 3 — Cuaderno de preguntas abiertas

**Registro** `<data>/learner/questions.json` (lo escribe el alumno o la IA; no se proyecta de los chats porque nace también del panel):
`{ id, text, createdAt, origin: "learner" | "agent" | "task", sessionId?, taskId?, kcIds?, status: "open" | "answered" | "dropped", revisitAt?, answeredAt?, answerNote? }`.

**Cómo entran.**
- El alumno: desde el panel ("Anotar pregunta") o en una sesión pidiéndolo; el agente la guarda con sus palabras textuales.
- La IA: herramienta `note_question` (enseñanza, práctica, side chat no) para dudas del alumno que quedan abiertas o que le corresponde investigar a él. `origin: "agent"`; el texto debe citar o parafrasear lo que dijo el alumno.
- Las tareas: lo que el alumno escribe en "qué no entendí / cosas por investigar" de una ficha (Parte 4).
- **Preguntas antes de estudiar** (hábito de Madeleine + efecto del pretest): al empezar una sesión de enseñanza sobre un tema nuevo, el prober pide 1–3 preguntas propias antes de enseñar. Se guardan con `revisitAt = ahora + REVISIT_DAYS` **(H: 21)**.

**Recordatorios.**
- El bloque `learner-state` lista hasta `QUESTIONS_IN_CONTEXT` **(H: 3)** preguntas: primero las vencidas (`revisitAt` pasado), luego las abiertas ligadas a los KC de la sesión.
- Doctrina: al abrir sesión, ofrecer las vencidas ("¿ya puedes responder esto?"); el alumno responde con sus palabras y él decide si está respondida. **La IA no responde la pregunta del cuaderno por el alumno**: orienta hacia dónde buscar o la convierte en tarea.
- Herramienta `update_question` para marcar `answered` (con `answerNote` = respuesta del alumno, cita verificada como en `record_grade`) o posponer (`revisitAt`).
- Panel de Progreso: sección "Preguntas abiertas" (añadir, editar, marcar, descartar) con las vencidas arriba.

## Parte 4 — Tareas de lectura e investigación

**Flujo acordado con el usuario.**
1. **Encargo:** la IA dice más o menos qué buscar —tema, qué pregunta debe responder la fuente, tipo de fuente, pistas de dónde buscar—. Nunca la fuente.
2. **Búsqueda y evaluación:** el alumno busca y evalúa con CRAAP (vigencia, relevancia, autoridad, exactitud, propósito); decide si sirve. El registro CRAAP se entrega también.
3. **Producción:** el alumno escribe lo que pide la tarea, en papel si quiere.
4. **Entrega:** texto o foto.
5. **Revisión:** la IA evalúa con los criterios de los profesores y devuelve **preguntas para mejorar**, no correcciones hechas.
6. **Reescritura:** al día siguiente (coevaluación de su clase: releer ≥24 h después).
7. **Registro:** lo demostrado entra a los KC (y a transferencia, si aplica); lo no entendido va al cuaderno.

**Tipos de tarea** (`kind`), con criterios propios redactados a partir de los materiales de clase:
- `summary` — resumen: todas las ideas principales, fiel al autor sin comentario personal, sigue el orden del texto y sus articulaciones lógicas, palabras propias con citas breves (Tenorio).
- `reading_card` — ficha de lectura: tesis, argumentos, cómo contribuye a lo que estudia, qué conceptos convergen con lo que ya sabe, qué no entendió y qué investigar (modelos 4, 8 y 9 de las fichas).
- `review` — reseña: presentación del texto y del autor, plan del texto, qué quiere decir, qué dice, conclusión y posición personal (Tenorio y Sampson).
- `transfer` — aplicar la idea en otro contexto o materia, o reescribir en otro tipo de texto conservando lo esencial (ejercicio de coevaluación del cuento).
- Toda tarea con búsqueda lleva además la evaluación **CRAAP** de la fuente.

**Registro** `<data>/learner/tasks.json`:
`{ id, kind, kcIds, brief: { topic, guidingQuestion, sourceType, searchHints[] }, createdAt, dueAt, status: "proposed" | "assigned" | "submitted" | "reviewed" | "revising" | "done" | "dropped", submissions: [{ at, sessionId, text?, imageIds?, source?: { reference, craap: Record<C|R|A|A|P, string>, verdict } }], reviews: [{ at, sessionId, criteria: [{ id, met: boolean, quote? }], questions: string[], grader }], revisionAfter? }`.

**Asignar.** Herramienta `propose_task` (teacher y practice). La tarea nace `proposed`; el alumno la acepta o la rechaza en la sesión o en el panel, y solo entonces pasa a `assigned` con `dueAt`. El código rechaza un `brief` que contenga URLs o DOIs (la IA no entrega la fuente) y limita las tareas abiertas a `MAX_OPEN_TASKS` **(H: 3)**.

**Entregar y revisar.** "Entregar" en el panel crea una **sesión de práctica sembrada con la tarea** (se reutiliza el arranque sembrado de "Repasar"); el alumno pega el texto o adjunta fotos (las imágenes del alumno ya se soportan).

**Fotos: transcripción confirmada (decidido por el usuario).** Si la entrega es una foto, antes de revisar el agente la transcribe con la herramienta `transcribe_submission` y se la muestra al alumno ("¿esto es lo que escribiste?"). El alumno corrige lo que se haya leído mal y confirma. La transcripción confirmada queda en `submissions[].text` (con `transcribed: true`) y es contra ese texto que se verifican las citas de la revisión. Mientras no esté confirmada, `review_task` rechaza la revisión. Este paso es a propósito también una relectura del propio texto, como pide la coevaluación.

El agente de práctica recibe un segmento de doctrina de revisión de tareas con las rúbricas y la herramienta `review_task`:
- Por criterio: `met` y, si `met`, una **cita literal** de la entrega que el código verifica (como `record_grade`); un criterio sin cita verificada cuenta como no cumplido.
- `questions[]`: 2–5 preguntas para mejorar **(H)**. La herramienta no tiene campo para texto reescrito.
- Emite observaciones por KC con `source: "task"` (sin ayuda, diferidas por naturaleza). `kind: "transfer"` con KC en N2+ cuenta como transferencia.
- La tarea pasa a `revising` con `revisionAfter = ahora + DELAY_MIN_HOURS` (20 h, el mismo umbral que "diferido"). La reescritura se entrega igual y se revisa contra las preguntas anteriores; cuando todos los criterios están cumplidos, o el alumno la cierra, pasa a `done`.
- "Qué no entendí / qué investigar" de la entrega → `note_question` con `origin: "task"`.

**Recordatorios.** El bloque `learner-state` lista hasta 3 tareas: vencidas, con reescritura lista o para hoy. El panel tiene una sección "Tareas" (proponer/aceptar/rechazar, entregar, ver revisiones). Sin notificaciones del sistema para tareas (solo el límite de tiempo las usa).

**Doctrina** (segmento nuevo, en inglés): cuándo proponer una tarea (al cerrar un tema, cuando un KC llega a N2 y falta transferencia, cuando el cuaderno tiene una pregunta que da para investigar), cómo escribir el encargo sin servir la fuente, y el tono de la revisión (preguntas, no correcciones; nada de calificación numérica).

---

## Decisiones tomadas por mí (revisadas y aprobadas por el usuario el 2026-12-10)

- El ajuste del límite se puede apagar durante un descanso (opción del usuario, sin fricción).
- El tiempo activo se deriva de los mensajes, sin un registro nuevo; gaps de más de 5 min no cuentan (H).
- El día corta a las 4:00 hora local (H).
- Gracia de cierre de 10 min (H) para que una respuesta a medias no quede colgada.
- La IA *propone* tareas y el alumno las acepta; nunca se crean solas.
- La entrega se revisa en una sesión de práctica sembrada, en vez de una nueva clase de sesión (reusa el código existente).
- "No nombra la idea" se comprueba con las palabras del `label` del KC (H): imperfecto, pero determinista.
- Tareas sin notificación del sistema; solo recordatorio en sesión y panel.

## Lo que queda al implementador

Nombres internos, la forma exacta de las secciones del panel y de la pantalla de descanso siguiendo los componentes existentes, y la redacción final de los segmentos de doctrina y de las rúbricas (en inglés, con criterios propios y la fuente citada).
