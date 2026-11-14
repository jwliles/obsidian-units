export interface ValueProvenance {
	declarationIds: string[];
	sourceOffsets: number[];
	localAccumulationIds: string[];
}

export type EvaluatedValue =
	| {
			kind: "number";
			value: number;
			exact?: string;
			decimalPlaces: number;
			provenance?: ValueProvenance;
	  }
	| {
			kind: "quantity";
			value: number;
			exact?: string;
			unit: string;
			dimension: string;
			provenance?: ValueProvenance;
	  }
	| { kind: "text"; value: string; provenance?: ValueProvenance };

export interface EvaluationDiagnostic {
	code: string;
	message: string;
	offset: number;
}

export type EvaluationOutcome =
	| {
			kind: "success";
			value: EvaluatedValue;
			display: string;
			consumeTrailingS?: boolean;
	  }
	| { kind: "error"; diagnostic: EvaluationDiagnostic }
	| { kind: "not-applicable" };

export interface Declaration {
	label: string;
	normalizedLabel: string;
	groups: string[];
	expressionSource: string;
	sourceOffset: number;
}

export interface EvaluatedDeclaration {
	declarationId: string;
	label: string;
	normalizedLabel: string;
	value: EvaluatedValue;
	groups: string[];
	localAccumulationIds: string[];
	containsAggregate: boolean;
	rootAggregateFunction?: import("./aggregate").AggregateFunction;
	aggregateResultCollection: boolean;
	sourceOffset: number;
}

export interface RegionalAccumulation {
	id: string;
	ordinal: number;
	status: "active" | "completed";
	members: EvaluatedDeclaration[];
	openedAt: number;
	closedAt?: number;
	name?: string;
	nameSource?: string;
}

export interface LocalAccumulation {
	id: string;
	group: string;
	ordinal: number;
	status: "active" | "completed";
	members: EvaluatedDeclaration[];
	openedAt: number;
	closedAt?: number;
	closedByDeclarationId?: string;
}

export interface EvaluationContext {
	/** Unqualified coordinates resolve against the latest completed table only. */
	latestTableCells?: Map<string, EvaluationOutcome>;
	variables: Map<string, EvaluatedValue>;
	variableLabels: Map<string, string>;
	groups: Map<string, EvaluatedDeclaration[]>;
	local: LocalEvaluationContext;
	regional: RegionalEvaluationContext;
}

export interface LocalEvaluationContext {
	active: Map<string, LocalAccumulation>;
	completed: Map<string, LocalAccumulation[]>;
	nextOrdinal: Map<string, number>;
}

export interface RegionalEvaluationContext {
	active?: RegionalAccumulation;
	latestCompleted?: RegionalAccumulation;
	namedCompleted: Map<string, RegionalAccumulation>;
	usedNames: Set<string>;
	nextOrdinal: number;
}

export interface InlineSource {
	from: number;
	to: number;
	content: string;
	/** Synthetic source entry for an unwrapped table cell, not an inline code span. */
	rawCell?: boolean;
	tableCell?: boolean;
	/** Stable positional lookup for table results rendered inside editor widgets. */
	tableReference?: string;
	declaration?: Declaration;
	declarationDiagnostic?: EvaluationDiagnostic;
}

export interface DocumentEvaluationIndex {
	outcomeAt(sourceOffset: number): EvaluationOutcome | undefined;
	declarationAt(sourceOffset: number): Declaration | undefined;
	entries(): ReadonlyArray<{
		source: InlineSource;
		outcome: EvaluationOutcome;
	}>;
	structures(): ReadonlyArray<{
		source: InlineSource;
		node: import("./ast").StructuralNode;
	}>;
	diagnostics(): ReadonlyArray<
		EvaluationDiagnostic & { severity: "warning" | "error" }
	>;
}
