import { strict as assert } from "node:assert";
import {
	DEFAULT_SETTINGS,
	evaluateCompatibilityExpression,
	formatNumber,
	planMarkerUpdate,
} from "../main";
import { evaluateArithmetic } from "../src/calculations/arithmetic";
import { evaluateDocument } from "../src/document/evaluation-index";
import {
	MAX_TABLE_REFERENCE_DEPTH,
	parseTable,
	splitTableRow,
} from "../src/document/tables";

const options = {
	formatNumber: (value: number | string, places = 0) =>
		formatNumber(value, 4, places),
	evaluateCompatibility: (
		expression: string,
		values: Parameters<typeof evaluateCompatibilityExpression>[1],
	) => evaluateCompatibilityExpression(expression, values, DEFAULT_SETTINGS),
};
function table(rows: string[], name = "sales", marker = "=") {
	return [`\`${marker}table:${name}\``, ...rows, `\`${marker}bottom\``].join(
		"\n",
	);
}
function values(source: string, marker = "=") {
	return evaluateDocument(source, { ...options, marker });
}
function last(source: string, marker = "=") {
	const entries = values(source, marker).entries();
	return entries[entries.length - 1].outcome;
}
function display(source: string) {
	const result = last(source);
	assert.equal(result.kind, "success", JSON.stringify(result));
	return result.kind === "success" ? result.display : "";
}
function error(source: string, code: string) {
	const result = last(source);
	assert.equal(result.kind, "error", JSON.stringify(result));
	if (result.kind === "error") assert.equal(result.diagnostic.code, code);
}

const forward = table([
	"| Item | Total |",
	"| --- | ---: |",
	"| Pens | `=R3C2 + R4C2` |",
	"| Paper | 0.10 |",
	"| Clips | 0.20 |",
]);
assert.equal(display(`${forward}\nTotal = \`=salesR2C2\``), "0.30");
assert.equal(
	display(`${forward}\nTotal:ex = \`=salesR2C2\`\n\`=sum@ex\``),
	"0.30",
);
assert.equal(display(`${forward}\n\`=salesR3C2 + salesR4C2\``), "0.30");
assert.deepEqual(
	values(forward)
		.structures()
		.map((entry) => entry.node.kind),
	["region-table", "region-bottom"],
);
const forwardEntry = values(forward)
	.entries()
	.find((entry) => entry.source.content === "=R3C2 + R4C2");
assert.ok(forwardEntry);
assert.equal(
	forward.slice(forwardEntry.source.from, forwardEntry.source.to),
	"`=R3C2 + R4C2`",
);
assert.equal(forwardEntry.outcome.kind, "success");

// R1C1 is always the top-left displayed cell, even if it looks like a header.
assert.equal(
	display(
		`${table(["| 2 | 3 |", "| --- | --- |", "| 4 | 5 |"])}\n\`=salesR1C1 + salesR2C2\``,
	),
	"7",
);
assert.equal(
	display(`${table(["| | |", "| --- | --- |", "| 4 | 5 |"])}\n\`=salesR2C2\``),
	"5",
);
assert.equal(
	display(`${table(["2 | 3", "--- | ---", "4 | 5"])}\n\`=salesR2C1\``),
	"4",
);

// Incoming ordinary variables are available; later ordinary declarations are not.
assert.equal(
	display(
		`Rate = \`=3\`\n${table(["| Cost |", "| --- |", "| `=Rate * R3C1` |", "| 4 |"])}\n\`=salesR2C1\``,
	),
	"12",
);
const future = values(
	`${table(["| Cost |", "| --- |", "| `=Later` |"])}\nLater = \`=3\``,
);
assert.equal(
	future.entries().find((entry) => entry.source.content === "=Later")?.outcome
		.kind,
	"error",
);
assert.equal(
	values(`Before = \`=salesR2C1\`\n${forward}`).entries()[0].outcome.kind,
	"error",
);

