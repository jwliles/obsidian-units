import type { AggregateExpressionNode } from "../calculations/ast";
import { parseDeclaration } from "../calculations/declarations";
import { parseExpression } from "../calculations/expression-parser";
import { normalizeLabel, normalizeSigil } from "../calculations/normalize";
import type {
	Declaration,
	EvaluatedDeclaration,
	EvaluatedValue,
	EvaluationOutcome,
	InlineSource,
} from "../calculations/types";
import { scanInlineCode } from "./scanner";

/** Maximum successive cell dependencies, independent of selection width. */
export const MAX_TABLE_REFERENCE_DEPTH = 32;

export interface TableCell {
	row: number;
	column: number;
	address: string;
	source: InlineSource;
	expression: string;
	declaration?: Declaration;
	literal: boolean;
	error?: string;
	errorCode?: string;
}

export type TableParseResult =
	| { kind: "success"; cells: TableCell[] }
	| { kind: "error"; message: string };

/** Split source cells, retaining offsets and respecting escapes and code spans. */
export function splitTableRow(line: string, offset = 0): InlineSource[] {
	const boundaries = [-1];
	let ticks = 0;
	for (let i = 0; i < line.length; i++) {
		if (line[i] === "\\") {
			i++;
			continue;
		}
		if (line[i] === "`") {
			let end = i + 1;
			while (line[end] === "`") end++;
			const length = end - i;
			if (!ticks) ticks = length;
			else if (ticks === length) ticks = 0;
			i = end - 1;
		} else if (line[i] === "|" && !ticks) boundaries.push(i);
	}
	boundaries.push(line.length);
	const cells: InlineSource[] = [];
	for (let i = 1; i < boundaries.length; i++) {
		const start = boundaries[i - 1] + 1;
		const raw = line.slice(start, boundaries[i]);
		if ((i === 1 || i === boundaries.length - 1) && !raw.trim()) continue;
		const content = raw.trim();
		const from = offset + start + raw.length - raw.trimStart().length;
		cells.push({ from, to: from + content.length, content, rawCell: true });
	}
	return cells;
}

