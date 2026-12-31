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
					.replace("</head>", "<style>svg.lucide{fill:none!important}.icon-button.emphasized svg.lucide{color:#222}.disabled svg.lucide{opacity:.5}</style></head>"),
		},
	};
}