// Table sigils and implicit histories never create ordinary declaration records.
const memberships = table([
	"| A | B |",
	"| --- | --- |",
	"| 1:ex | `=R3C1 * 2:ex` |",
	"| 3:ex | 0 |",
	"| Table total | `=sumt:ex` |",
	"| Members | `=listt:ex` |",
]);
assert.equal(display(`${memberships}\n\`=salesR4C2\``), "10");
assert.equal(
	display(`${memberships}\n\`=salesR5C2\``),
	"salesR2C1, salesR2C2, salesR3C1",
);
error(`${memberships}\n\`=sum@ex\``, "unknown-local-group");
error(`${memberships}\n\`=list:ex\``, "unknown-group");
assert.equal(
	display(`${memberships}\nCopy:ex = \`=salesR2C1\`\n\`=sum:ex\``),
	"1",
);
assert.equal(display(`${memberships}\nNew:ex = \`=7\`\n\`=sum@ex\``), "7");
error(
	`${table(["| A | B |", "| --- | --- |", "| 2 | `=R2C1 * 3` |"])}\n\`=sum:>\``,
	"unknown-region",
);
const namedCell = table([
	"| A |",
	"| --- |",
	"| Named:ex = `=R3C1 + 1` |",
	"| 2 |",
]);
assert.equal(display(`${namedCell}\n\`=salesR2C1 * 2\``), "6");
error(`${namedCell}\n\`=Named\``, "unknown-variable");
error(`${namedCell}\n\`=sum:Named\``, "unknown-group");

// Aggregate reads within tables use the incoming cascade snapshot.
assert.equal(
	display(
		`A:ex = \`=4\`\n${table(["| A |", "| --- |", "| `=sum:ex` |"])}\n\`=salesR2C1\``,
	),
	"4",
);
assert.equal(
	display(
		`A:ex = \`=4\`\n${table(["| A |", "| --- |", "| `=sum@ex` |"])}\nB:ex = \`=2\`\n\`=sum@ex\``,
	),
	"2",
);

// Bounded traversal detects cycles and fails without publishing partial values.
for (const rows of [
	["| A |", "| --- |", "| `=R2C1 + 1` |"],
	["| A |", "| --- |", "| `=R3C1` |", "| `=R2C1` |"],
]) {
	const index = values(table(rows));
	const formulas = index
		.entries()
		.filter((entry) => !entry.source.rawCell && entry.source.tableCell);
	assert.ok(formulas.length);
	for (const entry of formulas) {
		assert.equal(entry.outcome.kind, "error");
		if (entry.outcome.kind === "error")
			assert.equal(entry.outcome.diagnostic.code, "circular-reference");
	}
}
function chain(count: number, backwards = false) {
	const rows = ["| A |", "| --- |"];
	for (let i = 0; i < count; i++)
		rows.push(
			i === (backwards ? 0 : count - 1)
				? "| 1 |"
				: `| \`=R${i + (backwards ? 1 : 3)}C1 + 1\` |`,
		);
	return table(rows);
}
assert.equal(
	display(`${chain(MAX_TABLE_REFERENCE_DEPTH + 1)}\n\`=salesR2C1\``),
	String(MAX_TABLE_REFERENCE_DEPTH + 1),
);
for (const backwards of [false, true]) {
	const count = MAX_TABLE_REFERENCE_DEPTH + 2;
	const index = values(chain(count, backwards));
	const entry = index
		.entries()
		.find(
			(entry) =>
				entry.source.declaration?.label ===
				`salesR${backwards ? count + 1 : 2}C1`,
		);
	assert.ok(entry);
	assert.equal(entry.outcome.kind, "error");
	if (entry.outcome.kind === "error")
		assert.equal(entry.outcome.diagnostic.code, "table-reference-depth");
}
const wide = Array.from({ length: 100 }, (_, i) => `R${i + 3}C1`).join(" + ");
assert.equal(
	display(
		`${table(["| A |", "| --- |", `| \`=${wide}\` |`, ...Array(100).fill("| 1 |")])}\n\`=salesR2C1\``,
	),
	"100",
);
for (const expression of [
	`${"(".repeat(10000)}1${")".repeat(10000)}`,
	`${"-".repeat(10000)}1`,
	Array(10000).fill("1").join("^"),
]) {
	const result = evaluateArithmetic(expression, new Map());
	assert.equal(result.kind, "error");
	if (result.kind === "error") assert.equal(result.code, "arithmetic-depth");
}

