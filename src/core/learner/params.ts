/**
 * LH2 learner-engine thresholds. Every value here is an engineering
 * heuristic (H) chosen from the audited research synthesis
 * (investigación/informes): named so it can be tuned, never presented to
 * the learner as evidence.
 */

/** A retrieval counts as delayed when the KC was first seen at least this long before, in another session. */
export const DELAY_MIN_HOURS = 20;
/** Successive relearning: unaided delayed successes in this many distinct sessions → N2 "retained". */
export const N2_SESSIONS = 3;
/** Unaided transfer successes (discrimination/composition practice) needed for N3. */
export const N3_TRANSFERS = 2;
/** Support level a new KC starts at (0 = full worked example … 3 = no hints). */
export const SUPPORT_START = 1;
/** Consecutive results that move the support level one step. */
export const SUPPORT_STEP_RUN = 2;
/** First review interval, and the growth factor per successful delayed session. */
export const FIRST_INTERVAL_DAYS = 1;
export const INTERVAL_GROWTH = 2.5;
/** Retention horizon the schedule aims for; the interval is capped at a fraction of it (Cepeda 2008). */
export const HORIZON_DAYS = 30;
export const MAX_INTERVAL_FRACTION = 0.3;
/** Due reviews opened at the start of a session at most. */
export const WARMUP_MAX = 3;
/** KCs listed in the agent's learner-record block at most. */
export const CONTEXT_MAX_KCS = 40;
/** Confidence judgments needed before calibration is shown. */
export const CALIBRATION_MIN = 20;
/** Practice hint rung from which a solve counts as assisted (R2 names the candidate class). */
export const ASSISTED_RUNG_MIN = 2;

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Policy (Fase 3, informe 4 + informe 7 §4.3) — all (H). */
export const HIGH_CONFIDENCE = 75;
export const LOW_CONFIDENCE = 50;
export const OVERLOAD_RUN = 2;
export const FADE_RUN = 3;
export const DUE_OPEN_MAX = 3;

/** Grader capability check (Fase 3) — minimum Cohen kappa against known grades (H). */
export const KAPPA_MIN = 0.6;

/** Optional study time limit (camino propio, Parte 1) — all (H). */
/** Gaps between learner events shorter than this count as active time. */
export const IDLE_GAP_MINUTES = 5;
/** An isolated learner event counts as this many active minutes. */
export const EVENT_MINUTES = 1;
/** The study day starts at this local hour, so a midnight session counts in the day it began. */
export const DAY_START_HOUR = 4;
/** Soft close: how long a pending answer may still be given after the block ends. */
export const CLOSE_GRACE_MINUTES = 10;

/** Transfer (camino propio, Parte 2) — (H). A KC label word this long or longer, found in a
 *  question, means the question names the idea, so it cannot count as transfer. */
export const UNNAMED_WORD_MIN = 4;

/** Question notebook (camino propio, Parte 3) — (H). */
/** A question written before studying comes back this many days later. */
export const REVISIT_DAYS = 21;
/** Notebook questions listed in the learner-record block at most. */
export const QUESTIONS_IN_CONTEXT = 3;

/** Reading/research tasks (camino propio, Parte 4) — (H). */
/** Tasks listed in the learner-record block at most. */
export const TASKS_IN_CONTEXT = 3;
/** Open (accepted, unfinished) tasks at most: no mountain of pending work. */
export const MAX_OPEN_TASKS = 3;
/** Questions to improve per review. */
export const REVIEW_QUESTIONS_MIN = 2;
export const REVIEW_QUESTIONS_MAX = 5;
