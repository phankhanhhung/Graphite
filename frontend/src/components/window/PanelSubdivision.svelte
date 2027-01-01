<script lang="ts">
	import { getContext, onDestroy } from "svelte";
	import LayoutCol from "/src/components/layout/LayoutCol.svelte";
	import LayoutRow from "/src/components/layout/LayoutRow.svelte";
	import Panel from "/src/components/window/Panel.svelte";
	import type { PortfolioStore } from "/src/stores/portfolio";
	import { beginGutterResize } from "/src/utility-functions/viewports";
	import type { DockingSplitDirection, DocumentInfo, EditorWrapper, PanelGroupState, PanelLayoutSubdivision, PanelType } from "/wrapper/pkg/graphite_wasm_wrapper";

	const MIN_PANEL_SIZE = 100;
	const DOUBLE_CLICK_MILLISECONDS = 500;
	// Must match DOCUMENT_PANEL_SHARE / NON_DOCUMENT_PANEL_SHARE in utility_types.rs
	const DOCUMENT_PANEL_SHARE = 0.8;
	const EQUAL_PANEL_SHARE = 0.5;

	const editor = getContext<EditorWrapper>("editor");
	const portfolio = getContext<PortfolioStore>("portfolio");

	export let subdivision: PanelLayoutSubdivision | undefined;
	export let depth: number;
	export let splitPath: number[] = [];

	let documentPanel: Panel | undefined;

	// Local size overrides for gutter resizing (keyed by child index)
	let sizeOverrides: Record<number, number> = {};
	// Gutter resize state
	let pointerCaptureId: number | undefined = undefined;
	let activeResizeCleanup: (() => void) | undefined = undefined;
	let lastGutterClickTarget: EventTarget | undefined = undefined;
	let lastGutterClickTime = 0;
	let lastSubdivisionRef: PanelLayoutSubdivision | undefined = undefined;

	// At even depths (0, 2, 4...) children are in a row, at odd depths (1, 3, 5...) in a column
	$: horizontal = depth % 2 === 0;
	// Compare by reference because `safe_not_equal` treats any store update as changed, which would wipe drag overrides
	$: if (subdivision !== lastSubdivisionRef) {
		sizeOverrides = {};
		lastSubdivisionRef = subdivision;
	}
	// Reactive array of resolved sizes (merging backend defaults with local overrides)
	$: resolvedSizes = subdivision && "Split" in subdivision ? subdivision.Split.children.map((child, index) => sizeOverrides[index] ?? child.size) : [];
	$: requestedTabIndex = $portfolio.documents.findIndex((doc) => doc.id === $portfolio.requestedDocumentId);
	$: documentTabLabels = $portfolio.documents.map((doc: DocumentInfo) => ({ id: doc.id, name: doc.name, unsaved: !doc.is_saved, session: doc.session ?? undefined }));

	$: if (documentPanel && $portfolio.documentToRename !== undefined) renameRequestedTab(documentPanel);

	onDestroy(() => {
		activeResizeCleanup?.();
	});

	function renameRequestedTab(panel: Panel) {
		const documentId = portfolio.takeDocumentToRename();
		const tabIndex = $portfolio.documents.findIndex((doc) => doc.id === documentId);
		if (tabIndex !== -1) panel.beginRename(tabIndex);
	}

	function resizePanel(e: PointerEvent, prevIndex: number, nextIndex: number) {
		if (!(subdivision && "Split" in subdivision) || activeResizeCleanup || e.button !== 0 || !e.isPrimary) return;

		const gutter = e.target;
		if (!(gutter instanceof HTMLDivElement)) return;

		const nextSibling = gutter.nextElementSibling;
		const prevSibling = gutter.previousElementSibling;
		const parentElement = gutter.parentElement;
		if (!(nextSibling instanceof HTMLDivElement) || !(prevSibling instanceof HTMLDivElement) || !(parentElement instanceof HTMLDivElement)) return;

		// Double-click resets the two adjacent panels to the default ratio (80:20 near document, otherwise 50:50)
		const now = Date.now();
		let dragged = false;

		const resetSizes = () => {
			if (!subdivision || !("Split" in subdivision)) return;
			const children = subdivision.Split.children;
			const adjacentSum = resolvedSizes[prevIndex] + resolvedSizes[nextIndex];

			const prevHasDocument = subtreeContainsDocument(children[prevIndex].subdivision);
			const nextHasDocument = subtreeContainsDocument(children[nextIndex].subdivision);

			let prevShare = EQUAL_PANEL_SHARE;
			if (prevHasDocument && !nextHasDocument) prevShare = DOCUMENT_PANEL_SHARE;
			else if (!prevHasDocument && nextHasDocument) prevShare = 1 - DOCUMENT_PANEL_SHARE;

			sizeOverrides[prevIndex] = adjacentSum * prevShare;
			sizeOverrides[nextIndex] = adjacentSum * (1 - prevShare);
			sizeOverrides = sizeOverrides;
		};

		const isHorizontal = horizontal;

		const nextSiblingSize = isHorizontal ? nextSibling.getBoundingClientRect().width : nextSibling.getBoundingClientRect().height;
		const prevSiblingSize = isHorizontal ? prevSibling.getBoundingClientRect().width : prevSibling.getBoundingClientRect().height;

		// Only redistribute within the two adjacent panels' combined flex-grow total
		const adjacentFlexGrowTotal = resolvedSizes[prevIndex] + resolvedSizes[nextIndex];
		const adjacentPixelTotal = prevSiblingSize + nextSiblingSize;

		pointerCaptureId = e.pointerId;
		gutter.setPointerCapture(pointerCaptureId);

		const mouseStart = isHorizontal ? e.clientX : e.clientY;

		let scheduled: number | undefined;
		let pending = mouseStart;
		const resumeViewport = beginGutterResize(editor);
		// Defer width locks until after mousedown to avoid a forced layout.
		// Prepare even when held still, so a later drag only moves the divider.
		const participants = isHorizontal ? [prevSibling, nextSibling] : [];
		let contents: HTMLElement[] | undefined;
		const prepareResize = () => {
			contents = participants.flatMap((panel) => Array.from(panel.querySelectorAll<HTMLElement>("[data-gutter-content]")));
			const widths = contents.map((el) => el.getBoundingClientRect().width);
			contents.forEach((el, i) => {
				el.style.setProperty("--gutter-content-width", `${widths[i]}px`);
				el.classList.add("gutter-content");
			});
			// Keep the moving panel chrome and clipped canvas on separate layers
			// only for the two neighbours participating in this drag.
			participants.forEach((panel) => panel.classList.add("gutter-resizing"));
		};
		const [nextGrow, prevGrow] = [nextSibling.style.flexGrow, prevSibling.style.flexGrow];
		const cleanup = () => {
			removeListeners();
			if (scheduled !== undefined) cancelAnimationFrame(scheduled);
			if (pointerCaptureId !== undefined && gutter.hasPointerCapture(pointerCaptureId)) gutter.releasePointerCapture(pointerCaptureId);
			pointerCaptureId = undefined;
			activeResizeCleanup = undefined;
			nextSibling.style.flexGrow = nextGrow;
			prevSibling.style.flexGrow = prevGrow;
			contents?.forEach((el) => {
				el.classList.remove("gutter-content");
				el.style.removeProperty("--gutter-content-width");
			});
			participants.forEach((panel) => panel.classList.remove("gutter-resizing"));
			resumeViewport();
		};

		const abortResize = () => {
			lastGutterClickTarget = undefined;
			cleanup();
		};

		// During capture, touch only the adjacent boxes. Publishing to the
		// recursive subdivision tree on every move also rebuilds unrelated UI.
		const sizes = () => {
			let mouseDelta = mouseStart - pending;
			mouseDelta = Math.max(nextSiblingSize + mouseDelta, MIN_PANEL_SIZE) - nextSiblingSize;
			mouseDelta = prevSiblingSize - Math.max(prevSiblingSize - mouseDelta, MIN_PANEL_SIZE);
			return [(adjacentFlexGrowTotal * (nextSiblingSize + mouseDelta)) / adjacentPixelTotal, (adjacentFlexGrowTotal * (prevSiblingSize - mouseDelta)) / adjacentPixelTotal];
		};

		const applyResize = () => {
			scheduled = undefined;
			if (!contents) prepareResize();
			if (!dragged) return;
			const [next, prev] = sizes();
			nextSibling.style.flexGrow = String(next);
			prevSibling.style.flexGrow = String(prev);
		};

		const onPointerMove = (event: PointerEvent) => {
			if (event.pointerId !== pointerCaptureId) return;
			// This captured move belongs to the gutter, not to any drawing tool.
			event.stopPropagation();
			pending = isHorizontal ? event.clientX : event.clientY;
			if (!dragged && pending === mouseStart) return;
			dragged = true;
			scheduled ??= requestAnimationFrame(applyResize);
		};

		const onCancel = (event: PointerEvent) => {
			if (event.pointerId === pointerCaptureId) abortResize();
		};

		const onPointerUp = (event: PointerEvent) => {
			if (event.pointerId !== pointerCaptureId) return;
			pending = isHorizontal ? event.clientX : event.clientY;
			dragged ||= pending !== mouseStart;
			cleanup();
			if (dragged) {
				const [next, prev] = sizes();
				sizeOverrides = { ...sizeOverrides, [nextIndex]: next, [prevIndex]: prev };
			}

			// Wait until release: even a one-pixel adjustment is a drag, not a second click.
			const doubleClick = !dragged && now - lastGutterClickTime < DOUBLE_CLICK_MILLISECONDS && lastGutterClickTarget === gutter;
			lastGutterClickTarget = dragged || doubleClick ? undefined : gutter;
			lastGutterClickTime = now;
			if (doubleClick) resetSizes();

			// Persist the resized sizes to the backend
			if ("Split" in subdivision) {
				const allSizes = subdivision.Split.children.map((child, i) => sizeOverrides[i] ?? child.size);
				editor.setPanelGroupSizes(new Uint32Array(splitPath), new Float64Array(allSizes));
			}
		};

		const onMouseDown = (e: MouseEvent) => {
			const BUTTONS_RIGHT = 0b0000_0010;
			if (e.buttons & BUTTONS_RIGHT) abortResize();
		};

		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") abortResize();
		};

		const addListeners = () => {
			document.addEventListener("pointermove", onPointerMove);
			document.addEventListener("pointerup", onPointerUp);
			document.addEventListener("pointercancel", onCancel);
			gutter.addEventListener("lostpointercapture", onCancel);
			window.addEventListener("blur", abortResize);
			document.addEventListener("mousedown", onMouseDown);
			document.addEventListener("keydown", onKeyDown);
		};

		const removeListeners = () => {
			document.removeEventListener("pointermove", onPointerMove);
			document.removeEventListener("pointerup", onPointerUp);
			document.removeEventListener("pointercancel", onCancel);
			gutter.removeEventListener("lostpointercapture", onCancel);
			window.removeEventListener("blur", abortResize);
			document.removeEventListener("mousedown", onMouseDown);
			document.removeEventListener("keydown", onKeyDown);
		};

		addListeners();
		activeResizeCleanup = cleanup;
		if (isHorizontal) scheduled = requestAnimationFrame(applyResize);
	}

	function crossPanelDrop(sourcePanelId: string, targetPanelId: string, insertIndex: number) {
		editor.movePanelTab(BigInt(sourcePanelId), BigInt(targetPanelId), insertIndex);
	}

	function groupDrop(sourcePanelId: string, targetPanelId: string, insertIndex: number) {
		editor.moveAllPanelTabs(BigInt(sourcePanelId), BigInt(targetPanelId), insertIndex);
	}

	function splitDrop(targetPanelId: string, direction: DockingSplitDirection, tabs: PanelType[], activeTabIndex: number) {
		editor.splitPanelGroup(BigInt(targetPanelId), direction, tabs, activeTabIndex);
	}

	function isDocumentGroup(state: PanelGroupState): boolean {
		return state.tabs.some((t) => t === "Document" || t === "Welcome");
	}

	function subtreeContainsDocument(node: PanelLayoutSubdivision): boolean {
		if ("PanelGroup" in node) return isDocumentGroup(node.PanelGroup.state);
		if ("Split" in node) return node.Split.children.some((child) => subtreeContainsDocument(child.subdivision));
		return false;
	}