// Invalid references and types remain visible errors, not zero or partial math.
for (const [expression, code] of [
	["R99C1", "unknown-cell"],
	["R0C1", "unknown-cell"],
	["R1C1 + 1", "text-arithmetic"],
	["1 / 0", "non-finite-result"],
]) {
	const index = values(
		table(["| Heading |", "| --- |", `| \`=${expression}\` |`]),
	);
	const entry = index
		.entries()
		.find((entry) => entry.source.content === `=${expression}`);
	assert.ok(entry);
	const result = entry.outcome;
	assert.equal(result.kind, "error");
	if (result.kind === "error") assert.equal(result.diagnostic.code, code);
}
assert.equal(
	display(`${table(["| A |", "| --- |", "| `=1 m to cm` |"])}\n\`=salesR2C1\``),
	"100 cm",
);
error(
	`${table(["| A |", "| --- |", "| `=1 m to cm` |"])}\n\`=salesR2C1 + 1\``,
	"unknown-variable",
);
assert.equal(
	display(
		`${table(["| A |", "| --- |", "| 1 |"], "one")}\n${table(["| A |", "| --- |", "| `=oneR2C1 + 2` |"], "two")}\n\`=twoR2C1\``,
	),
	"3",
);

// Rectangular parsing, CRLF offsets, escaped pipes, and excluded source contexts.
assert.deepEqual(
	splitTableRow("| a\\|b | `=1 | value` |", 10).map((cell) => cell.content),
	["a\\|b", "`=1 | value`"],
);
const crlf = forward.replace(/\n/g, "\r\n");
for (const entry of values(crlf).entries()) {
	if (!entry.source.rawCell)
		assert.equal(
			crlf.slice(entry.source.from, entry.source.to),
			`\`${entry.source.content}\``,
		);
}
for (const rows of [
	[],
	["| A |", "| --- |", "| 1 | 2 |"],
	["| A | B |", "| --- |", "| 1 | 2 |"],
	["| A |", "| --- |", "", "| 1 |"],
	["```md", "| A |", "| --- |", "```"],
	["<!--", "| A |", "| --- |", "-->"],
]) {
	assert.equal(values(table(rows)).entries()[0].outcome.kind, "error");
}
assert.equal(parseTable("| A |\n| --- |\n| 1 |", 0, 23, "=").kind, "success");
const nested = values(table(["| A |", "| --- |", "| `=top` |"]));
assert.equal(nested.entries()[0].outcome.kind, "error");
error("`=table:sales`\n| A |\n| --- |", "unclosed-table");
assert.equal(
	values(`${forward}\n${forward}`)
		.entries()
		.find(
			(entry) =>
				entry.outcome.kind === "error" &&
				entry.outcome.diagnostic.code === "duplicate-table-name",
		)?.outcome.kind,
	"error",
);
assert.equal(values(`\`=top\`\n${forward}`).entries()[1].outcome.kind, "error");
assert.equal(
	values("```md\n`=table:x`\n| A |\n| --- |\n`=bottom`\n```").entries().length,
	0,
);

// Marker customization and migration cover table structure and cell formulas.
const custom = table(
	["| A |", "| --- |", "| `~R3C1 + 1` |", "| 2 |"],
	"sales",
	"~",
);
const customResult = last(`${custom}\n\`~salesR2C1\``, "~");
assert.equal(customResult.kind === "success" ? customResult.display : "", "3");
const migration = planMarkerUpdate(forward, "=", "~", DEFAULT_SETTINGS);
assert.equal(migration.changed, 3);
assert.ok(migration.text.includes("`~table:sales`"));
assert.ok(migration.text.includes("`~R3C2 + R4C2`"));
assert.equal(
	display(`${forward.replace("table:sales", "top=table")}\n\`=tableR2C2\``),
	"0.30",
);

