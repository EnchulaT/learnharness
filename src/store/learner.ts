/** LH2 learner engine — persistence of the learner's own corrections. */
import fs from "node:fs";
import path from "node:path";
import { LEARNER_OVERRIDES_FILE } from "../../config.ts";
import { parseLearnerOverrides } from "../core/learner/overrides.ts";
import type { LearnerOverrides } from "../core/learner/types.ts";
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
