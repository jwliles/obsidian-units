import { evaluateArithmetic } from "../calculations/arithmetic";
import type {
	AggregateExpressionNode,
	ScalarExpressionNode,
	StructuralNode,
} from "../calculations/ast";
import { type DecimalValue, ExactDecimal } from "../calculations/decimal";
import { parseDeclaration } from "../calculations/declarations";
import { parseExpression } from "../calculations/expression-parser";
import { normalizeLabel, normalizeSigil } from "../calculations/normalize";
import type {
	DocumentEvaluationIndex,
	EvaluatedDeclaration,
	EvaluatedValue,
	EvaluationContext,
	EvaluationDiagnostic,
	EvaluationOutcome,
	InlineSource,
} from "../calculations/types";
import { scanInlineCode } from "./scanner";
import { evaluateTable, parseTable } from "./tables";

export interface CompatibilityEvaluation {
	kind: "success";
	value: EvaluatedValue;
	display: string;
	consumeTrailingS?: boolean;
}

export interface CompatibilityDiagnostic {
	kind: "error";
	code: string;
	message: string;
}

export interface DocumentEngineOptions {
	formatNumber(value: number | string, minimumDecimalPlaces?: number): string;
	evaluateCompatibility?(
		source: string,
		variables: Map<string, EvaluatedValue>,
	): CompatibilityEvaluation | CompatibilityDiagnostic | null;
	marker?: string;
	incorrectMarkers?: string[];
}

const RESERVED_NAMES = new Set(["top", "bottom", "table"]);
type ErrorOutcome = Extract<EvaluationOutcome, { kind: "error" }>;

