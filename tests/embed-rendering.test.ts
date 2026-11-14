import { strict as assert } from "node:assert";
import { TFile } from "obsidian";
import type ObsidianQuantitiesPlugin from "../main";
import { DEFAULT_SETTINGS, renderInlineCodeConversions } from "../main";
import {
	EMBED_SELECTOR,
	watchEmbeddedRendering,
} from "../src/document/embed-rendering";
import { evaluateDocument } from "../src/document/evaluation-index";
import { refreshRenderedResults } from "../src/document/rendered-results";

class Element {
	nodeType = 1;
	parentElement: Element | null = null;
	previousSibling = null;
	children: Element[] = [];
	className = "";
	attributes = new Map<string, string>();
	ownerDocument: { defaultView: unknown } = { defaultView: null };
	constructor(
		public tag: string,
		private text = "",
		src?: string,
	) {
		if (src) this.attributes.set("src", src);
	}
	get textContent(): string {
		return this.text + this.children.map((child) => child.textContent).join("");
	}
	set textContent(text: string) {
		this.text = text;
		this.children = [];
	}
	setAttribute(name: string, value: string) {
		this.attributes.set(name, value);
	}
	getAttribute(name: string) {
		return this.attributes.get(name) ?? null;
	}
	append(...children: Element[]) {
		for (const child of children) {
			child.parentElement = this;
			this.children.push(child);
		}
		return this;
	}
	matches(selector: string): boolean {
		return selector
			.split(",")
			.some((part) =>
				part.trim().startsWith(EMBED_SELECTOR)
					? this.tag === "embed"
					: part.trim().startsWith("[")
						? this.attributes.has(part.trim().slice(1, -1))
						: part.trim() === this.tag,
			);
	}
	closest(selector: string): Element | null {
		return this.matches(selector)
			? this
			: (this.parentElement?.closest(selector) ?? null);
	}
	querySelectorAll(selector: string): Element[] {
		return this.children.flatMap((child) => [
			...(child.matches(selector) ? [child] : []),
			...child.querySelectorAll(selector),
		]);
	}
	querySelector(selector: string) {
		return this.querySelectorAll(selector)[0] ?? null;
	}
	replaceWith(element: Element) {
		const parent = this.parentElement;
		assert.ok(parent);
		parent.children[parent.children.indexOf(this)] = element;
		element.parentElement = parent;
		this.parentElement = null;
	}
	replaceChildren(element: Element) {
		this.children = [];
		this.text = "";
		this.append(element);
	}
	remove() {
		if (this.parentElement)
			this.parentElement.children = this.parentElement.children.filter(
				(child) => child !== this,
			);
	}
}
const html = (element: Element) => element as unknown as HTMLElement;
const source = [
	"Seed = `=10`",
	"## Report",
	"Embedded result = `=Seed+1`",
	"`=table:costs`",
	"| Item | Value |",
	"| --- | --- |",
	"| A | 2:g |",
	"| Total | `=sumt:g` |",
	"`=bottom`",
	"## Later",
	"Later = `=99`",
].join("\n");
const host =
	"Seed = `=999`\nHost result = `=Seed+1`\n![[folder/source#Report]]\nHost second = `=Seed+1`";
const sources = new Map([
	["host.md", host],
	["folder/source.md", source],
	["folder/nested.md", "Seed = `=20`\nNested = `=Seed+1`"],
]);
const context = {
	sourcePath: "host.md",
	getSectionInfo: () => null,
} as unknown as Parameters<typeof renderInlineCodeConversions>[1];
const resolvedFrom: string[] = [];
const plugin = {
	settings: DEFAULT_SETTINGS,
	app: {
		vault: {
			getAbstractFileByPath: (path: string) =>
				sources.has(path) ? Object.assign(new TFile(), { path }) : null,
			cachedRead: async (file: TFile) => sources.get(file.path),
		},
		metadataCache: {
			getFirstLinkpathDest: (path: string, from: string) => {
				if (path === "nested") resolvedFrom.push(from);
				const target =
					path === "nested"
						? `${from.slice(0, from.lastIndexOf("/") + 1)}nested.md`
						: `${path}.md`;
				return sources.has(target)
					? Object.assign(new TFile(), { path: target })
					: null;
			},
			getFileCache: () => ({
				subpaths: {
					"#Report": {
						start: { offset: source.indexOf("## Report") },
						end: { offset: source.indexOf("## Later") },
					},
					"#^result": {
						start: { offset: source.indexOf("Embedded result") },
						end: { offset: source.indexOf("`=table:") },
					},
				},
			}),
		},
	},
	isFileEligible: (path: string) => path !== "disabled.md",
	evaluateDocument: (text: string) =>
		evaluateDocument(text, { formatNumber: (value) => String(value) }),
} as unknown as ObsidianQuantitiesPlugin;