</script>

{#if subdivision && "PanelGroup" in subdivision}
	{@const group = subdivision.PanelGroup}
	{#if isDocumentGroup(group.state)}
		<Panel
			bind:this={documentPanel}
			panelId={String(group.id)}
			panelTypes={$portfolio.documents.length > 0 ? $portfolio.documents.map(() => "Document") : ["Welcome"]}
			tabCloseButtons={true}
			tabMinWidths={true}
			tabLabels={documentTabLabels}
			emptySpaceAction={() => editor.newDocumentDialog()}
			clickAction={(tabIndex) => portfolio.selectDocument($portfolio.documents[tabIndex].id)}
			closeAction={(tabIndex) => editor.closeDocumentWithConfirmation($portfolio.documents[tabIndex].id)}
			tabContextMenuArea={(tabIndex) => {
				const document = $portfolio.documents[tabIndex];
				return document && { area: "DocumentTab", id: String(document.id) };
			}}
			reorderAction={(oldIndex, newIndex) => editor.reorderDocument($portfolio.documents[oldIndex].id, newIndex)}
			renameAction={(documentId, newName) => editor.renameDocument(documentId, newName)}
			sessionAction={(tabIndex) => {
				// The Collaboration panel shows the active document
				editor.selectDocument($portfolio.documents[tabIndex].id);
				editor.focusPanel("Collaboration");
			}}
			tabActiveIndex={requestedTabIndex >= 0 ? requestedTabIndex : $portfolio.activeDocumentIndex}
			groupDropAction={groupDrop}
			splitDropAction={splitDrop}
		/>
	{:else}
		<Panel
			panelId={String(group.id)}
			panelTypes={group.state.tabs}
			tabLabels={group.state.tabs.map((name) => ({ name }))}
			tabActiveIndex={Number(group.state.active_tab_index)}
			clickAction={(tabIndex) => editor.setPanelGroupActiveTab(group.id, tabIndex)}
			reorderAction={(oldIndex, newIndex) => editor.reorderPanelGroupTab(group.id, oldIndex, newIndex)}
			crossPanelDropAction={crossPanelDrop}
			groupDropAction={groupDrop}
			splitDropAction={splitDrop}
		/>
	{/if}
{:else if subdivision && "Split" in subdivision}
	{#each subdivision.Split.children as child, index}
		{#if index > 0}
			{#if horizontal}
				<LayoutCol class="workspace-grid-resize-gutter" data-gutter-horizontal on:pointerdown={(e) => resizePanel(e, index - 1, index)} />
			{:else}
				<LayoutRow class="workspace-grid-resize-gutter" data-gutter-vertical on:pointerdown={(e) => resizePanel(e, index - 1, index)} />
			{/if}
		{/if}
		{#if horizontal}
			<LayoutCol class="workspace-grid-subdivision" styles={{ "flex-grow": resolvedSizes[index] }}>
				<svelte:self subdivision={child.subdivision} depth={depth + 1} splitPath={[...splitPath, index]} />
			</LayoutCol>
		{:else}
			<LayoutRow class="workspace-grid-subdivision" styles={{ "flex-grow": resolvedSizes[index] }}>
				<svelte:self subdivision={child.subdivision} depth={depth + 1} splitPath={[...splitPath, index]} />
			</LayoutRow>
		{/if}
	{/each}
{/if}

<style lang="scss">
	.workspace-grid-subdivision.gutter-resizing :global(:is(.tab-bar, .control-bar, .inspector, .viewport-container-inner-1)) {
		will-change: transform;
	}

	.workspace-grid-subdivision :global(.gutter-content) {
		min-width: var(--gutter-content-width);
		max-width: var(--gutter-content-width);
		will-change: transform;
	}

	.workspace-grid-resize-gutter {
		flex: 0 0 4px;
		border-radius: 2px;
		transition: background 0.2s 0s;

		&.layout-row {
			cursor: ns-resize;
		}

		&.layout-col {
			cursor: ew-resize;
		}

		&:hover {
			background: var(--color-5-dullgray);
			transition: background 0.2s 0.1s;
		}
	}

	.workspace-grid-subdivision {
		position: relative;
		flex: 1 1 0;
		min-height: 28px;

		&.folded {
			flex-grow: 0;
			height: 0;
		}
	}
</style>
