import { strict as assert } from "node:assert";
import { type App, MarkdownView, type PluginManifest, TFile } from "obsidian";
import QuantitiesPlugin, { DEFAULT_SETTINGS, getRenderSource } from "../main";
import { evaluateDocument } from "../src/document/evaluation-index";
import {
	createResultIdentifier,
	refreshRenderedResults,
} from "../src/document/rendered-results";

class ResultSpan {
	textContent = "";
	className = "obsidian-quantities-result";
	private attributes = new Map<string, string>();
	setAttribute(name: string, value: string) {
		this.attributes.set(name, value);
	}
	getAttribute(name: string) {
		return this.attributes.get(name) ?? null;
	}
}
class Root {
	constructor(public spans: ResultSpan[]) {}
	querySelectorAll(selector: string) {
		const attribute = selector.slice(1, -1);
		return this.spans.filter((span) => span.getAttribute(attribute) !== null);
	}
}
const source =
	"Seed = `=10`\n## Report\nEmbedded result = `=Seed+1`\n`=top`\nInside:report = `=2`\nRegional result = `=sum:>`\n`=bottom`";
const evaluate = (text: string) =>
	evaluateDocument(text, { formatNumber: (value) => String(value) });
function spanFor(text: string, path: string, label: string, ordinal = 0) {
	const index = evaluate(text);
	const entry = index
		.entries()
		.filter((entry) => entry.source.declaration?.label === label)[ordinal];
	assert.ok(entry);
	assert.equal(entry.outcome.kind, "success");
	const span = new ResultSpan();
	if (entry.outcome.kind === "success")
		span.textContent = entry.outcome.display;
	createResultIdentifier(index, path)(
		span as unknown as HTMLElement,
		entry.source,
	);
	return span;
}
export const renderedResultsTestsComplete = testSourceUpdates();
async function testSourceUpdates() {
	const seed = spanFor(source, "source.md", "Seed");
	const ownResult = spanFor(source, "source.md", "Embedded result");
	const embeddedResult = spanFor(source, "source.md", "Embedded result");
	const region = spanFor(source, "source.md", "Regional result");
	const hostSeed = spanFor("Seed = `=999`", "host.md", "Seed");
	const sourceRoot = new Root([seed, ownResult, region]);
	const hostRoot = new Root([hostSeed, embeddedResult]);
	const frames = new Map<number, FrameRequestCallback>();
	let frameId = 0;
	const ownerWindow = {
		requestAnimationFrame: (callback: FrameRequestCallback) => {
			const id = ++frameId;
			frames.set(id, callback);
			return id;
		},
		cancelAnimationFrame: (id: number) => frames.delete(id),
	};
	const leaves: { view: unknown }[] = [
		{ view: { containerEl: sourceRoot } },
		{ view: { containerEl: hostRoot } },
	];
	const file = Object.assign(new TFile(), { path: "source.md" });
	let savedSource = source.replace("=10`", "=101`");
	let reads = 0;
	const vault = {
		read: async () => {
			reads++;
			return savedSource;
		},
		cachedRead: async () => source,
		getAbstractFileByPath: () => file,
	};
	const plugin = new QuantitiesPlugin({} as App, {} as PluginManifest);
	Object.assign(plugin, {
		settings: { ...DEFAULT_SETTINGS, fileEligibilityDefault: "all" },
		app: {
			vault,
			workspace: {
				containerEl: { ownerDocument: { defaultView: ownerWindow } },
				iterateAllLeaves: (visit: (leaf: unknown) => void) =>
					leaves.forEach(visit),
			},
		},
	});
	function flush() {
		const callbacks = [...frames.values()];
		frames.clear();
		for (const callback of callbacks) callback(0);
	}

	// Exact screenshot regression: editing Seed affects retained source and embed spans.
	plugin.refreshRenderedSource(file.path, savedSource);
	assert.equal(seed.textContent, "101");
	assert.equal(ownResult.textContent, "102");
	assert.equal(embeddedResult.textContent, "102");
	assert.equal(region.textContent, "2");
	assert.equal(hostSeed.textContent, "999");
	// Rapid editor changes coalesce, and the last text wins.
	plugin.scheduleResultRefresh(file.path, source.replace("=10`", "=102`"));
	plugin.scheduleResultRefresh(file.path, source.replace("=10`", "=103`"));
	assert.equal(frames.size, 1);
	flush();
	assert.equal(ownResult.textContent, "104");
	assert.equal(embeddedResult.textContent, "104");
	// Saved-file refresh uses a fresh read, even if cachedRead still has old text.
	await plugin.refreshSavedResults(file);
	assert.equal(reads, 1);
	flush();
	assert.equal(ownResult.textContent, "102");
	assert.equal(embeddedResult.textContent, "102");
	// A saved read finishing after a newer editor edit must not restore stale results.
	let finishRead: (text: string) => void = () => {};
	vault.read = () =>
		new Promise<string>((resolve) => {
			finishRead = resolve;
		});
	const pending = plugin.refreshSavedResults(file);
	plugin.scheduleResultRefresh(file.path, source.replace("=10`", "=202`"));
	finishRead(savedSource);
	await pending;
	flush();
	assert.equal(embeddedResult.textContent, "203");
	// Both existing results and new embeds use an open editor's unsaved text.
	savedSource = source.replace("=10`", "=303`");
	const editorView = Object.assign(Object.create(MarkdownView.prototype), {
		containerEl: sourceRoot,
		file,
		getMode: () => "source",
		editor: { getValue: () => savedSource },
	});
	leaves[0] = { view: editorView };
	await plugin.refreshSavedResults(file);
	flush();
	assert.equal(embeddedResult.textContent, "304");
	const renderSource = await getRenderSource(
		{ matches: () => false, closest: () => null } as unknown as HTMLElement,
		{
			sourcePath: file.path,
			getSectionInfo: () => null,
		} as unknown as Parameters<typeof getRenderSource>[1],
		plugin,
	);
	assert.equal(renderSource?.text, savedSource);
	// Source offsets can change substantially without breaking a declaration identity.
	plugin.refreshRenderedSource(file.path, `A new paragraph.\n\n${savedSource}`);
	assert.equal(embeddedResult.textContent, "304");
	plugin.refreshRenderedSource(file.path, source.replace("=10`", "=Unknown`"));
	assert.equal(embeddedResult.className, "obsidian-quantities-error");
	assert.match(embeddedResult.textContent, /no calculated value/);
	plugin.refreshRenderedSource(file.path, savedSource);
	assert.equal(embeddedResult.className, "obsidian-quantities-result");
	assert.equal(embeddedResult.textContent, "304");
	// Repeated labels have separate identities; neither result collapses onto the other.
	const repeated = "N = `=1`\nCopy = `=N`\nN = `=2`\nCopy = `=N`";
	const firstCopy = spanFor(repeated, "repeated.md", "Copy", 0);
	const secondCopy = spanFor(repeated, "repeated.md", "Copy", 1);
	refreshRenderedResults(
		new Root([firstCopy, secondCopy]) as unknown as HTMLElement,
		evaluate(repeated.replace("=1`", "=4`")),
		"repeated.md",
	);
	assert.equal(firstCopy.textContent, "4");
	assert.equal(secondCopy.textContent, "2");
	console.log("All retained source and embedded result refresh tests passed.");
}
