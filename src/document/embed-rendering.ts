export const EMBED_SELECTOR = ".internal-embed";

/** Watch for Markdown that Obsidian adds after its initial postprocessor pass. */
export function watchEmbeddedRendering(
	root: HTMLElement,
	render: () => Promise<void>,
): () => void {
	const ownerWindow = root.ownerDocument.defaultView;
	if (!ownerWindow) return () => {};
	const renderWindow = ownerWindow;
	let frame: number | undefined;
	let running = false;
	let pending = false;
	let disposed = false;
	function schedule() {
		if (disposed) return;
		pending = true;
		if (frame !== undefined || running) return;
		frame = renderWindow.requestAnimationFrame(() => {
			frame = undefined;
			pending = false;
			running = true;
			void render()
				.catch((error: unknown) =>
					console.error("Quantities embedded rendering failed", error),
				)
				.finally(() => {
					running = false;
					if (pending) schedule();
				});
		});
	}
	const observer = new ownerWindow.MutationObserver((mutations) => {
		if (
			mutations.some(
				(mutation) =>
					mutation.type === "attributes" ||
					Array.from(mutation.addedNodes).some((node) => {
						if (node.nodeType === 1) {
							const element = node as Element;
							return (
								element.matches(`code, ${EMBED_SELECTOR}`) ||
								element.querySelector(`code, ${EMBED_SELECTOR}`)
							);
						}
						return node.parentElement?.closest("code");
					}),
			)
		)
			schedule();
	});
	observer.observe(root, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["src", "data-src"],
	});
	return () => {
		disposed = true;
		observer.disconnect();
		if (frame !== undefined) ownerWindow.cancelAnimationFrame(frame);
	};
}