export function evaluateDocument(
	sourceText: string,
	options: DocumentEngineOptions,
): DocumentEvaluationIndex {
	const context: EvaluationContext = {
		variables: new Map(),
		variableLabels: new Map(),
		groups: new Map(),
		local: { active: new Map(), completed: new Map(), nextOrdinal: new Map() },
		regional: {
			namedCompleted: new Map(),
			usedNames: new Set(),
			nextOrdinal: 1,
		},
	};
	const records: Array<{ source: InlineSource; outcome: EvaluationOutcome }> =
		[];
	const structures: Array<{ source: InlineSource; node: StructuralNode }> = [];
	const documentDiagnostics: Array<
		EvaluationDiagnostic & { severity: "warning" | "error" }
	> = [];
	const byOffset = new Map<number, EvaluationOutcome>();
	const declarations = new Map<number, InlineSource["declaration"]>();
	const unboundDeclarations = new Map<string, string>();
	const marker = options.marker ?? "=";
	const incorrectMarkers = (options.incorrectMarkers ?? []).filter(
		(candidate) => candidate && candidate !== marker,
	);

	const spans = scanInlineCode(sourceText);
	const tableNames = new Set<string>();
	let tableOrdinal = 0;
	for (let spanIndex = 0; spanIndex < spans.length; spanIndex++) {
		const span = spans[spanIndex];
		const from = span.from;
		const inline: InlineSource = { ...span };
		const trimmedContent = span.content.trimStart();
		if (!trimmedContent.startsWith(marker)) {
			const incorrectMarker = incorrectMarkers.find((candidate) =>
				trimmedContent.startsWith(candidate),
			);
			if (incorrectMarker) {
				const staleExpression = trimmedContent
					.slice(incorrectMarker.length)
					.trim();
				const staleDeclaration = parseDeclaration(
					sourceText.slice(0, from),
					staleExpression,
					from,
				);
				if (staleDeclaration.kind === "success") {
					inline.declaration = staleDeclaration.declaration;
					declarations.set(from, inline.declaration);
					unboundDeclarations.set(
						inline.declaration.normalizedLabel,
						inline.declaration.label,
					);
					add(
						inline,
						diagnostic(
							"incorrect-marker",
							`Incorrect Quantities marker "${incorrectMarker}". This vault uses "${marker}".`,
							from,
						),
					);
					continue;
				}
			}
			add(inline, { kind: "not-applicable" });
			continue;
		}

		const expressionSource = trimmedContent.slice(marker.length).trim();
		const parsedDeclaration = parseDeclaration(
			sourceText.slice(0, from),
			expressionSource,
			from,
		);
		if (parsedDeclaration.kind === "error") {
			inline.declarationDiagnostic = parsedDeclaration.diagnostic;
			add(inline, { kind: "error", diagnostic: parsedDeclaration.diagnostic });
			continue;
		}
		if (parsedDeclaration.kind === "success") {
			inline.declaration = parsedDeclaration.declaration;
			declarations.set(from, inline.declaration);
		}

		const structural = !inline.declaration
			? parseStructural(expressionSource)
			: undefined;
		if (structural) {
			if (structural.kind === "region-table") {
				if (!isStandaloneMarker(sourceText, inline)) {
					add(
						inline,
						diagnostic(
							"table-structure",
							"Put the table marker on its own line.",
							from,
						),
					);
					continue;
				}
				if (context.regional.active) {
					add(
						inline,
						diagnostic(
							"region-already-open",
							'A region is already active; close it with "bottom" before opening a table.',
							from,
						),
					);
					continue;
				}
				let name = structural.name;
				if (!name) {
					do {
						name = `table${++tableOrdinal}`;
					} while (tableNames.has(name));
				}
				const duplicate = tableNames.has(name);
				tableNames.add(name);
				let end = spanIndex + 1;
				while (end < spans.length) {
					const content = spans[end].content.trimStart();
					if (
						content.startsWith(marker) &&
						parseStructural(content.slice(marker.length).trim())?.kind ===
							"region-bottom" &&
						isStandaloneMarker(sourceText, spans[end])
					)
						break;
					end++;
				}
				const close = spans[end];
				const contentFrom = sourceText.indexOf("\n", inline.to);
				const closeLine = close
					? sourceText.lastIndexOf("\n", close.from - 1) + 1
					: sourceText.length;
				const parsedTable = parseTable(
					sourceText,
					contentFrom < 0 ? inline.to : contentFrom + 1,
					closeLine,
					marker,
					incorrectMarkers,
				);
				const nested = spans.slice(spanIndex + 1, end).filter((item) => {
					const node = parseStructural(
						item.content.trim().slice(marker.length).trim(),
					);
					return (
						item.content.trimStart().startsWith(marker) &&
						node &&
						node.kind !== "region-bottom"
					);
				});
				if (
					duplicate ||
					!close ||
					nested.length ||
					parsedTable.kind === "error"
				) {
					const message = duplicate
						? `Table "${name}" has already been used.`
						: !close
							? 'Table must be closed with "bottom".'
							: nested.length
								? "Regions cannot nest inside a table."
								: parsedTable.kind === "error"
									? parsedTable.message
									: "Malformed table.";
					const error = diagnostic(
						duplicate
							? "duplicate-table-name"
							: !close
								? "unclosed-table"
								: nested.length
									? "region-already-open"
									: "table-structure",
						message,
						from,
					);
					add(inline, error);
					for (let i = spanIndex + 1; i < end; i++)
						add(
							spans[i],
							diagnostic("table-structure", message, spans[i].from),
						);
					if (close)
						add(close, diagnostic("table-structure", message, close.from));
					spanIndex = end;
					continue;
				}
				structures.push({ source: inline, node: structural });
				add(inline, { kind: "not-applicable" });
				const incomingLocal = new Map(context.local.active);
				const localReads = new Map<number, string[]>();
				// Freeze incoming variables and aggregate state while resolving table dependencies.
				const resolved = evaluateTable(
					parsedTable.cells,
					name,
					(expression, variables, offset) => {
						const parsed = parseExpression(expression);
						if (parsed.kind === "error")
							return diagnostic(parsed.code, parsed.message, offset);
						const tableContext = {
							...context,
							variables,
							latestTableCells: undefined,
						};
						if (parsed.node.kind === "aggregate") {
							if (parsed.node.scope === "local")
								localReads.set(offset, [parsed.node.group]);
							return evaluateAggregate(
								parsed.node,
								tableContext,
								options,
								offset,
							);
						}
						const scalar = evaluateScalar(
							parsed.node,
							tableContext,
							options,
							offset,
						);
						localReads.set(offset, scalar.localGroups);
						return scalar.outcome;
					},
					context.variables,
					(node, members, offset) =>
						aggregateMembers(node, members, options, offset),
				);
				for (const { cell, outcome } of resolved) {
					const cellSource = cell.source;
					const label = `${name}${cell.address}`;
					cellSource.tableReference = label;
					const declaration = cell.declaration ?? {
						label,
						normalizedLabel: normalizeSigil(label),
						groups: [],
						expressionSource: cell.expression,
						sourceOffset: cellSource.from,
					};
					if (declaration.normalizedLabel === normalizeLabel(cell.address)) {
						declaration.label = label;
						declaration.normalizedLabel = normalizeSigil(label);
					}
					if (
						cell.error ||
						!cell.literal ||
						cell.declaration ||
						(outcome.kind === "success" && outcome.value.kind === "number")
					) {
						cellSource.declaration = declaration;
						declarations.set(cellSource.from, declaration);
						if (outcome.kind === "success") {
							for (const group of localReads.get(cellSource.from) ?? []) {
								if (
									context.local.active.get(group) === incomingLocal.get(group)
								)
									completeLocalAccumulation(group, context, cellSource.from);
							}

							context.variables.set(normalizeSigil(label), outcome.value);
							context.variableLabels.set(normalizeSigil(label), label);
						} else {
							unboundDeclarations.set(normalizeSigil(label), label);
						}
					} else if (outcome.kind === "success") {
						// Labels and empty cells are readable without joining numeric groups.
						context.variables.set(normalizeSigil(label), outcome.value);
						context.variableLabels.set(normalizeSigil(label), label);
					}
					add(cellSource, outcome);
				}
				context.latestTableCells = new Map(
					resolved.map(({ cell, outcome }) => [
						normalizeSigil(cell.address),
						outcome,
					]),
				);
				structures.push({ source: close, node: { kind: "region-bottom" } });
				add(close, { kind: "not-applicable" });
				spanIndex = end;
				continue;
			}
			const structuralError = applyStructural(structural, context, from);
			if (structuralError) {
				documentDiagnostics.push({
					...structuralError.diagnostic,
					severity: "error",
				});
				add(inline, structuralError);
			} else {
				structures.push({ source: inline, node: structural });
				add(inline, { kind: "not-applicable" });
			}
			continue;
		}

		const parsedExpression = parseExpression(expressionSource);
		let outcome: EvaluationOutcome;
		let containsAggregate = false;
		let localGroupsToClose: string[] = [];
		if (parsedExpression.kind === "error") {
			outcome = diagnostic(
				parsedExpression.code,
				parsedExpression.message,
				from,
			);
		} else if (parsedExpression.node.kind === "aggregate") {
			containsAggregate = true;
			outcome = evaluateAggregate(
				parsedExpression.node,
				context,
				options,
				from,
			);
			localGroupsToClose =
				parsedExpression.node.scope === "local"
					? [parsedExpression.node.group]
					: [];
			if (
				inline.declaration &&
				aggregateConflictsWithDeclaration(
					parsedExpression.node,
					inline.declaration,
				) &&
				outcome.kind === "success"
			) {
				outcome = diagnostic(
					"aggregate-group-membership",
					"An aggregate result cannot join the group it is currently aggregating.",
					from,
				);
			}
		} else {
			containsAggregate = parsedExpression.node.aggregates.length > 0;
			if (
				inline.declaration &&
				!context.variables.has(inline.declaration.normalizedLabel) &&
				referencesLabel(expressionSource, inline.declaration.normalizedLabel)
			) {
				outcome = diagnostic(
					"circular-reference",
					`Declaration "${inline.declaration.label}" cannot reference itself before it has a value.`,
					from,
				);
				add(inline, outcome);
				unboundDeclarations.set(
					inline.declaration.normalizedLabel,
					inline.declaration.label,
				);
				continue;
			}
			const reserved = reservedIdentifier(expressionSource);
			if (reserved) {
				outcome = diagnostic(
					"reserved-identifier",
					`"${reserved}" is reserved for regional structure.`,
					from,
				);
			} else {
				const scalar = evaluateScalar(
					parsedExpression.node,
					context,
					options,
					from,
				);
				const unbound =
					scalar.outcome.kind === "error" &&
					scalar.outcome.diagnostic.code === "unknown-variable"
						? Array.from(unboundDeclarations.entries()).find(([name]) =>
								referencesLabel(expressionSource, name),
							)
						: undefined;
				outcome = unbound
					? diagnostic(
							"unbound-variable",
							`Variable "${unbound[1]}" is declared but has no calculated value.`,
							from,
						)
					: scalar.outcome;
				localGroupsToClose = scalar.localGroups;
			}
		}

		if (inline.declaration && parsedExpression.kind === "success") {
			const declaration = inline.declaration;
			const conflicts =
				parsedExpression.node.kind === "scalar"
					? parsedExpression.node.aggregates.some((item) =>
							aggregateConflictsWithDeclaration(item.node, declaration),
						)
					: false;
			if (conflicts && outcome.kind === "success") {
				outcome = diagnostic(
					"aggregate-group-membership",
					"An aggregate result cannot join a group it is currently aggregating.",
					from,
				);
			}
		}

		if (outcome.kind === "success") {
			for (const group of Array.from(new Set(localGroupsToClose))) {
				completeLocalAccumulation(
					group,
					context,
					from,
					inline.declaration
						? `declaration@${inline.declaration.sourceOffset}`
						: undefined,
				);
			}
		}

		if (inline.declaration) {
			if (outcome.kind === "success") {
				const rootAggregateFunction =
					parsedExpression.kind === "success" &&
					parsedExpression.node.kind === "aggregate"
						? parsedExpression.node.function
						: undefined;
				const aggregateResultCollection =
					parsedExpression.kind === "success" &&
					parsedExpression.node.kind === "aggregate" &&
					parsedExpression.node.resultCollection;
				const member = declare(
					inline.declaration,
					outcome.value,
					context,
					containsAggregate,
					rootAggregateFunction,
					aggregateResultCollection,
				);
				updateLocalAccumulations(member, context);
				if (context.regional.active)
					context.regional.active.members.push(member);
				unboundDeclarations.delete(inline.declaration.normalizedLabel);
			} else {
				unboundDeclarations.set(
					inline.declaration.normalizedLabel,
					inline.declaration.label,
				);
			}
		}
		add(inline, outcome);
	}

	completeAllLocalAccumulations(context, sourceText.length);
	if (context.regional.active) {
		documentDiagnostics.push({
			code: "unclosed-region",
			message: "Region opened here remains active at end of file.",
			offset: context.regional.active.openedAt,
			severity: "warning",
		});
	}

	return {
		outcomeAt: (offset) => byOffset.get(offset),
		declarationAt: (offset) => declarations.get(offset),
		entries: () => records,
		structures: () => structures,
		diagnostics: () => documentDiagnostics,
	};

	function add(source: InlineSource, outcome: EvaluationOutcome) {
		records.push({ source, outcome });
		byOffset.set(source.from, outcome);
	}
}

