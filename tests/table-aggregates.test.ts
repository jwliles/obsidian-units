import { strict as assert } from "node:assert";
import {
	DEFAULT_SETTINGS,
	evaluateCompatibilityExpression,
	formatNumber,
} from "../main";
import { parseAggregate } from "../src/calculations/aggregate";
import type { EvaluationOutcome } from "../src/calculations/types";
import { evaluateDocument } from "../src/document/evaluation-index";
import { MAX_TABLE_REFERENCE_DEPTH } from "../src/document/tables";

const options = {
	formatNumber: (value: number | string, places = 0) =>
		formatNumber(value, 4, places),
	evaluateCompatibility: (
		source: string,
		values: Parameters<typeof evaluateCompatibilityExpression>[1],
	) => evaluateCompatibilityExpression(source, values, DEFAULT_SETTINGS),
};
function document(rows: string[], before = "", after = "") {
	return evaluateDocument(
		`${before}\n\`=table:t\`\n| Item | Value |\n| --- | --- |\n${rows.join("\n")}\n\`=bottom\`\n${after}`,
		options,
	);
}
function cell(rows: string[], row: number, before = "") {
	const entry = document(rows, before)
		.entries()
		.find((entry) => entry.source.tableReference === `tR${row}C2`);
	assert.ok(entry);
	return entry.outcome;
}
function success(outcome: EvaluationOutcome, expected: string) {
	assert.equal(outcome.kind, "success", JSON.stringify(outcome));
	if (outcome.kind === "success") assert.equal(outcome.display, expected);
}
function failure(outcome: EvaluationOutcome, code: string) {
	assert.equal(outcome.kind, "error", JSON.stringify(outcome));
	if (outcome.kind === "error") assert.equal(outcome.diagnostic.code, code);
}
const inputs = ["| A | 1.10:g:a |", "| B | 3.30:g:b |", "| C | 5.50:g:a |"];
for (const [fn, expected] of [
	["sum", "9.90"],
	["avg", "3.30"],
	["count", "3"],
	["min", "1.10"],
	["max", "5.50"],
	["median", "3.30"],
	["list", "tR2C2, tR3C2, tR4C2"],
]) {
	const parsed = parseAggregate(`${fn}t:g`);
	assert.equal(parsed.kind, "success");
	if (parsed.kind === "success") {
		assert.equal(parsed.node.scope, "table");
		assert.equal(parsed.node.fn, fn);
	}
	success(cell([...inputs, `| Result | \`=${fn}t:g\` |`], 5), expected);
}
for (const [expression, expected] of [
	["sumt:g{a}", "6.60"],
	["sumt:g{!a}", "3.30"],
	["sumt:g{a,b}", "9.90"],
	["sumt:g{a}{!b}", "6.60"],
	["sumt:g+avgt:g", "13.20"],
	["sumt:g+R2C2", "11.00"],
	["sum:g+sumt:g", "109.90"],
	["sumt:g{missing}", "0"],
	["countt:g{missing}", "0"],
	["listt:g{missing}", ""],
])
	success(
		cell(
			[...inputs, `| Result | \`=${expression}\` |`],
			5,
			"Existing:g = `=100`",
		),
		expected,
	);
for (const fn of ["avg", "min", "max", "median"])
	failure(
		cell([...inputs, `| Result | \`=${fn}t:g{missing}\` |`], 5),
		"empty-aggregate",
	);
failure(cell([...inputs, "| Result | `=sumt:missing` |"], 5), "unknown-group");
failure(cell([...inputs, "| Result | `=listt:g + 1` |"], 5), "text-arithmetic");
for (const expression of [
	"sumt@g",
	"sumt:>",
	"sumt:g{a,!b}",
	"sumt:g{}",
	"sumtt:g",
])
	assert.equal(parseAggregate(expression).kind, "error", expression);
