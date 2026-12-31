import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

// The official Graphite artwork is separately licensed. Resolve these imports without
// reading the branding submodule, including on machines with a full upstream checkout.
const names: Record<string, string> = {
	artboard: "frame",
	eyedropper: "pipette",
	fill: "paint-bucket",
	gradient: "blend",
	navigate: "hand",
	select: "mouse-pointer-2",
	brush: "paintbrush",
	clone: "stamp",
	detail: "focus",
	heal: "bandage",
	patch: "square-dashed",
	relight: "sun",
	ellipse: "circle",
	freehand: "pencil",
	line: "slash",
	path: "vector-square",
	pen: "pen-tool",
	polygon: "pentagon",
	rectangle: "square",
	text: "type",
	add: "plus",
	remove: "minus",
	checkmark: "check",
	"close-x": "x",
	close: "x",
	"close-all": "copy-x",
	failure: "circle-x",
	"dot-thick": "circle-dot",
	"dropdown-arrow": "chevron-down",
	"vertical-ellipsis": "ellipsis-vertical",
	"swap-horizontal": "arrow-left-right",
	"swap-vertical": "arrow-up-down",
	"eye-hidden": "eye-off",
	"eye-hide": "eye-off",
	"eye-show": "eye",
	"eye-visible": "eye",
	"checkbox-checked": "square-check",
	"checkbox-unchecked": "square",
	"padlock-locked": "lock",
	"padlock-unlocked": "lock-open",
	"fullscreen-enter": "maximize",
	"fullscreen-exit": "minimize",
	"grid-dotted": "grid-3x3",
	grid: "grid-2x2",
	snapping: "magnet",
	"keyboard-backspace": "delete",
	"keyboard-enter": "corner-down-left",
	"keyboard-control": "chevron-up",
	"keyboard-shift": "arrow-big-up",
	"keyboard-tab": "arrow-right-to-line",
	"graph-view-open": "network",
	"graph-view-closed": "network",
	"graphite-logo": "pen-tool",
	"history-redo": "redo-2",
	"history-undo": "undo-2",
	"file-export": "file-output",
	"file-import": "file-input",
	"new-layer": "square-plus",
	"select-all": "box-select",
	"deselect-all": "square-dashed",
	"color-palette": "palette",
	"custom-color": "pipette",
	"frame-all": "scan",
	"frame-selected": "scan-search",
	"render-mode-normal": "image",
	"render-mode-outline": "square-dashed",
	"render-mode-pixels": "grid-2x2",
	"render-mode-svg": "code",
	"gradient-spread-clear": "square-dashed",
	"gradient-spread-pad": "move-horizontal",
	"gradient-spread-reflect": "flip-horizontal",
	"gradient-spread-repeat": "repeat",
	"magic-wand": "wand-sparkles",
	"icons-grid": "layout-grid",
	"stack-bottom": "arrow-down-to-line",
	"stack-top": "arrow-up-to-line",
	"stack-raise": "arrow-up",
	"stack-lower": "arrow-down",
	"stack-reverse": "arrow-down-up",
	"playback-to-start": "skip-back",
	"playback-to-end": "skip-forward",
	"zoom-reset": "scan",
	"zoom-1x": "square",
	"zoom-2x": "copy",
	"align-bottom": "align-end-horizontal",
	"align-top": "align-start-horizontal",
	"align-left": "align-start-vertical",
	"align-right": "align-end-vertical",
	"align-horizontal-center": "align-center-vertical",
	"align-vertical-center": "align-center-horizontal",
	"user-manual": "book-open",
	website: "globe",
	bug: "bug",
	credits: "users",
	license: "scale",
	layer: "layers",
	stack: "layers",
	overlays: "layers",
	node: "workflow",
	reload: "refresh-cw",
	reset: "rotate-ccw",
	random: "shuffle",
	transform: "scaling",
	paste: "clipboard-paste",
	cut: "scissors",
	edit: "pencil",
	warning: "triangle-alert",
	"working-colors": "swatch-book",
	"pin-active": "pin",
	"pin-inactive": "pin-off",
	"turn-negative-90": "rotate-ccw",
	"turn-positive-90": "rotate-cw",
	"boolean-unite": "combine",
	"boolean-intersect": "blend",
	"boolean-divide": "split",
	"boolean-exclude": "unlink",
	"boolean-merge": "merge",
	"boolean-subtract-front": "square-minus",
	"boolean-subtract-back": "circle-minus",
	"boolean-outline": "shapes",
};