export const embedRenderingTestsComplete = testRendering();
async function testRendering() {
	const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
	const oldNode = Object.getOwnPropertyDescriptor(globalThis, "Node");
	Object.defineProperty(globalThis, "document", {
		configurable: true,
		value: { createElement: (tag: string) => new Element(tag) },
	});
	Object.defineProperty(globalThis, "Node", {
		configurable: true,
		value: { TEXT_NODE: 3 },
	});
	try {
		for (const link of [
			"folder/source",
			"folder/source#Report",
			"folder/source#^result",
		]) {
			const root = new Element("div");
			const seed = new Element("p").append(new Element("code", "=999"));
			const before = new Element("p").append(new Element("code", "=Seed+1"));
			const embed = new Element("embed", "", link).append(
				new Element("p").append(new Element("code", "=Seed+1")),
			);
			const after = new Element("p").append(new Element("code", "=Seed+1"));
			root.append(seed, before, embed, after);
			const wholeHostContext = {
				...context,
				getSectionInfo: () => ({
					text: host,
					lineStart: 0,
					lineEnd: host.split("\n").length - 1,
				}),
			} as Parameters<typeof renderInlineCodeConversions>[1];
			await renderInlineCodeConversions(html(root), wholeHostContext, plugin);
			assert.equal(seed.textContent, "999");
			assert.equal(
				seed.querySelectorAll("code").length,
				0,
				"Host declarations render even when their section contains an embed",
			);
			assert.equal(before.textContent, "1000");
			assert.equal(after.textContent, "1000");
			assert.equal(embed.textContent, "11", link);
			assert.equal(embed.querySelectorAll("code").length, 0);
			refreshRenderedResults(
				html(root),
				plugin.evaluateDocument(source.replace("=10`", "=101`")),
				"folder/source.md",
			);
			assert.equal(
				embed.textContent,
				"102",
				"Actual rendered embed spans retain their source identity",
			);
			assert.equal(seed.textContent, "999");
			assert.equal(before.textContent, "1000");
		}
		// Raw table sigils and table-local formulas resolve against the embedded source.
		const tableEmbed = new Element("embed", "", "folder/source#Report");
		const cells = [
			new Element("th", "Item"),
			new Element("th", "Value"),
			new Element("td", "A"),
			new Element("td", "2:g"),
			new Element("td", "Total"),
			new Element("td").append(new Element("code", "=sumt:g")),
		];
		tableEmbed.append(new Element("table").append(...cells));
		await renderInlineCodeConversions(
			html(new Element("div").append(tableEmbed)),
			context,
			plugin,
		);
		assert.equal(cells[3].textContent, "2");
		assert.equal(cells[5].textContent, "2");
		assert.equal(
			cells[5].children[0].getAttribute("data-quantities-source"),
			"folder/source.md",
		);
		// Nested relative links resolve from the containing embed, not the host note.
		const nested = new Element("embed", "", "nested").append(
			new Element("code", "=Seed+1"),
		);
		const outer = new Element("embed", "", "folder/source").append(
			new Element("code", "=Seed+1"),
			nested,
		);
		await renderInlineCodeConversions(
			html(new Element("div").append(outer)),
			context,
			plugin,
		);
		assert.equal(outer.children[0].textContent, "11");
		assert.equal(nested.textContent, "21");
		assert.deepEqual(resolvedFrom, ["folder/source.md"]);
		// A same-note heading embed has an empty link path.
		const sameNote = new Element("embed", "", "#Report").append(
			new Element("code", "=Seed+1"),
		);
		await renderInlineCodeConversions(
			html(sameNote),
			{ ...context, sourcePath: "folder/source.md" },
			plugin,
		);
		assert.equal(sameNote.textContent, "11");
		// Eligibility belongs to the embedded source.
		sources.set("disabled.md", "Seed = `=123`\nResult = `=Seed+1`");
		const disabled = new Element("embed", "", "disabled").append(
			new Element("code", "=Seed+1"),
		);
		await renderInlineCodeConversions(
			html(new Element("div").append(disabled)),
			context,
			plugin,
		);
		assert.equal(disabled.querySelectorAll("code").length, 1);
		for (const src of [undefined, "missing-note"]) {
			const pending = new Element("embed", "", src).append(
				new Element("code", "=Seed+1"),
			);
			await renderInlineCodeConversions(
				html(new Element("div").append(pending)),
				context,
				plugin,
			);
			assert.equal(
				pending.querySelectorAll("code").length,
				1,
				"Unresolved embeds never borrow host variables",
			);
		}
		await testLateRendering();
		console.log("All embedded calculation rendering tests passed.");
	} finally {
		if (oldDocument) Object.defineProperty(globalThis, "document", oldDocument);
		else Reflect.deleteProperty(globalThis, "document");
		if (oldNode) Object.defineProperty(globalThis, "Node", oldNode);
		else Reflect.deleteProperty(globalThis, "Node");
	}
}
async function testLateRendering() {
	const frames = new Map<number, FrameRequestCallback>();
	let nextFrame = 0;
	let notify: MutationCallback = () => {};
	let disconnected = false;
	class Observer {
		constructor(callback: MutationCallback) {
			notify = callback;
		}
		observe() {}
		disconnect() {
			disconnected = true;
		}
	}
	const root = new Element("div");
	root.ownerDocument.defaultView = {
		MutationObserver: Observer,
		requestAnimationFrame: (callback: FrameRequestCallback) => {
			const id = ++nextFrame;
			frames.set(id, callback);
			return id;
		},
		cancelAnimationFrame: (id: number) => frames.delete(id),
	};
	await renderInlineCodeConversions(html(root), context, plugin);
	const stop = watchEmbeddedRendering(html(root), () =>
		renderInlineCodeConversions(html(root), context, plugin, false),
	);
	const late = new Element("embed", "", "folder/source#Report").append(
		new Element("code", "=Seed+1"),
	);
	root.append(late);
	const mutation = {
		type: "childList",
		addedNodes: [late],
	} as unknown as MutationRecord;
	notify([mutation], {} as MutationObserver);
	notify([mutation], {} as MutationObserver);
	assert.equal(frames.size, 1, "Async additions are coalesced");
	const pending = [...frames.values()][0];
	frames.clear();
	pending(0);
	// Rendering crosses several awaited source reads and recursive passes.
	for (let i = 0; i < 30; i++) await Promise.resolve();
	assert.equal(late.textContent, "11");
	notify([mutation], {} as MutationObserver);
	assert.equal(frames.size, 1);
	stop();
	assert.equal(disconnected, true);
	assert.equal(frames.size, 0, "Unloading cancels a pending refresh");
}