// Names preserve underscores and case folding without conflating namespaces.
assert.equal(
	display(
		`${table(["| A |", "| --- |", "| `=my_tableR3C1 + 1` |", "| 2 |"], "My_Table")}\n\`=MY_TABLER2C1\``,
	),
	"3",
);
assert.equal(
	display(
		`${table(["| A |", "| --- |", "| 2 |"], "table1")}\n${table(["| B |", "| --- |", "| 3 |"], "placeholder").replace("table:placeholder", "table")}\n\`=table2R2C1\``,
	),
	"3",
);
assert.equal(
	display(
		`\`=top:sales\`\nA = \`=8\`\n\`=bottom\`\n${forward}\n\`=sum:>sales\``,
	),
	"8",
);
const duplicateInput = `${forward}\n${table(["| A |", "| --- |", "| Leaked:ex = `=99` |"])}\n\`=Leaked\``;
error(duplicateInput, "unknown-variable");
for (const bad of ["1:bad-name", "1:table", "1:"]) {
	const badIndex = values(table(["| A |", "| --- |", `| ${bad} |`]));
	assert.equal(
		badIndex.entries().find((entry) => entry.source.content === bad)?.outcome
			.kind,
		"error",
		bad,
	);
}
const stale = evaluateDocument(
	table(["| A |", "| --- |", "| `=1 + 2` |"], "sales", "~"),
	{ ...options, marker: "~", incorrectMarkers: ["="] },
);
const staleResult = stale
	.entries()
	.find((entry) => entry.source.content === "=1 + 2")?.outcome;
assert.equal(
	staleResult?.kind === "error" ? staleResult.diagnostic.code : "",
	"incorrect-marker",
);
assert.equal(
	display(
		`${table(["| A |", "| --- |", "| `=1 m to cm \\| value` |"])}\n\`=salesR2C1\``,
	),
	"100 cm",
);
assert.equal(
	display(
		`A:ex = \`=4\`\n${table(["| A |", "| --- |", "| `=1 + sum:ex` |"])}\n\`=salesR2C1\``,
	),
	"5",
);
const conflict = values(
	`A:ex = \`=4\`\n${table(["| A |", "| --- |", "| Total:ex = `=sum:ex` |"])}`,
);
const conflictResult = conflict
	.entries()
	.find((entry) => entry.source.content === "=sum:ex")?.outcome;
assert.equal(
	conflictResult?.kind === "success" ? conflictResult.display : "",
	"4",
);

assert.equal(display(`${forward}\n\`=salesR1C1\``), "Item");
// Unqualified coordinates read the latest completed table without stale fallback.
const older = table(["| A | B |", "| --- | --- |", "| 12 | 9 |"], "older");
const newer = table(["| A |", "| --- |", "| 34 |"], "newer");
assert.equal(
	display(`${older}\nCaptured = \`=R2C1\`\n${newer}\n\`=Captured + r2c1\``),
	"46",
);
assert.equal(display(`${older}\n${newer}\n\`=olderR2C2\``), "9");
error(`${older}\n${newer}\n\`=R2C2\``, "unknown-variable");
error(
	`${older}\n${table(["| A |", "| --- |", "| `=R99C1` |"], "failed")}\n\`=R2C1\``,
	"unbound-variable",
);
assert.equal(display(`${older}\n${newer}\n\`=R1C1\``), "A");
error(`${older}\n${newer}\n\`=R1C1 + 1\``, "text-arithmetic");
error(`${older}\n\`=sum:olderR2C1\``, "unknown-group");
error(
	`${older}\n${table(["| A |", "| --- |", "| `=R2C2` |"], "current")}\n\`=currentR2C1\``,
	"unbound-variable",
);

console.log("All table calculation tests passed.");