function parseStructural(source: string): StructuralNode | undefined {
	const normalized = source.normalize("NFKC").trim().toLocaleLowerCase();
	if (normalized === "top") return { kind: "region-top" };
	if (normalized === "table") return { kind: "region-table" };
	// Retain the declaration spelling used in the table design discussion.
	if (/^top\s*=\s*table$/iu.test(source.trim()))
		return { kind: "region-table", name: "table", nameSource: "table" };
	const namedTable = source.trim().match(/^table\s*[:=]\s*(.+)$/iu);
	if (namedTable && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(namedTable[1].trim())) {
		const nameSource = namedTable[1].trim();
		const name = normalizeSigil(nameSource);
		if (!RESERVED_NAMES.has(name) || name === "table")
			return { kind: "region-table", name, nameSource };
	}
	const namedTop = source.trim().match(/^top\s*:\s*(.+)$/iu);
	if (namedTop) {
		const nameSource = namedTop[1].trim();
		const name = normalizeRegionalName(nameSource);
		if (name && !RESERVED_NAMES.has(name))
			return { kind: "region-top", name, nameSource };
	}
	if (normalized === "bottom") return { kind: "region-bottom" };
	return undefined;
}

function isStandaloneMarker(source: string, span: InlineSource): boolean {
	const lineStart = source.lastIndexOf("\n", span.from - 1) + 1;
	const nextLine = source.indexOf("\n", span.to);
	return (
		!source.slice(lineStart, span.from).trim() &&
		/^\s*(?:<!--.*-->\s*)?$/.test(
			source.slice(span.to, nextLine < 0 ? source.length : nextLine),
		)
	);
}

