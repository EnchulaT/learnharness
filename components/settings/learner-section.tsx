"use client";

/**
 * Settings → Límite de tiempo (camino propio, Parte 1). The optional study
 * limit: off by default. Learner-facing copy is Spanish; no minutes are ever
 * shown here as an achievement — only the limit's own numbers.
 */
import { DEFAULT_TIME_LIMIT, type LearnerSettings, type TimeLimitSettings } from "@/src/core";
import { CommitInput, SettingsRow, Toggle } from "./controls.tsx";
import { requestWarningPermission } from "@/components/time-limit";

type MinuteKey = "blockMinutes" | "breakMinutes" | "dailyMinutes" | "warnMinutes";

const ROWS: readonly { key: MinuteKey; label: string }[] = [
	{ key: "blockMinutes", label: "Minutos por bloque" },
	{ key: "breakMinutes", label: "Descanso mínimo (min)" },
	{ key: "dailyMinutes", label: "Máximo al día (min)" },
	{ key: "warnMinutes", label: "Avisar antes (min)" },
];

export function TimeLimitSection({
	learner,
	onSectionChange,
	onEnable = requestWarningPermission,
}: {
	learner: LearnerSettings | undefined;
	onSectionChange: (next: LearnerSettings) => boolean | Promise<boolean>;
	/** Called when the user switches the limit on (default: ask for notification permission). */
	onEnable?: () => void;
}) {
	const stored: Partial<TimeLimitSettings> = learner?.timeLimit ?? {};
	const enabled = stored.enabled ?? DEFAULT_TIME_LIMIT.enabled;
	const writeLimit = (next: Partial<TimeLimitSettings>) => onSectionChange({ ...learner, timeLimit: next });
	return (
		<>
			<SettingsRow
				label="Activar límite"
				hint="Bloques con descanso entre ellos. Puedes apagarlo cuando quieras."
				testid="time-limit-row-enabled"
			>
				<Toggle
					checked={enabled}
					label="activar limite"
					onChange={(on) => {
						if (on) onEnable?.();
						void writeLimit({ ...stored, enabled: on });
					}}
				/>
			</SettingsRow>
			{ROWS.map(({ key, label }) => (
				<SettingsRow key={key} label={label} testid={`time-limit-row-${key}`} dimmed={!enabled}>
					<CommitInput
						type="number"
						min={1}
						step={1}
						value={String(stored[key] ?? "")}
						placeholder={String(DEFAULT_TIME_LIMIT[key])}
						ariaLabel={label}
						testid={`input-time-limit-${key}`}
						onCommit={(v) => {
							if (v === "") {
								const next = { ...stored };
								delete next[key];
								return writeLimit(next);
							}
							const n = Number(v);
							if (!Number.isSafeInteger(n) || n <= 0) return false;
							return writeLimit({ ...stored, [key]: n });
						}}
					/>
				</SettingsRow>
			))}
		</>
	);
}