for (const expression of ["sumt:g", "1 + avgt:g"]) {
	const entries = evaluateDocument(
		`A:g = \`=100\`\n\`=${expression}\``,
		options,
	).entries();
	failure(entries[entries.length - 1].outcome, "table-aggregate-context");
}
// The incoming group never supplies members for a missing table-local group.
failure(
	cell(["| A | 1 |", "| Result | `=sumt:g` |"], 3, "Existing:g = `=100`"),
	"unknown-group",
);

// Selected cells are dependencies; filtering happens before resolving them.
failure(
	cell(["| A | 1:g |", "| Total | Total:g = `=sumt:g` |"], 3),
	"circular-reference",
);
failure(
	cell(["| A | `=R3C2:g` |", "| Total | `=sumt:g` |"], 3),
	"circular-reference",
);
success(
	cell(["| A | 1:g |", "| Total | Total:g:skip = `=sumt:g{!skip}` |"], 3),
	"1",
);
failure(
	cell(
		["| Bad | `=R99C1:g:bad` |", "| Good | 3:g |", "| Total | `=sumt:g` |"],
		4,
	),
	"unknown-cell",
);
success(
	cell(
		[
			"| Bad | `=R99C1:g:bad` |",
			"| Good | 3:g |",
			"| Total | `=sumt:g{!bad}` |",
		],
		4,
	),
	"3",
);
success(
	cell(
		["| Total | `=sumt:g` |", "| Later | `=R4C2 * 2:g` |", "| Base | 4 |"],
		2,
	),
	"8",
);
// Each aggregation edge counts as one dependency, including memoized paths.
for (const reverse of [false, true]) {
	const count = MAX_TABLE_REFERENCE_DEPTH + 2;
	const chain = Array.from({ length: count }, (_, i) =>
		i === count - 1
			? `| Base | 1:g${i} |`
			: `| Link | Link${i}:g${i} = \`=sumt:g${i + 1}\` |`,
	);
	if (reverse) chain.reverse();
	failure(cell(chain, reverse ? count + 1 : 2), "table-reference-depth");
}
const wide = Array.from({ length: 100 }, () => "| Input | 1:g |");
success(cell(["| Total | `=sumt:g` |", ...wide], 2), "100");
// Empty, text and quantity behavior uses the ordinary reducers.
failure(
	cell(["| Heading | `=R1C1:g` |", "| Total | `=sumt:g` |"], 3),
	"text-aggregate",
);
success(
	cell(["| Heading | Name:g = `=R1C1` |", "| Total | `=listt:g` |"], 3),
	"Name",
);
failure(
	cell(["| Distance | Value:g = `=1 m to cm` |", "| Total | `=sumt:g` |"], 3),
	"quantity-aggregate",
);

// Export creates precisely one ordinary record and never transfers memberships.
const isolated = document(
	["| A | 2:g:secret |", "| Total | `=sumt:g` |"],
	"Existing:g = `=7`",
	"Export:g = `=tR3C2`\n`=sum:g`\n`=list:g`\n`=sum:secret`\n`=sum:tR2C2`",
);
const entries = isolated.entries().slice(-5);
success(entries[1].outcome, "9");
success(entries[2].outcome, "Existing, Export");
failure(entries[3].outcome, "unknown-group");
failure(entries[4].outcome, "unknown-group");
// A local label cannot overwrite an incoming ordinary variable or its history.
const sameLabel = document(
	["| Value | Named:ex = `=2` |", "| Local history | `=sumt:Named` |"],
	"Named:g = `=3`",
	"`=Named`\n`=sum:Named`\n`=sum:g`\n`=sum:ex`\n`=tR3C2`",
);
const preserved = sameLabel.entries().slice(-5);
success(preserved[0].outcome, "3");
success(preserved[1].outcome, "3");
success(preserved[2].outcome, "3");
failure(preserved[3].outcome, "unknown-group");
success(preserved[4].outcome, "2");
// Coordinate membership names are not mistaken for direct cell dependencies.
success(cell([...inputs, "| Single | `=sumt:R2C2` |"], 5), "1.10");
success(cell([...inputs, "| Single | `=sumt:tR2C2` |"], 5), "1.10");

console.log("All table-local aggregate tests passed.");