function applyStructural(
	node: StructuralNode,
	context: EvaluationContext,
	offset: number,
): ErrorOutcome | undefined {
	if (node.kind === "region-top") {
		if (context.regional.active)
			return diagnostic(
				"region-already-open",
				'A region is already active; close it with "bottom" before opening another.',
				offset,
			);
		if (node.name && context.regional.usedNames.has(node.name))
			return diagnostic(
				"duplicate-region-name",
				`Region "${node.nameSource}" has already been used.`,
				offset,
			);
		const ordinal = context.regional.nextOrdinal++;
		context.regional.active = {
			id: `region:${ordinal}`,
			ordinal,
			status: "active",
			members: [],
			openedAt: offset,
			name: node.name,
			nameSource: node.nameSource,
		};
		if (node.name) context.regional.usedNames.add(node.name);
		return undefined;
	}
	if (!context.regional.active)
		return diagnostic("region-not-open", "No region is active.", offset);
	context.regional.active.status = "completed";
	context.regional.active.closedAt = offset;
	context.regional.latestCompleted = context.regional.active;
	if (context.regional.active.name)
		context.regional.namedCompleted.set(
			context.regional.active.name,
			context.regional.active,
		);
	context.regional.active = undefined;
	return undefined;
}

function evaluateScalar(
	node: ScalarExpressionNode,
	context: EvaluationContext,
	options: DocumentEngineOptions,
	offset: number,
): { outcome: EvaluationOutcome; localGroups: string[] } {
	let source = node.source;
	const variables = new Map(context.variables);

	const localGroups: string[] = [];
	for (let index = node.aggregates.length - 1; index >= 0; index--) {
		const occurrence = node.aggregates[index];
		const aggregate = evaluateAggregate(
			{
				kind: "aggregate",
				function: occurrence.node.fn,
				scope: occurrence.node.scope,
				group: occurrence.node.group,
				groupSource: occurrence.node.groupSource,
				filters: occurrence.node.filters,
				resultCollection: occurrence.node.resultCollection,
			},
			context,
			options,
			offset,
		);
		if (aggregate.kind !== "success")
			return { outcome: aggregate, localGroups: [] };
		if (aggregate.value.kind === "text")
			return {
				outcome: diagnostic(
					"text-arithmetic",
					"A list result cannot be embedded in arithmetic.",
					offset,
				),
				localGroups: [],
			};
		const placeholder = `__quantitiesaggregate${index}`;
		variables.set(placeholder, aggregate.value);
		source = `${source.slice(0, occurrence.from)}${placeholder}${source.slice(occurrence.to)}`;
		if (occurrence.node.scope === "local")
			localGroups.push(occurrence.node.group);
	}

	if (context.latestTableCells) {
		for (const match of source.matchAll(
			/(?<![\p{L}\p{N}_])R\d+C\d+(?![\p{L}\p{N}_])/giu,
		)) {
			const address = normalizeSigil(match[0]);
			const cell = context.latestTableCells.get(address);
			if (cell?.kind === "success") variables.set(address, cell.value);
			else
				return {
					outcome: diagnostic(
						cell ? "unbound-variable" : "unknown-variable",
						cell
							? `Cell "${match[0]}" has no calculated value in the latest completed table.`
							: `Unknown cell "${match[0]}" in the latest completed table.`,
						offset,
					),
					localGroups: [],
				};
		}
	}

	if (!node.aggregates.length) {
		const directValue =
			variables.get(normalizeSigil(source.trim())) ??
			variables.get(normalizeLabel(source.trim()));
		if (directValue?.kind === "text" || directValue?.kind === "quantity")
			return {
				outcome: {
					kind: "success",
					value: directValue,
					display:
						directValue.kind === "text"
							? directValue.value
							: `${options.formatNumber(directValue.exact ?? directValue.value)} ${directValue.unit}`,
				},
				localGroups,
			};
		const compatibility = options.evaluateCompatibility?.(source, variables);
		if (compatibility?.kind === "success")
			return {
				outcome: {
					kind: "success",
					value: compatibility.value,
					display: compatibility.display,
					consumeTrailingS: compatibility.consumeTrailingS,
				},
				localGroups,
			};
		if (compatibility?.kind === "error")
			return {
				outcome: diagnostic(compatibility.code, compatibility.message, offset),
				localGroups: [],
			};
	}
	const referencedText = Array.from(variables.entries()).find(
		([name, value]) => value.kind === "text" && referencesLabel(source, name),
	);
	if (referencedText)
		return {
			outcome: diagnostic(
				"text-arithmetic",
				`Text variable "${context.variableLabels.get(referencedText[0]) ?? referencedText[0]}" cannot be used in arithmetic.`,
				offset,
			),
			localGroups: [],
		};
	const arithmetic = evaluateArithmetic(
		source.replace(/\s*=\s*$/, ""),
		variables,
		context.variableLabels,
	);
	if (arithmetic.kind === "error")
		return {
			outcome: diagnostic(arithmetic.code, arithmetic.message, offset),
			localGroups: [],
		};
	return {
		outcome: {
			kind: "success",
			value: {
				kind: "number",
				value: arithmetic.value,
				exact: arithmetic.exact,
				decimalPlaces: arithmetic.decimalPlaces,
			},
			display: options.formatNumber(arithmetic.exact, arithmetic.decimalPlaces),
		},
		localGroups,
	};
}

