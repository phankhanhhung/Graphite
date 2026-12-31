import { writable } from "svelte/store";
import dictionary from "/src/vi.json";
import type { EditorWrapper, MenuListEntry, MenuSearchResult } from "/wrapper/pkg/graphite_wasm_wrapper";

const labels = new Map<string, string>(Object.entries(dictionary));
const english = (source: string) => source;

function vietnamese(source: string): string {
	if (!source) return source;
	const direct = labels.get(source);
	if (direct) return direct;
	// The dialog body includes file names. Do not translate their lines as UI labels.
	const files = /^(Documents with unsaved changes:|Affected documents?:)(\n[\s\S]+)$/.exec(source);
	if (files) return labels.get(files[1]) + files[2];
	const unsaved = /^("[\s\S]*")(\s+)has unsaved changes$/.exec(source);
	if (unsaved) return unsaved[1] + unsaved[2] + "có thay đổi chưa lưu";
	const data = dataDescription(source, vietnamese);
	if (data !== source) return data;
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
		.replace(/^(\d+) Nodes? Failed$/, "$1 nút gặp lỗi")
		.replace(/^(\d+) Nodes? Stopped$/, "Đã dừng $1 nút")
		.replace(/^Points: (.+)$/, "Điểm: $1")
		.replace(/^(\d+) \(Final at ([\d.,]+) s\)$/, "$1 (Kết thúc ở $2 giây)")
		.replace(/^Measuring Frame (\d+) of (\d+)$/, "Đang đo khung hình $1/$2")
		.replace(/^Exporting Frame (\d+) of (\d+)$/, "Đang xuất khung hình $1/$2")
		.replace(/^The render can't be saved as (.+)\.$/, "Không thể lưu kết quả dưới dạng $1.")
		.replace(/^"(.+)" couldn't be opened\.$/, "Không mở được tệp “$1”.")
		.replace(/^(\d+) documents? couldn't be reopened\.$/, "Không mở lại được $1 tài liệu.")
		.replace(/^Release Series: (.+)$/, "Dòng phát hành: $1")
		.replace(/^Branch: (.+)$/, "Nhánh: $1")
		.replace(/^Commit: (.+)$/, "Mã phiên bản: $1")
		.replace(/^Copyright © (.+) Graphite contributors$/, "Bản quyền © $1 thuộc về các cộng tác viên Graphite")
		.replace(/^In the session \((\d+)\)$/, "Trong phiên ($1)")
		.replace(/^(\d+) uses$/, "$1 lượt dùng")
		.replace(/^Used by (\d+) node inputs?\.$/, "Có $1 đầu vào nút đang dùng.")
		.replace(/^The editor download failed \(HTTP (\d+)\)\. Reload the page to try again\.$/, "Không tải được trình biên tập (HTTP $1). Hãy tải lại trang.")
		.replace(/^(\d+) More Nodes$/, "Thêm $1 nút")
		.replace(/^(\d+) changes?$/, "$1 thay đổi")
		.replace(/^(\d+) min ago$/, "$1 phút trước")
		.replace(/^(\d+) h ago$/, "$1 giờ trước")
		.replace(/^(\d+) days ago$/, "$1 ngày trước");
}

// Only format generated data descriptions. Attribute keys, literal values and
// the named layer in the data panel's breadcrumb trail are document content.
export function dataDescription(source: string, t: typeof english): string {
	if (t === english) return source;
	if (
		source === "Image has no area" ||
		source === "This raster data is a texture on the GPU. It currently cannot be displayed here." ||
		source === "Visualization of this data type is not yet supported"
	) {
		return labels.get(source) ?? source;
	}
	const list = /^([A-Za-z0-9]+)\[\] \((\d+) items?\)$/.exec(source);
	if (list) return (labels.get(list[1]) || list[1]) + "[] (" + list[2] + " mục)";
	return source
		.replace(/^Stroke \((\d+) samples?\)$/, "Nét ($1 mẫu)")
		.replace(/^Transfer Curve \((\d+) points?\)$/, "Đường cong chuyển đổi ($1 điểm)")
		.replace(/^Image \((\d+) x (\d+)\)$/, "Ảnh ($1 × $2)")
		.replace(/^Brushwork \((\d+) x (\d+)\)$/, "Nét cọ ($1 × $2)")
		.replace(/^Color \(#([\da-fA-F]+)\)$/, "Màu (#$1)")
		.replace(/^Gradient \((\d+) stops\)$/, "Chuyển sắc ($1 mốc)")
		.replace(/^Node (\d+)$/, "Nút $1");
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
			const layers = /^(Moved|Rotated|Skewed|Resized|Duplicated|Pasted|Deleted|Cut) (a|\d+) (Layer|Node)s?$/.exec(label);
			if (layers) {
				const verb = layers[1] === "Cut" ? "Đã cắt" : t(layers[1]);
				const count = layers[2] === "a" ? "" : layers[2] + " ";
				return verb + " " + count + (layers[3] === "Layer" ? "lớp" : "nút") + suffix;
			}
			const drawn = /^Drew an? (.+)$/.exec(label);
			if (drawn) return "Đã vẽ " + t(drawn[1]).toLowerCase() + suffix;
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
	// The graph draws node names and diagnostic badges. Keep long help paragraphs in JS.
	const names = vi ? Object.fromEntries([...labels].filter(([name]) => (name.length < 120 || name.includes("{}")) && !name.includes("\n"))) : {};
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
