/** LH2 learner engine — persistence of the learner's own corrections. */
import fs from "node:fs";
import path from "node:path";
import { GRADER_TRUST_FILE, LEARNER_OVERRIDES_FILE, LEARNER_QUESTIONS_FILE, LEARNER_TASKS_FILE } from "../../config.ts";
import { parseLearnerOverrides } from "../core/learner/overrides.ts";
import { parseQuestions } from "../core/learner/questions.ts";
import { parseTasks } from "../core/learner/tasks.ts";
import type { LearnerOverrides, LearnerTask, OpenQuestion } from "../core/learner/types.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

export const learnerOverridesStore = {
	read(file = LEARNER_OVERRIDES_FILE): LearnerOverrides {
		let raw: string;
		try { raw = fs.readFileSync(file, "utf8"); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
			throw error;
		}
		return parseLearnerOverrides(JSON.parse(raw));
	},
	write(overrides: LearnerOverrides, file = LEARNER_OVERRIDES_FILE): void {
		const valid = parseLearnerOverrides(overrides);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		writeFileAtomicSync(file, JSON.stringify(valid, null, "\t") + "\n");
	},
};

/** Grader capability results per "provider/model" (Fase 3). */
export interface GraderTrustEntry { kappa: number; agreement: number; lowTrust: boolean; validItems: number; testedAt: string }
export type GraderTrust = Record<string, GraderTrustEntry>;

export const graderTrustStore = {
	read(file = GRADER_TRUST_FILE): GraderTrust {
		try { return JSON.parse(fs.readFileSync(file, "utf8")) as GraderTrust; }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return {};
			throw error;
		}
	},
	write(trust: GraderTrust, file = GRADER_TRUST_FILE): void {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		writeFileAtomicSync(file, JSON.stringify(trust, null, "\t") + "\n");
	},
};

/** Reads a JSON list file; missing or corrupt reads as empty (never throws on content). */
function readList(file: string): unknown {
	try { return JSON.parse(fs.readFileSync(file, "utf8")); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return [];
		throw error;
	}
}

/** Camino propio: the open-question notebook. */
export const learnerQuestionsStore = {
	read(file = LEARNER_QUESTIONS_FILE): OpenQuestion[] {
		return parseQuestions(readList(file));
	},
	write(questions: readonly OpenQuestion[], file = LEARNER_QUESTIONS_FILE): void {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		writeFileAtomicSync(file, JSON.stringify(parseQuestions(questions), null, "\t") + "\n");
	},
};

/** Camino propio: reading and research tasks. */
export const learnerTasksStore = {
	read(file = LEARNER_TASKS_FILE): LearnerTask[] {
		return parseTasks(readList(file));
	},
	write(tasks: readonly LearnerTask[], file = LEARNER_TASKS_FILE): void {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		writeFileAtomicSync(file, JSON.stringify(parseTasks(tasks), null, "\t") + "\n");
	},
};
