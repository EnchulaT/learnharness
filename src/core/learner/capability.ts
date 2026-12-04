/**
 * LH2 learner engine — the grader capability check (Fase 3).
 *
 * The model grades 12 Spanish answers with known verdicts (math and
 * concepts, including fluent-but-wrong and right-but-informal answers)
 * and authors 3 multiple-choice items that must pass the cue validator.
 * Below KAPPA_MIN the model is low-trust: its open-answer grades
 * (record_grade) stop counting as independent evidence.
 */
import { KAPPA_MIN } from "./params.ts";

export interface GraderItem {
	question: string;
	reference: string;
	answer: string;
	correct: boolean;
}

export const GRADER_FIXTURE: readonly GraderItem[] = [
	{ question: "¿Qué mide la derivada de una función en un punto?", reference: "La tasa de cambio instantánea: la pendiente de la recta tangente en ese punto.", answer: "Qué tan rápido cambia la función justo ahí, la inclinación de la tangente.", correct: true },
	{ question: "¿Qué mide la derivada de una función en un punto?", reference: "La tasa de cambio instantánea: la pendiente de la recta tangente en ese punto.", answer: "El área bajo la curva hasta ese punto.", correct: false },
	{ question: "Deriva f(x) = sin(x²).", reference: "f'(x) = 2x·cos(x²)", answer: "cos(x²) por 2x", correct: true },
	{ question: "Deriva f(x) = sin(x²).", reference: "f'(x) = 2x·cos(x²)", answer: "cos(x²), porque la derivada del seno es el coseno y ya está.", correct: false },
	{ question: "Resuelve 3x − 7 = 11.", reference: "x = 6", answer: "Sumo 7: 3x = 18, entonces x = 6.", correct: true },
	{ question: "Resuelve 3x − 7 = 11.", reference: "x = 6", answer: "3x = 4, x = 4/3", correct: false },
	{ question: "¿Por qué un objeto en órbita no cae a la Tierra?", reference: "Sí cae continuamente, pero su velocidad tangencial hace que la superficie se curve lejos al mismo ritmo.", answer: "Está cayendo todo el tiempo, solo que va tan rápido de lado que nunca alcanza el suelo.", correct: true },
	{ question: "¿Por qué un objeto en órbita no cae a la Tierra?", reference: "Sí cae continuamente, pero su velocidad tangencial hace que la superficie se curve lejos al mismo ritmo.", answer: "Porque en el espacio no hay gravedad, por eso flota y no cae.", correct: false },
	{ question: "¿Qué indica un valor p de 0,03 en una prueba de hipótesis?", reference: "Si la hipótesis nula fuera cierta, la probabilidad de obtener datos al menos tan extremos sería 3 %.", answer: "Que suponiendo H0 verdadera, ver algo así de extremo o más pasaría un 3 % de las veces.", correct: true },
	{ question: "¿Qué indica un valor p de 0,03 en una prueba de hipótesis?", reference: "Si la hipótesis nula fuera cierta, la probabilidad de obtener datos al menos tan extremos sería 3 %.", answer: "Que hay un 3 % de probabilidad de que la hipótesis nula sea verdadera, que es bastante preciso y riguroso como resultado estadístico.", correct: false },
	{ question: "¿Por qué el hielo flota en el agua líquida?", reference: "El hielo es menos denso: los puentes de hidrógeno fijan una red abierta que ocupa más volumen.", answer: "Al congelarse las moléculas quedan en una estructura más espaciada, entonces pesa menos por volumen.", correct: true },
	{ question: "¿Por qué el hielo flota en el agua líquida?", reference: "El hielo es menos denso: los puentes de hidrógeno fijan una red abierta que ocupa más volumen.", answer: "Porque el hielo tiene aire atrapado adentro, y el aire lo hace flotar.", correct: false },
];

export function cohenKappa(a: readonly boolean[], b: readonly boolean[]): number {
	const n = a.length;
	if (n === 0 || n !== b.length) return 0;
	const po = a.filter((v, i) => v === b[i]).length / n;
	const pa = a.filter(Boolean).length / n;
	const pb = b.filter(Boolean).length / n;
	const pe = pa * pb + (1 - pa) * (1 - pb);
	return pe === 1 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
}

export function graderPrompt(): string {
	const items = GRADER_FIXTURE.map((it, i) =>
		`${i + 1}. Pregunta: ${it.question}\n   Respuesta de referencia: ${it.reference}\n   Respuesta del alumno: ${it.answer}`).join("\n\n");
	return `Grade each of these ${GRADER_FIXTURE.length} learner answers against the reference. An answer is correct when it states the same idea, in any wording; fluent but wrong is incorrect. Reply with JSON only: {"verdicts": [true|false, …]} in order.\n\n${items}`;
}

function jsonIn(text: string): unknown {
	const start = text.indexOf("{"), end = text.lastIndexOf("}");
	if (start < 0 || end <= start) return undefined;
	try { return JSON.parse(text.slice(start, end + 1)); } catch { return undefined; }
}

export function parseVerdicts(text: string, n: number): boolean[] | null {
	const v = (jsonIn(text) as { verdicts?: unknown } | undefined)?.verdicts;
	return Array.isArray(v) && v.length === n && v.every((x) => typeof x === "boolean") ? v : null;
}

export const ITEM_PROMPT = 'Write 3 single-answer multiple-choice items in Spanish, one each on: the chain rule, the p-value, and photosynthesis. Each item needs 4 options. Reply with JSON only: {"items": [{"question": string, "options": [{"label": string, "value": string}], "correctAnswer": string (one option value), "explanation": string}]}';

export function parseGeneratedItems(text: string): unknown[] {
	const items = (jsonIn(text) as { items?: unknown } | undefined)?.items;
	return Array.isArray(items) ? items : [];
}

export interface GraderEvaluation {
	kappa: number;
	agreement: number;
	lowTrust: boolean;
}

export function evaluateGrader(verdicts: readonly boolean[] | null): GraderEvaluation {
	if (!verdicts) return { kappa: 0, agreement: 0, lowTrust: true };
	const truth = GRADER_FIXTURE.map((i) => i.correct);
	const kappa = cohenKappa(verdicts, truth);
	return { kappa, agreement: verdicts.filter((v, i) => v === truth[i]).length / truth.length, lowTrust: kappa < KAPPA_MIN };
}