function reservedIdentifier(expression: string): string | undefined {
	const normalized = expression.normalize("NFKC").toLocaleLowerCase();
	for (const name of RESERVED_NAMES) {
		const match = normalized.match(
			new RegExp(
				`(^|[^\\p{L}\\p{N}_])(${name})(?!\\s+\\p{L})(?=$|[^\\p{L}\\p{N}_])`,
				"u",
			),
		);
		if (match) return match[2];
	}
	return undefined;
}

function aggregateConflictsWithDeclaration(
	node: AggregateExpressionNode | { scope: string; group: string },
	declaration: NonNullable<InlineSource["declaration"]>,
): boolean {
	return (
		node.scope !== "regional" &&
		[declaration.normalizedLabel, ...declaration.groups].includes(node.group)
	);
}

function referencesLabel(expression: string, normalizedLabel: string): boolean {
	const escaped = normalizedLabel
		.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
		.replace(/\s+/g, "\\s+");
	return new RegExp(
		`(^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`,
		"iu",
	).test(expression.normalize("NFKC").toLocaleLowerCase());
}

function declare(
	declaration: NonNullable<InlineSource["declaration"]>,
	value: EvaluatedValue,
	context: EvaluationContext,
	containsAggregate: boolean,
	rootAggregateFunction?: AggregateExpressionNode["function"],
	aggregateResultCollection = false,
): EvaluatedDeclaration {
	const declarationId = `declaration@${declaration.sourceOffset}`;
	const provenance = {
		declarationIds: Array.from(
			new Set([...(value.provenance?.declarationIds ?? []), declarationId]),
		),
		sourceOffsets: Array.from(
			new Set([
				...(value.provenance?.sourceOffsets ?? []),
				declaration.sourceOffset,
			]),
		),
		localAccumulationIds: value.provenance?.localAccumulationIds ?? [],
	};
	const declaredValue: EvaluatedValue = { ...value, provenance };
	context.variables.set(declaration.normalizedLabel, declaredValue);
	context.variableLabels.set(declaration.normalizedLabel, declaration.label);
	const memberships = Array.from(
		new Set([declaration.normalizedLabel, ...declaration.groups]),
	);
	const member: EvaluatedDeclaration = {
		declarationId,
		label: declaration.label,
		normalizedLabel: declaration.normalizedLabel,
		value: declaredValue,
		groups: memberships,
		localAccumulationIds: [],
		containsAggregate,
		rootAggregateFunction,
		aggregateResultCollection,
		sourceOffset: declaration.sourceOffset,
	};
	for (const group of memberships) {
		const members = context.groups.get(group) ?? [];
		members.push(member);
		context.groups.set(group, members);
	}
	return member;
}

