import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = `/tmp/obsidian-quantities-tests-${process.pid}`;
await build({
	entryPoints: [
		"tests/calculations.test.ts",
		"tests/tables.test.ts",
		"tests/table-aggregates.test.ts",
		"tests/tables-rendering.test.ts",
		"tests/tables-live-preview.test.ts",
		"tests/compatibility.test.ts",
		"tests/embed-rendering.test.ts",
		"tests/rendered-results.test.ts",
		"tests/fixtures.test.ts",
		"tests/metadata.test.ts",
	],
	bundle: true,
	platform: "node",
	format: "esm",
	target: "es2022",
	outdir,
	plugins: [
		{
			name: "obsidian-test-stubs",
			setup(build) {
				build.onResolve(
					{ filter: /^(obsidian|@codemirror\/state|@codemirror\/view)$/ },
					() => ({
						path: new URL("./obsidian-stub.ts", import.meta.url).pathname,
					}),
				);
			},
		},
	],
});
await import(pathToFileURL(`${outdir}/calculations.test.js`).href);
const compatibilityTests = await import(
	pathToFileURL(`${outdir}/compatibility.test.js`).href
);
await compatibilityTests.compatibilityTestsComplete;
await import(pathToFileURL(`${outdir}/fixtures.test.js`).href);
await import(pathToFileURL(`${outdir}/metadata.test.js`).href);

await import(pathToFileURL(`${outdir}/tables.test.js`).href);

const tableRenderingTests = await import(
	pathToFileURL(`${outdir}/tables-rendering.test.js`).href
);
await tableRenderingTests.tableRenderingTestsComplete;

await import(pathToFileURL(`${outdir}/tables-live-preview.test.js`).href);

await import(pathToFileURL(`${outdir}/table-aggregates.test.js`).href);

const embedRenderingTests = await import(
	pathToFileURL(`${outdir}/embed-rendering.test.js`).href
);
await embedRenderingTests.embedRenderingTestsComplete;

const renderedResultsTests = await import(
	pathToFileURL(`${outdir}/rendered-results.test.js`).href
);
await renderedResultsTests.renderedResultsTestsComplete;
