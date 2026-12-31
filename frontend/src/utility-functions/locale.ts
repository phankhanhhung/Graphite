import { writable } from "svelte/store";
import dictionary from "/src/vi.json";
import type { EditorWrapper, MenuListEntry, MenuSearchResult } from "/wrapper/pkg/graphite_wasm_wrapper";

const labels = new Map<string, string>(Object.entries(dictionary));
const english = (source: string) => source;

function vietnamese(source: string): string {
	if (!source) return source;
	const direct = labels.get(source);
	if (direct) return direct;
	// Rust doc comments may be wrapped to different widths by the node macro.
	if (source.includes("\n") || source.includes("  ")) {
		const paragraph = labels.get(source.replace(/\s+/g, " ").trim());
		if (paragraph) return paragraph;
		const blocks = source.split("\n\n");
		if (blocks.length > 1) return blocks.map(vietnamese).join("\n\n");
	}
	const namedNode = /^(.+?) (\(.*\))$/.exec(source);
	if (namedNode && labels.has(namedNode[1])) return labels.get(namedNode[1]) + " " + namedNode[2];
	const numbered = /^(Page|Artboard|Untitled Layer|Untitled Document|Layer|Frame|Input|Output|Stop|Point) (\d+)$/.exec(source);
	if (numbered) return (labels.get(numbered[1]) || numbered[1]) + " " + numbered[2];
	const suffix = /^(.*?)([:…]|\.\.\.| \([A-Z0-9+-]+\))$/.exec(source);
	if (suffix && labels.has(suffix[1])) return labels.get(suffix[1]) + suffix[2];
	if (source.includes("\n")) return source.split("\n").map(vietnamese).join("\n");
	return source
		.replace(/^The editor download failed \(HTTP (\d+)\)\. Reload the page to try again\.$/, "Không tải được trình biên tập (HTTP $1). Hãy tải lại trang.")
		.replace(/^(\d+) More Nodes$/, "Thêm $1 nút")
		.replace(/^(\d+) changes?$/, "$1 thay đổi")
		.replace(/^(\d+) min ago$/, "$1 phút trước")
		.replace(/^(\d+) h ago$/, "$1 giờ trước")
		.replace(/^(\d+) days ago$/, "$1 ngày trước");
}

// Only generated history steps are translated. Keep the target of a rename intact.
export function historyLabel(source: string, t: typeof english): string {
	if (t === english || !source) return source;
	const renamed = /^(Renamed a Layer to|Renamed a Node to) (.*)$/.exec(source);
	if (renamed) return t(renamed[1]) + " " + renamed[2];
	return source
		.split(", ")
		.map((part) => {
			const suffix = part.match(/ ×\d+$/)?.[0] ?? "";
			const label = part.slice(0, part.length - suffix.length);
			const text = t(label)
				.replace(/^Changed the Parameters of /, "Đã sửa tham số của ")
				.replace(/^Changed What (.+) Does$/, "Đã đổi chức năng của $1")
				.replace(/^Changed (.+?) of (.+)$/, "Đã đổi $1 của $2")
				.replace(/^Moved (.+) in the Graph$/, "Đã dời $1 trong sơ đồ")
				.replace(/^Reset the Name of /, "Đã đặt lại tên của ")
				.replace(/^(\d+) More$/, "Thêm $1 mục")
				.replace(
					/^(Added|Removed|Locked|Unlocked|Pinned|Unpinned|Showed|Hid|Made a Layer of|Made a Node of|Set Parameter|Set Node|Set Document|Set Subgraph) /,
					(_, action: string) => t(action) + " ",
				);
			return text + suffix;
		})
		.join(", ");
}

// Look up presentation strings only. The backend still receives its original
// menu values, commands, keyboard shortcuts and editable text in both locales.
export const translate = writable(document.documentElement.lang === "vi" ? vietnamese : english);

export function setLocale(editor: EditorWrapper, language: string) {
	const vi = language === "vi";
	document.documentElement.lang = vi ? "vi" : "en";
	translate.set(vi ? vietnamese : english);
	// The graph renderer only draws single-line names. Keep documentation in JS.
	const names = vi ? Object.fromEntries([...labels].filter(([name]) => name.length < 80 && !name.includes("\n"))) : {};
	editor.northstarLabels(JSON.stringify(names));
}

function fold(text: string): string {
	return text.normalize("NFD").toLowerCase().replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

// Prefer Vietnamese matches, including unaccented queries in nested menus.
// Otherwise keep the editor's original fuzzy results and keyword shortcuts.
export function menuMatches(sections: MenuListEntry[][], query: string, results: MenuSearchResult[], t: typeof english): MenuSearchResult[] {
	if (t === english || !query.trim()) return results;
	const needle = fold(query.trim());
	const translated: MenuSearchResult[] = [];
	function visit(groups: MenuListEntry[][], path: string[]) {
		for (const entry of groups.flat()) {
			const valuePath = [...path, entry.value];
			if (entry.children?.length) visit(entry.children, valuePath);
			else if (!entry.font && t(entry.label) !== entry.label && fold(t(entry.label)).includes(needle)) {
				translated.push({ valuePath, keyword: undefined, labelMatches: [], keywordMatches: [] });
			}
		}
	}
	visit(sections, []);
	return translated.length ? translated : results;
}