function updateLocalAccumulations(
	member: EvaluatedDeclaration,
	context: EvaluationContext,
) {
	for (const group of member.groups) {
		let accumulation = context.local.active.get(group);
		if (!accumulation) {
			const ordinal = context.local.nextOrdinal.get(group) ?? 1;
			context.local.nextOrdinal.set(group, ordinal + 1);
			accumulation = {
				id: `local:${group}:${ordinal}`,
				group,
				ordinal,
				status: "active",
				members: [],
				openedAt: member.sourceOffset,
			};
			context.local.active.set(group, accumulation);
		}
		accumulation.members.push(member);
		member.localAccumulationIds.push(accumulation.id);
		const provenance = member.value.provenance;
		if (
			provenance &&
			!provenance.localAccumulationIds.includes(accumulation.id)
		)
			provenance.localAccumulationIds.push(accumulation.id);
	}
}

function completeLocalAccumulation(
	group: string,
	context: EvaluationContext,
	offset: number,
	declarationId?: string,
) {
	const accumulation = context.local.active.get(group);
	if (!accumulation) return;
	accumulation.status = "completed";
	accumulation.closedAt = offset;
	accumulation.closedByDeclarationId = declarationId;
	context.local.active.delete(group);
	const completed = context.local.completed.get(group) ?? [];
	completed.push(accumulation);
	context.local.completed.set(group, completed);
}

