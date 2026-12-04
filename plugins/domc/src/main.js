/**
 * DOMC — browser renderer. One option at a time, yes/no each; the item
 * ends at the first "yes" or at the correct option. No undo: once the item
 * ends, going back would reveal which option was the right one.
 */

/** Mirror of backend.cjs order(): stable shuffle per question id. */
export function order(questionId, n) {
	let h = 2166136261;
	for (let i = 0; i < questionId.length; i++) { h ^= questionId.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
	const idx = Array.from({ length: n }, (_, i) => i);
	for (let i = n - 1; i > 0; i--) {
		h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
		const j = h % (i + 1);
		[idx[i], idx[j]] = [idx[j], idx[i]];
	}
	return idx;
}

export function finished(payload, seen) {
	const last = seen[seen.length - 1];
	return !!last && (last.accept || last.option === payload.correctIndex);
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

function mountAnswerEditor(container, props) {
	const { payload } = props.input;
	const seq = order(props.questionId, payload.options.length);
	const restored = props.answer.status !== "empty" && Array.isArray(props.answer.value?.seen) ? props.answer.value.seen : [];
	let seen = restored.slice();
	let yes;
	const root = el("div", "domc");
	container.append(root);

	function render() {
		root.replaceChildren();
		if (finished(payload, seen)) {
			root.append(el("p", "domc-done", `Respondiste ${seen.length} de ${payload.options.length} opciones. Envía tu respuesta para ver el resultado.`));
			return;
		}
		const option = seq[seen.length];
		root.append(el("div", "domc-progress", `Opción ${seen.length + 1} de ${payload.options.length} · ¿es esta la correcta?`));
		root.append(el("div", "domc-option", payload.options[option]));
		const buttons = el("div", "domc-buttons");
		yes = el("button", "", "Sí");
		const no = el("button", "", "No");
		yes.type = no.type = "button";
		yes.onclick = () => answer(option, true);
		no.onclick = () => answer(option, false);
		buttons.append(yes, no);
		root.append(buttons);
	}
	function answer(option, accept) {
		if (props.signal.aborted || finished(payload, seen)) return;
		seen = [...seen, { option, accept }];
		props.onChange({ status: finished(payload, seen) ? "ready" : "unready", value: { seen } });
		render();
	}
	render();
	return {
		update(next) {
			const s = next.answer.status !== "empty" && Array.isArray(next.answer.value?.seen) ? next.answer.value.seen : [];
			if (s.length !== seen.length) { seen = s.slice(); render(); }
		},
		focus() { yes?.focus(); },
		dispose() { root.remove(); },
	};
}

export function activate(ctx) {
	return ctx.registerQuestionRenderer({
		id: "domc",
		supportedContractVersions: [1],
		mountAnswerEditor,
		mountAnswered(container, props) {
			if (props.signal.aborted) return;
			const { payload } = props.input;
			const root = el("div", "domc");
			for (const { option, accept } of props.answer.seen ?? []) {
				const row = el("div", `domc-row${option === payload.correctIndex ? " correct" : ""}`);
				row.append(el("span", "mark", accept ? "Sí" : "No"), el("span", "", payload.options[option]));
				root.append(row);
			}
			const graded = props.grading && "result" in props.grading ? props.grading.result : null;
			if (graded) root.append(el("p", "domc-done", graded.correct ? "Correcto." : `Incorrecto. La correcta: ${payload.options[payload.correctIndex]}`));
			const explanation = el("div");
			root.append(explanation);
			container.append(root);
			const md = ctx.ui.mountMarkdown(explanation, { text: payload.explanation }, { signal: props.signal });
			return () => { md.dispose?.(); root.remove(); };
		},
	});
}
