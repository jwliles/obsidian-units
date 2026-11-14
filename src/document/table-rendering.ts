import type {
	DocumentEvaluationIndex,
	InlineSource,
} from "../calculations/types";

export const TABLE_RESULT_SELECTOR = "[data-quantities-cell]";

/** Keep rendered results addressable after their formula code has been replaced. */
export function identifyTableResult(
	element: HTMLElement,
	source: InlineSource,
	path: string,
): void {
	if (!source.tableReference) return;
	element.setAttribute("data-quantities-cell", source.tableReference);
	element.setAttribute("data-quantities-source", path);
}

/** Obsidian can retain a table widget while other cells in its source change. */
export function refreshTableResults(
	root: HTMLElement,
	index: DocumentEvaluationIndex,
	path: string,
): void {
	const outcomes = new Map(
		index
			.entries()
			.filter((entry) => entry.source.tableReference)
			.map((entry) => [entry.source.tableReference, entry.outcome]),
	);
	for (const element of Array.from(
		root.querySelectorAll<HTMLElement>(TABLE_RESULT_SELECTOR),
	)) {
		// Transcluded notes have their own evaluation context, even within this editor.
		if (element.getAttribute("data-quantities-source") !== path) continue;
		const reference = element.getAttribute("data-quantities-cell") ?? "";
		const outcome = outcomes.get(reference);
		const text =
			outcome?.kind === "success"
				? outcome.display
				: outcome?.kind === "error"
					? outcome.diagnostic.message
					: `Table cell ${reference} is unavailable in the current source.`;
		const className =
			outcome?.kind === "success"
				? "obsidian-quantities-result"
				: "obsidian-quantities-error";
		if (element.textContent !== text) element.textContent = text;
		if (element.className !== className) element.className = className;
	}
}