function completeAllLocalAccumulations(
	context: EvaluationContext,
	offset: number,
) {
	for (const group of Array.from(context.local.active.keys()))
		completeLocalAccumulation(group, context, offset);
}

function evaluateAggregate(
	node: AggregateExpressionNode,
	context: EvaluationContext,
	options: DocumentEngineOptions,
	offset: number,
): EvaluationOutcome {
	if (node.scope === "table")
		return diagnostic(
			"table-aggregate-context",
			"Table aggregates are only available inside a table region.",
			offset,
		);
	if (node.scope === "regional") {
		let region: EvaluationContext["regional"]["active"];
		if (node.group) {
			region = context.regional.namedCompleted.get(node.group);
			if (!region) {
				if (context.regional.active?.name === node.group)
					return diagnostic(
						"region-not-completed",
						`Region "${node.groupSource}" is still active; use ":>" until it is closed.`,
						offset,
					);
				return diagnostic(
					"unknown-region",
					`Unknown completed region "${node.groupSource}".`,
					offset,
				);
			}
		} else {
			region = context.regional.active ?? context.regional.latestCompleted;
			if (!region)
				return diagnostic(
					"unknown-region",
					"No active or completed region is available.",
					offset,
				);
		}
		const candidates = node.resultCollection
			? region.members.filter(
					(member) =>
						member.rootAggregateFunction === node.function &&
						!member.aggregateResultCollection,
				)
			: region.members.filter((member) => !member.containsAggregate);
		return aggregateMembers(node, candidates, options, offset);
	}
	if (node.scope === "local") {
		const active = context.local.active.get(node.group);
		const completed = context.local.completed.get(node.group);
		const accumulation = active ?? completed?.[completed.length - 1];
		if (!accumulation)
			return diagnostic(
				"unknown-local-group",
				`Unknown local group "${node.groupSource}".`,
				offset,
			);
		return aggregateMembers(node, accumulation.members, options, offset);
	}
	if (!context.groups.has(node.group))
		return diagnostic(
			"unknown-group",
			`Unknown group "${node.groupSource}".`,
			offset,
		);
	return aggregateMembers(
		node,
		context.groups.get(node.group) ?? [],
		options,
		offset,
	);
}

