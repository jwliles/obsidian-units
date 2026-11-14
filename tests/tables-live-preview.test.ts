import { strict as assert } from "node:assert";
import { evaluateDocument } from "../src/document/evaluation-index";
import {
	identifyTableResult,
	refreshTableResults,
} from "../src/document/table-rendering";

class RetainedResult {
	textContent = "25";
	className = "obsidian-quantities-result";
	private attributes = new Map<string, string>();
	setAttribute(name: string, value: string) {
		this.attributes.set(name, value);
	}
	getAttribute(name: string) {
		return this.attributes.get(name) ?? null;
	}
}
const source = [
	"`=table`",
	"",
	"| Cost | Qty | Total |",
	"| --- | --- | --- |",
	"| 3.42 | 17.12 | `=R2C1 + R2C2` |",
	"| 5 | 5 | `=R3C1 * R3C2` |",
	"",
	"`=bottom`",
].join("\n");
const evaluate = (text: string) =>
	evaluateDocument(text, { formatNumber: (value) => String(value) });
const original = evaluate(source);
const formula = original
	.entries()
	.find((entry) => entry.source.tableReference === "table1R3C3");
assert.ok(formula);
const retained = new RetainedResult();
identifyTableResult(
	retained as unknown as HTMLElement,
	formula.source,
	"unit-tests.md",
);
const transcluded = new RetainedResult();
identifyTableResult(
	transcluded as unknown as HTMLElement,
	formula.source,
	"other-note.md",
);
const root = {
	querySelectorAll: () => [retained, transcluded],
} as unknown as HTMLElement;

// Obsidian retains this very same rendered span when another table cell changes.
const edited = source.replace("| 5 | 5 |", "| 5 | 6 |");
refreshTableResults(root, evaluate(edited), "unit-tests.md");
assert.equal(retained.textContent, "30");
assert.equal(retained.className, "obsidian-quantities-result");
assert.equal(
	transcluded.textContent,
	"25",
	"Embedded notes keep their own context",
);

// Repeated edits and document offsets moving do not invalidate coordinate lookup.
refreshTableResults(
	root,
	evaluate(
		`An inserted paragraph.\n\n${edited.replace("| 5 | 6 |", "| 5 | 7 |")}`,
	),
	"unit-tests.md",
);
assert.equal(retained.textContent, "35");
refreshTableResults(
	root,
	evaluate(edited.replace("| 5 | 6 |", "| 5 | text |")),
	"unit-tests.md",
);
assert.equal(retained.className, "obsidian-quantities-error");
assert.match(retained.textContent, /Text variable/);
refreshTableResults(root, evaluate(edited), "unit-tests.md");
assert.equal(retained.textContent, "30");
assert.equal(retained.className, "obsidian-quantities-result");
refreshTableResults(root, evaluate("No table remains."), "unit-tests.md");
assert.equal(retained.className, "obsidian-quantities-error");
assert.match(retained.textContent, /unavailable/);
// Table-local aggregate results refresh when values or memberships change.
const aggregateSource = source.replace(
	"| 5 | 5 | `=R3C1 * R3C2` |",
	"| 5:ex | 5:ex | `=sumt:ex` |",
);
refreshTableResults(root, evaluate(aggregateSource), "unit-tests.md");
assert.equal(retained.textContent, "10");
refreshTableResults(
	root,
	evaluate(aggregateSource.replace("5:ex | `=sumt", "6:ex | `=sumt")),
	"unit-tests.md",
);
assert.equal(retained.textContent, "11");
refreshTableResults(
	root,
	evaluate(aggregateSource.replace("5:ex | `=sumt", "6:other | `=sumt")),
	"unit-tests.md",
);
assert.equal(retained.textContent, "5");

console.log("All retained Live Preview table result tests passed.");
