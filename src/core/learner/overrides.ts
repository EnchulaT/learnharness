/** LH2 learner engine — the learner's own corrections (validation + merge, pure). */
import { KC_KINDS, type KcKind, type LearnerOverrides } from "./types.ts";

export class LearnerOverridesError extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseKcPatch(id: string, raw: unknown): { label?: string; kind?: KcKind } {
	if (!isRecord(raw)) throw new LearnerOverridesError(`kcs.${id} must be an object`);
	const out: { label?: string; kind?: KcKind } = {};
	if (raw.label !== undefined) {
		if (typeof raw.label !== "string" || !raw.label.trim() || raw.label.length > 120) throw new LearnerOverridesError(`kcs.${id}.label must be a non-empty string (≤120)`);
		out.label = raw.label.trim();
	}
	if (raw.kind !== undefined) {
		if (!(KC_KINDS as readonly string[]).includes(raw.kind as string)) throw new LearnerOverridesError(`kcs.${id}.kind must be one of ${KC_KINDS.join(", ")}`);
		out.kind = raw.kind as KcKind;
	}
	return out;
}

/** Strict parse of a stored or submitted overrides object. */
export function parseLearnerOverrides(raw: unknown): LearnerOverrides {
	if (!isRecord(raw)) throw new LearnerOverridesError("overrides must be an object");
	const out: LearnerOverrides = {};
	if (raw.resetAt !== undefined) {
		if (typeof raw.resetAt !== "number" || !Number.isFinite(raw.resetAt) || raw.resetAt < 0) throw new LearnerOverridesError("resetAt must be a timestamp");
		out.resetAt = raw.resetAt;
	}
	if (raw.kcs !== undefined) {
		if (!isRecord(raw.kcs)) throw new LearnerOverridesError("kcs must be an object");
		out.kcs = Object.fromEntries(Object.entries(raw.kcs).map(([id, v]) => [id, parseKcPatch(id, v)]));
	}
	return out;
}

/** Apply a validated partial patch: kc entries merge field by field. */
export function mergeLearnerOverrides(current: LearnerOverrides, patch: LearnerOverrides): LearnerOverrides {
	const kcs = { ...(current.kcs ?? {}) };
	for (const [id, v] of Object.entries(patch.kcs ?? {})) kcs[id] = { ...(kcs[id] ?? {}), ...v };
	const resetAt = patch.resetAt ?? current.resetAt;
	return {
		...(resetAt !== undefined ? { resetAt } : {}),
		...(Object.keys(kcs).length ? { kcs } : {}),
	};
}