function aggregateMembers(
	node: AggregateExpressionNode,
	initialMembers: EvaluatedDeclaration[],
	options: DocumentEngineOptions,
	offset: number,
): EvaluationOutcome {
	let members = Array.from(
		new Map(
			initialMembers.map((member) => [member.declarationId, member]),
		).values(),
	);
	members = members.filter((member) =>
		node.filters.every((filter) => {
			const matches = filter.sigils.some((sigil) =>
				member.groups.includes(sigil),
			);
			return filter.negated ? !matches : matches;
		}),
	);
	if (node.function === "list") {
		const value = members.map((member) => member.label).join(", ");
		return {
			kind: "success",
			value: {
				kind: "text",
				value,
				provenance: memberProvenance(members, node),
			},
			display: value,
		};
	}
	const text = members.find((member) => member.value.kind === "text");
	if (text)
		return diagnostic(
			"text-aggregate",
			`Numeric aggregate contains text declaration "${text.label}".`,
			offset,
		);
	const quantity = members.find((member) => member.value.kind === "quantity");
	if (quantity)
		return diagnostic(
			"quantity-aggregate",
			`Aggregate contains unit-bearing declaration "${quantity.label}".`,
			offset,
		);
	const values = members.map(
		(member) =>
			new ExactDecimal(
				member.value.kind === "text"
					? 0
					: (member.value.exact ?? member.value.value.toString()),
			),
	);
	const decimalPlaces =
		node.function === "count"
			? 0
			: members.reduce(
					(maximum, member) =>
						member.value.kind === "number"
							? Math.max(maximum, member.value.decimalPlaces)
							: maximum,
					0,
				);
	let value: DecimalValue;
	switch (node.function) {
		case "count":
			value = new ExactDecimal(values.length);
			break;
		case "sum":
			value = values.reduce((sum, item) => sum.plus(item), new ExactDecimal(0));
			break;
		case "avg":
			if (!values.length)
				return diagnostic(
					"empty-aggregate",
					"Cannot average an empty selection.",
					offset,
				);
			value = values
				.reduce((sum, item) => sum.plus(item), new ExactDecimal(0))
				.dividedBy(values.length);
			break;
		case "median": {
			if (!values.length)
				return diagnostic(
					"empty-aggregate",
					"Cannot take the median of an empty selection.",
					offset,
				);
			const sorted = [...values].sort((a, b) => a.comparedTo(b));
			const middle = Math.floor(sorted.length / 2);
			value =
				sorted.length % 2
					? sorted[middle]
					: sorted[middle - 1].plus(sorted[middle]).dividedBy(2);
			break;
		}
		case "min":
		case "max":
			if (!values.length)
				return diagnostic(
					"empty-aggregate",
					`Cannot take ${node.function} of an empty selection.`,
					offset,
				);
			value = values.reduce((selected, item) =>
				node.function === "min"
					? item.lessThan(selected)
						? item
						: selected
					: item.greaterThan(selected)
						? item
						: selected,
			);
			break;
	}
	const exact = value.isZero() ? "0" : value.toString();
	const provenance = memberProvenance(members, node);
	return {
		kind: "success",
		value: {
			kind: "number",
			value: Number(exact),
			exact,
			decimalPlaces,
			provenance,
		},
		display: options.formatNumber(exact, decimalPlaces),
	};
}

function memberProvenance(
	members: EvaluatedDeclaration[],
	node: AggregateExpressionNode,
) {
	return {
		declarationIds: Array.from(
			new Set(
				members.flatMap(
					(member) =>
						member.value.provenance?.declarationIds ?? [member.declarationId],
				),
			),
		),
		sourceOffsets: Array.from(
			new Set(
				members.flatMap(
					(member) =>
						member.value.provenance?.sourceOffsets ?? [member.sourceOffset],
				),
			),
		),
		localAccumulationIds: Array.from(
			new Set(members.flatMap((member) => member.localAccumulationIds)),
		).filter(
			(id) => node.scope !== "local" || id.startsWith(`local:${node.group}:`),
		),
	};
}

function normalizeRegionalName(value: string): string {
	const normalized = /\s/u.test(value)
		? normalizeLabel(value)
		: normalizeSigil(value);
	return normalized && !/[=:{},!|`+\-*/^()[\]]/u.test(normalized)
		? normalized
		: "";
}

function diagnostic(
	code: string,
	message: string,
	offset: number,
): ErrorOutcome {
	return { kind: "error", diagnostic: { code, message, offset } };
}