/** Exactly one rectangular Markdown table per explicit table region. */
export function parseTable(
	source: string,
	from: number,
	to: number,
	marker: string,
	incorrectMarkers: string[] = [],
): TableParseResult {
	const rows: InlineSource[][] = [];
	let offset = from;
	let ended = false;
	for (const part of source.slice(from, to).split(/(?<=\n)/)) {
		const line = part.replace(/\r?\n$/, "");
		if (!line.trim()) {
			if (rows.length) ended = true;
			offset += part.length;
			continue;
		}
		if (ended || /^\s*(?:`{3,}|~{3,}|<!--)/.test(line))
			return {
				kind: "error",
				message:
					"A table region must contain exactly one Markdown table and no other content.",
			};
		rows.push(splitTableRow(line, offset));
		offset += part.length;
	}
	if (
		rows.length < 2 ||
		!rows[0].length ||
		rows[1].length !== rows[0].length ||
		!rows[1].every((cell) => /^:?-{3,}:?$/.test(cell.content))
	)
		return {
			kind: "error",
			message:
				"A table needs a header row and a matching Markdown delimiter row; labels may be empty.",
		};
	const width = rows[0].length;
	rows.splice(1, 1);
	if (rows.some((row) => row.length !== width))
		return {
			kind: "error",
			message: "Every table row must have the same number of cells.",
		};
	const cells: TableCell[] = [];
	for (let r = 0; r < rows.length; r++) {
		for (let c = 0; c < width; c++) {
			let cellSource = rows[r][c];
			const address = `R${r + 1}C${c + 1}`;
			let expression = cellSource.content;
			let declaration: Declaration | undefined;
			let error: string | undefined;
			let errorCode: string | undefined;
			let literal = true;
			const spans = scanInlineCode(expression);
			const owned = spans.find(
				(span) =>
					span.content.trimStart().startsWith(marker) ||
					incorrectMarkers.some((candidate) =>
						span.content.trimStart().startsWith(candidate),
					),
			);
			const expressionMarker = owned?.content.trimStart().startsWith(marker)
				? marker
				: incorrectMarkers.find((candidate) =>
						owned?.content.trimStart().startsWith(candidate),
					);
			if (owned && expressionMarker) {
				const span = owned;
				const prefix = expression.slice(0, span.from);
				const suffix = expression.slice(span.to);
				if (suffix.trim()) error = "A formula must occupy its whole cell.";
				const parsed = parseDeclaration(
					prefix,
					span.content.trimStart().slice(expressionMarker.length).trim(),
					cellSource.from + span.from,
				);
				if (parsed.kind === "error") {
					error = parsed.diagnostic.message;
					errorCode = parsed.diagnostic.code;
				}
				if (parsed.kind === "success") declaration = parsed.declaration;
				else if (prefix.trim())
					error =
						"A formula must occupy its whole cell or have a declaration label.";
				cellSource = {
					...span,
					from: cellSource.from + span.from,
					to: cellSource.from + span.to,
				};
				expression = span.content
					.trimStart()
					.slice(expressionMarker.length)
					.trim();
				literal = false;
				if (expressionMarker !== marker) {
					error = `Incorrect Quantities marker "${expressionMarker}". This vault uses "${marker}".`;
					errorCode = "incorrect-marker";
				}
			} else if (expression.startsWith(marker)) {
				expression = expression.slice(marker.length).trim();
				literal = false;
			}
			if (!literal) expression = expression.replace(/\\\|/g, "|");
			// A suffix assigns memberships to the value, not to a displayed header.
			const sigils = expression.match(/^(.+?)(:.*)$/u);
			if (
				sigils &&
				!/\b(?:sum|count|avg|median|min|max|list)t?\s*[:@]/i.test(expression) &&
				(!literal || /^[+-]?(?:\d|\.\d)/.test(sigils[1]))
			) {
				const parsed = parseDeclaration(
					`${address}${sigils[2]} = `,
					sigils[1],
					cellSource.from,
				);
				if (parsed.kind === "success")
					declaration = declaration
						? {
								...declaration,
								groups: [
									...new Set([
										...declaration.groups,
										...parsed.declaration.groups,
									]),
								],
							}
						: parsed.declaration;
				else if (parsed.kind === "error") {
					error = parsed.diagnostic.message;
					errorCode = parsed.diagnostic.code;
				}
				expression = sigils[1].trim();
			}
			cellSource.tableCell = true;
			cells.push({
				row: r + 1,
				column: c + 1,
				address,
				source: cellSource,
				expression,
				declaration,
				literal,
				error,
				errorCode,
			});
		}
	}
	return { kind: "success", cells };
}

export interface ResolvedTableCell {
	cell: TableCell;
	outcome: EvaluationOutcome;
}

/** Resolve only within this table; external variables are a frozen input. */
export function evaluateTable(
	cells: TableCell[],
	name: string,
	evaluate: (
		expression: string,
		variables: Map<string, EvaluatedValue>,
		offset: number,
	) => EvaluationOutcome,
	inputs: Map<string, EvaluatedValue>,
	aggregate: (
		node: AggregateExpressionNode,
		members: EvaluatedDeclaration[],
		offset: number,
	) => EvaluationOutcome,
): ResolvedTableCell[] {
	const byAddress = new Map(
		cells.map((cell) => [normalizeLabel(cell.address), cell]),
	);
	const results = new Map<string, EvaluationOutcome>();
	const heights = new Map<string, number>();
	const active = new Set<string>();
	// Membership is syntax, so selections are known before any cell is evaluated.
	const memberships = new Map<TableCell, string[]>();
	const groups = new Map<string, TableCell[]>();
	for (const cell of cells) {
		if (
			cell.literal &&
			!cell.declaration &&
			!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cell.expression)
		)
			continue;
		const labels = [
			...new Set([
				cell.declaration?.normalizedLabel ?? normalizeSigil(cell.address),
				normalizeSigil(`${name}${cell.address}`),
				...(cell.declaration?.groups ?? []),
			]),
		];
		memberships.set(cell, labels);
		for (const label of labels) {
			const members = groups.get(label) ?? [];
			members.push(cell);
			groups.set(label, members);
		}
	}
	const failure = (
		cell: TableCell,
		code: string,
		message: string,
	): EvaluationOutcome => ({
		kind: "error",
		diagnostic: { code, message, offset: cell.source.from },
	});
	function resolve(cell: TableCell, depth: number): EvaluationOutcome {
		const key = normalizeLabel(cell.address);
		if (active.has(key))
			return failure(
				cell,
				"circular-reference",
				`Circular table reference at ${name}${cell.address}.`,
			);
		if (depth > MAX_TABLE_REFERENCE_DEPTH)
			return failure(
				cell,
				"table-reference-depth",
				`Table references exceed the maximum depth of ${MAX_TABLE_REFERENCE_DEPTH}.`,
			);
		const cached = results.get(key);
		if (cached) {
			if (depth + (heights.get(key) ?? 0) > MAX_TABLE_REFERENCE_DEPTH)
				return failure(
					cell,
					"table-reference-depth",
					`Table references exceed the maximum depth of ${MAX_TABLE_REFERENCE_DEPTH}.`,
				);
			return cached;
		}
		active.add(key);
		let outcome: EvaluationOutcome;
		let height = 0;
		if (cell.error)
			outcome = failure(
				cell,
				cell.errorCode ?? "table-cell-syntax",
				cell.error,
			);
		else if (
			cell.literal &&
			!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cell.expression)
		) {
			outcome = {
				kind: "success",
				value: { kind: "text", value: cell.expression },
				display: cell.expression,
			};
		} else {
			const variables = new Map(inputs);
			let dependencyError: EvaluationOutcome | undefined;
			let expression = cell.expression;
			const parsed = parseExpression(expression);
			const occurrences =
				parsed.kind !== "success"
					? []
					: parsed.node.kind === "aggregate"
						? [
								{
									from: 0,
									to: expression.length,
									node: { fn: parsed.node.function, ...parsed.node },
								},
							]
						: parsed.node.aggregates;
			let directAggregate: EvaluationOutcome | undefined;
			for (let i = occurrences.length - 1; i >= 0; i--) {
				const occurrence = occurrences[i];
				if (occurrence.node.scope !== "table") continue;
				const candidates = groups.get(occurrence.node.group);
				if (!candidates) {
					dependencyError = failure(
						cell,
						"unknown-group",
						`Unknown table group "${occurrence.node.groupSource}".`,
					);
					break;
				}
				const selected = candidates.filter((candidate) =>
					occurrence.node.filters.every((filter) => {
						const matches = filter.sigils.some((sigil) =>
							memberships.get(candidate)?.includes(sigil),
						);
						return filter.negated ? !matches : matches;
					}),
				);
				const members: EvaluatedDeclaration[] = [];
				for (const target of selected) {
					const result = resolve(target, depth + 1);
					height = Math.max(
						height,
						1 + (heights.get(normalizeLabel(target.address)) ?? 0),
					);
					if (result.kind !== "success") {
						dependencyError =
							result.kind === "error"
								? failure(
										cell,
										result.diagnostic.code,
										`Cannot aggregate ${name}${target.address}: ${result.diagnostic.message}`,
									)
								: result;
						break;
					}
					const label =
						target.declaration &&
						target.declaration.normalizedLabel !==
							normalizeLabel(target.address)
							? target.declaration.label
							: `${name}${target.address}`;
					members.push({
						declarationId: `table:${name}:${target.address}`,
						label,
						normalizedLabel: normalizeLabel(label),
						value: result.value,
						groups: memberships.get(target) ?? [],
						localAccumulationIds: [],
						containsAggregate: false,
						aggregateResultCollection: false,
						sourceOffset: target.source.from,
					});
				}
				if (dependencyError) break;
				const result = aggregate(
					{
						kind: "aggregate",
						function: occurrence.node.fn,
						scope: "table",
						group: occurrence.node.group,
						groupSource: occurrence.node.groupSource,
						filters: [],
						resultCollection: false,
					},
					members,
					cell.source.from,
				);
				if (result.kind !== "success") {
					dependencyError = result;
					break;
				}
				if (occurrence.from === 0 && occurrence.to === expression.length) {
					directAggregate = result;
					break;
				}
				const placeholder = `__quantitiestableaggregate${i}`;
				variables.set(placeholder, result.value);
				expression = `${expression.slice(0, occurrence.from)}${placeholder}${expression.slice(occurrence.to)}`;
			}
			// Aggregate target names are memberships, not coordinate references.
			const remaining = parseExpression(expression);
			let referenceSource = expression;
			if (remaining.kind === "success") {
				if (remaining.node.kind === "aggregate") referenceSource = "";
				else
					for (const occurrence of [...remaining.node.aggregates].reverse())
						referenceSource = `${referenceSource.slice(0, occurrence.from)}${" ".repeat(occurrence.to - occurrence.from)}${referenceSource.slice(occurrence.to)}`;
			}
			for (const match of referenceSource.matchAll(
				/(?<![\p{L}\p{N}_])([\p{L}_][\p{L}\p{N}_]*?)?R(\d+)C(\d+)(?![\p{L}\p{N}_])/giu,
			)) {
				if (dependencyError || directAggregate) break;
				if (match[1] && normalizeSigil(match[1]) !== normalizeSigil(name))
					continue;
				const address = `r${Number(match[2])}c${Number(match[3])}`;
				const target = byAddress.get(address);
				if (!target) {
					dependencyError = failure(
						cell,
						"unknown-cell",
						`Unknown cell ${match[0]}.`,
					);
					break;
				}
				const result = resolve(target, depth + 1);
				height = Math.max(height, 1 + (heights.get(address) ?? 0));
				if (result.kind !== "success") {
					dependencyError =
						result.kind === "error"
							? failure(
									cell,
									result.diagnostic.code,
									`Cannot read ${match[0]}: ${result.diagnostic.message}`,
								)
							: result;
					break;
				}
				variables.set(normalizeSigil(match[0]), result.value);
			}
			outcome =
				dependencyError ??
				directAggregate ??
				evaluate(expression, variables, cell.source.from);
		}
		active.delete(key);
		// A depth failure is path-dependent; never poison a shallower lookup.
		if (
			outcome.kind !== "error" ||
			outcome.diagnostic.code !== "table-reference-depth"
		) {
			results.set(key, outcome);
			heights.set(key, height);
		}
		return outcome;
	}
	return cells.map((cell) => ({ cell, outcome: resolve(cell, 0) }));
}
