import type {
	DocumentEvaluationIndex,
	EvaluationOutcome,
	InlineSource,
} from "../calculations/types";
import {
	identifyTableResult,
	refreshTableResults,
	TABLE_RESULT_SELECTOR,
} from "./table-rendering";

export const RENDERED_RESULT_SELECTOR = `${TABLE_RESULT_SELECTOR}, [data-quantities-result]`;

function resultIdentities(index: DocumentEvaluationIndex) {
	const counts = new Map<string, number>();
	const byOffset = new Map<number, string>();
	const outcomes = new Map<string, EvaluationOutcome>();
	for (const entry of index.entries()) {
		if (entry.source.tableCell) continue;
		const key = JSON.stringify(
			entry.source.declaration
				? ["declaration", entry.source.declaration.normalizedLabel]
				: ["expression", entry.source.content],
		);
		const ordinal = counts.get(key) ?? 0;
		counts.set(key, ordinal + 1);
		const id = JSON.stringify([key, ordinal]);
		byOffset.set(entry.source.from, id);
		outcomes.set(id, entry.outcome);
	}
	return { byOffset, outcomes };
}

/** Source identity survives edits before a retained result, unlike byte offsets. */
export function createResultIdentifier(
	index: DocumentEvaluationIndex,
	path: string,
) {
	const { byOffset } = resultIdentities(index);
	return (element: HTMLElement, source: InlineSource) => {
		if (source.tableReference) {
			identifyTableResult(element, source, path);
			return;
		}
		const id = byOffset.get(source.from);
		if (!id) return;
		element.setAttribute("data-quantities-result", id);
		element.setAttribute("data-quantities-source", path);
	};
}

/** Refresh all instances of a note's results, including those in host-note embeds. */
export function refreshRenderedResults(
	root: HTMLElement,
	index: DocumentEvaluationIndex,
	path: string,
): void {
	refreshTableResults(root, index, path);
	const { outcomes } = resultIdentities(index);
	for (const element of Array.from(
		root.querySelectorAll<HTMLElement>("[data-quantities-result]"),
	)) {
		if (element.getAttribute("data-quantities-source") !== path) continue;
		const outcome = outcomes.get(
			element.getAttribute("data-quantities-result") ?? "",
		);
		const text =
			outcome?.kind === "success"
				? outcome.display
				: outcome?.kind === "error"
					? outcome.diagnostic.message
					: "Calculation is unavailable in the current source.";
		const className =
			outcome?.kind === "success"
				? "obsidian-quantities-result"
				: "obsidian-quantities-error";
		if (element.textContent !== text) element.textContent = text;
		if (element.className !== className) element.className = className;
	}
}
