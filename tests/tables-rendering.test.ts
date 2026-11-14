import { strict as assert } from "node:assert";
import { TFile } from "obsidian";
import type ObsidianQuantitiesPlugin from "../main";
import {
	DEFAULT_SETTINGS,
	formatNumber,
	renderInlineCodeConversions,
} from "../main";
import { evaluateDocument } from "../src/document/evaluation-index";

class CodeElement {
	replacement?: { textContent: string; className: string };
	previousSibling = null;
	constructor(public textContent: string) {}
	closest() {
		return null;
	}
	replaceWith(value: { textContent: string; className: string }) {
		this.replacement = value;
	}
}
class CellElement {
	closest() {
		return null;
	}
	replacement?: { textContent: string; className: string };
	constructor(
		public textContent: string,
		public code?: CodeElement,
	) {}
	querySelector() {
		return this.code ?? null;
	}
	replaceChildren(value: { textContent: string; className: string }) {
		this.replacement = value;
	}
}

export const tableRenderingTestsComplete = testRendering();
async function testRendering() {
	const originalDocument = Object.getOwnPropertyDescriptor(
		globalThis,
		"document",
	);
	const originalNode = Object.getOwnPropertyDescriptor(globalThis, "Node");
	Object.defineProperty(globalThis, "document", {
		configurable: true,
		value: {
			createElement: () => {
				const attributes = new Map<string, string>();
				return {
					setAttribute: (name: string, value: string) =>
						attributes.set(name, value),
					getAttribute: (name: string) => attributes.get(name) ?? null,
				};
			},
		},
	});
	Object.defineProperty(globalThis, "Node", {
		configurable: true,
		value: { TEXT_NODE: 3 },
	});
	try {
		const source = [
			"`=table:sales`",
			"",
			"| Item | Amount |",
			"| --- | --- |",
			"| **Pens** | 2:ex |",
			"| Result | `=R2C2 * 3` |",
			"| Duplicate source | =R2C2 * 3 |",
			"| Invalid | `=R99C1` |",
			"| Text copy | =R1C1 |",
			"",
			"`=bottom`",
		].join("\n");
		const formula = new CodeElement("=R2C2 * 3");
		const invalid = new CodeElement("=R99C1");
		const cells = [
			new CellElement("Item"),
			new CellElement("Amount"),
			new CellElement("Pens"),
			new CellElement("2:ex"),
			new CellElement("Result"),
			new CellElement(formula.textContent, formula),
			new CellElement("Duplicate source"),
			new CellElement("=R2C2 * 3"),
			new CellElement("Invalid"),
			new CellElement(invalid.textContent, invalid),
			new CellElement("Text copy"),
			new CellElement("=R1C1"),
		];
		const root = {
			matches: () => false,
			closest: () => null,
			querySelectorAll: (selector: string) =>
				selector === "code"
					? [formula, invalid]
					: selector === "th, td"
						? cells
						: [],
		};
		const plugin = {
			settings: DEFAULT_SETTINGS,
			app: {
				vault: {
					getAbstractFileByPath: () =>
						Object.assign(new TFile(), { path: "tables.md" }),
					cachedRead: async () => source,
				},
			},
			isFileEligible: () => true,
			evaluateDocument: (text: string) =>
				evaluateDocument(text, {
					formatNumber: (value, places = 0) => formatNumber(value, 4, places),
				}),
		} as unknown as ObsidianQuantitiesPlugin;
		await renderInlineCodeConversions(
			root as unknown as HTMLElement,
			{
				sourcePath: "tables.md",
				getSectionInfo: () => ({ lineStart: 2, lineEnd: 8, text: "" }),
			} as unknown as Parameters<typeof renderInlineCodeConversions>[1],
			plugin,
		);
		assert.equal(cells[3].replacement?.textContent, "2");
		assert.equal(
			cells[2].replacement,
			undefined,
			"Markdown label DOM must be preserved",
		);
		assert.equal(formula.replacement?.textContent, "6");
		assert.equal(
			(formula.replacement as unknown as HTMLElement).getAttribute(
				"data-quantities-cell",
			),
			"salesR3C2",
		);
		assert.equal(
			(formula.replacement as unknown as HTMLElement).getAttribute(
				"data-quantities-source",
			),
			"tables.md",
		);
		assert.equal(
			cells[5].replacement,
			undefined,
			"Inline cells are rendered by the code pass",
		);
		assert.equal(cells[7].replacement?.textContent, "6");
		assert.equal(cells[11].replacement?.textContent, "Item");
		assert.match(invalid.replacement?.textContent ?? "", /Unknown cell/);
		assert.equal(invalid.replacement?.className, "obsidian-quantities-error");
		console.log("All table Reading View rendering tests passed.");
	} finally {
		if (originalDocument)
			Object.defineProperty(globalThis, "document", originalDocument);
		else Reflect.deleteProperty(globalThis, "document");
		if (originalNode) Object.defineProperty(globalThis, "Node", originalNode);
		else Reflect.deleteProperty(globalThis, "Node");
	}
}