// Compact silhouettes on a 20px grid, drawn for the NorthStar tool shelf.
// Restrict these to tool imports: nodes and commands can have the same basename.
const tools: Record<string, string> = {
	select: `<path stroke-width="1.8" d="M4 1.5v14l4-2.2 3 5.2 3.5-2-3-5.2L16 9Z"/>`,
	eyedropper: `<path d="m10 6-7.4 7.4L1.5 18.5l5.1-1.1L14 10"/><path fill="currentColor" d="m8.5 4.5 7 7 1-1-2-2 3.3-3.3a2.12 2.12 0 0 0-3-3l-3.3 3.3-2-2Z"/>`,
	fill: `<path d="m2 11 9-9 7 7a1.6 1.6 0 0 1 0 2.3L11.3 18A1.6 1.6 0 0 1 9 18ZM9 9l8-8"/><path fill="currentColor" stroke="none" d="M2.6 13Q-1.6 19 2.6 19t0-6"/>`,
	gradient: `<path d="M1.5 4.5h17v11h-17z"/>
		<g stroke="none" fill="currentColor">
			<path opacity=".2" d="M5 5h3v10H5z"/>
			<path opacity=".4" d="M8 5h3v10H8z"/>
			<path opacity=".6" d="M11 5h3v10h-3z"/>
			<path opacity=".8" d="M14 5h2v10h-2z"/>
			<path d="M16 5h2v10h-2z"/>
		</g>`,
	pen: `<path d="m2 18 2-9 6.5-2.5 3 3L11 16Zm0 0 6-6"/><circle cx="8.5" cy="11.5" r="1" fill="currentColor"/><path fill="currentColor" d="m11.5 5 3-3L18 5.5l-3 3Z"/>`,
	freehand: `<path stroke="none" fill="currentColor" d="m1 19 1.8-5.6 3.8 3.8Zm2.8-6.8 9-9 4 4-9 9Zm10-10 .9-.9a1.6 1.6 0 0 1 2.2 0l1.8 1.8a1.6 1.6 0 0 1 0 2.2l-.9.9Z"/>`,
	text: `<path fill="currentColor" stroke="none" d="M2 2.5h16v5h-1.4Q16 4.3 13 4.3h-1.3v10.2q0 1.6 2.5 1.6v1.4H5.8v-1.4q2.5 0 2.5-1.6V4.3H7q-3 0-3.6 3.2H2Z"/>`,
	path: `<path d="M4 5c8 0 4 10 12 10"/><path fill="currentColor" d="M1.5 3h4v4h-4zm13 10h4v4h-4z"/>`,
};

const wordmark = `<svg xmlns="http://www.w3.org/2000/svg" width="236" height="64" viewBox="0 0 236 64">
	<path d="M5 9 37 19 47 40 35 52 14 42Z" fill="#73e1c1"/>
	<path d="M6 10 25 29M37 54 49 42" stroke="#263d3d" stroke-width="3"/>
	<circle cx="25" cy="29" r="4" fill="#263d3d"/>
	<text x="60" y="44" font-family="system-ui,sans-serif" font-weight="650" font-size="36" fill="#f7fafb">Graphite</text>
</svg>`;

export function northstarArtwork(): Plugin {
	const folder = path.resolve(__dirname, "../node_modules/lucide-static/icons");
	const icons = new Set(readdirSync(folder).map((f) => f.replace(/\.svg$/, "")));
	const prefix = "\0northstar-icon:";
	return {
		name: "northstar-artwork",
		enforce: "pre",
		resolveId(id) {
			if (id.startsWith("/../branding/") && id.endsWith(".svg")) return prefix + id;
		},
		load(id) {
			if (!id.startsWith(prefix)) return;
			const name = path
				.basename(id, ".svg")
				.replace(/^(general-|vector-|raster-)(.+)-tool$/, "$2")
				.replace(/-12px$/, "")
				.replace(/^node-(category-)?/, "");
			if (name.startsWith("graphite-logotype")) return "export default " + JSON.stringify(wordmark);
			if (name === "empty") return "export default " + JSON.stringify("");
			const size = id.match(/\/(\d+)x\d+/)?.[1] || "16";
			if (id.includes("/24x24-tools/") && Object.hasOwn(tools, name)) {
				const svg = `<svg class="ns-tool ns-tool-${name}" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 20 20"
					fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${tools[name]}</svg>`;
				return "export default " + JSON.stringify(svg);
			}
			const simple = name.replace(/^(keyboard|text|playback|transformation)-/, "");
			const fallback = name.startsWith("mouse-hint") ? "mouse" : id.includes("node-") ? "waypoints" : "shapes";
			const icon = [names[name], name, simple, ...simple.split("-").reverse()].find((part) => icons.has(part)) || fallback;
			const svg = readFileSync(path.join(folder, icon + ".svg"), "utf8")
				.replace(/^[\s\S]*?<svg/, "<svg")
				.replace(/width="24"/, `width="${size}"`)
				.replace(/height="24"/, `height="${size}"`);
			return "export default " + JSON.stringify(svg);
		},
		transformIndexHtml: {
			order: "pre",
			handler: (html) =>
				html
					.replace(/<link [^>]+>/g, "")
					.replace(/<svg id="loading-outline-replacement"><\/svg>/, wordmark)
					.replace("</head>", `<link rel="stylesheet" href="/northstar-chrome.css"></head>`),
		},
	};
}
