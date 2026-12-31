import { cachedWasm, downloadError, loadWasmParts, withProgress } from "/src/utility-functions/wasm-parts";
import init from "/wrapper/pkg/graphite_wasm_wrapper";
import wasmBinaryUrl from "/wrapper/pkg/graphite_wasm_wrapper_bg.wasm?url";

let stackPointer: WebAssembly.Global | undefined = undefined;
let emptyStackPointer = 0;

export async function initWasm() {
	const wasm = await loadWasm().catch((cause: unknown) => {
		// A connection can fail during the initial fetch or while reading the response stream.
		if (cause instanceof TypeError) throw new Error("The editor couldn't be loaded. Check your internet connection and reload the page.", { cause });
		if (typeof WebAssembly !== "undefined" && cause instanceof WebAssembly.CompileError) {
			throw new Error("Your browser couldn't read the editor files. Reload the page or try a different browser.", { cause });
		}
		throw cause;
	});

	if ("__stack_pointer" in wasm && wasm.__stack_pointer instanceof WebAssembly.Global) {
		stackPointer = wasm.__stack_pointer;
		emptyStackPointer = stackPointer.value;
	}

	return wasm;
}

// Reclaims the stack memory of Wasm code that an error stopped, which nothing else does since the error doesn't unwind Wasm's own stack.
// This must only be called while no Wasm code is running, as its memory would be overwritten.
export function resetWasmStack() {
	if (stackPointer) stackPointer.value = emptyStackPointer;
}

// Loads the editor's Wasm module, rejoining the parts that CI deployments split the binary into
// to fit under the single-file size limit (see `wasmSplitting` in `vite.config.ts`)
async function loadWasm() {
	if (__WASM_PART_COUNT__ <= 1 && __WASM_SIZE__ === 0) return init();

	// Preserve streaming compilation for builds that ship a single file.
	if (__WASM_PART_COUNT__ <= 1) {
		const cached = await cachedWasm(wasmBinaryUrl);
		const response = cached ?? (await fetch(wasmBinaryUrl));
		if (!response.ok) throw downloadError(response);
		const progress = cached ? undefined : showDownloadProgress();
		let loaded = 0;
		const stream = progress
			? withProgress(response, (bytes) => {
					loaded += bytes;
					progress(Math.min(loaded / __WASM_SIZE__, 1));
				})
			: response;
		// eslint-disable-next-line camelcase
		return init({ module_or_path: stream });
	}

	const urls = Array.from({ length: __WASM_PART_COUNT__ }, (_, index) => wasmBinaryUrl.replace(/\.wasm$/, `-part${index}.wasm`));
	const frame = import.meta.env.MODE === "northstar" ? window.frameElement : undefined;
	const resume = frame
		? (part: number, reason: string) =>
				new Promise<void>((retry, reject) => {
					const event = new CustomEvent("graphite-download-paused", { cancelable: true, detail: { part, count: urls.length, reason, retry } });
					if (frame.dispatchEvent(event)) reject(new TypeError("The editor could not resume its download"));
				})
		: undefined;
	const progress = showDownloadProgress();
	const detail: { progress: typeof progress; resume: typeof resume; prepared?: Promise<WebAssembly.Module> } = { progress, resume };
	if (frame) frame.dispatchEvent(new CustomEvent("graphite-wasm", { detail }));
	const module = await (detail.prepared ?? loadWasmParts(urls, __WASM_SIZE__, __WASM_PART_SIZE__, progress, resume));
	// eslint-disable-next-line camelcase
	return init({ module_or_path: module });
}

function showDownloadProgress(): ((progress: number) => void) | undefined {
	const screen = document.querySelector("[data-loading-screen]");
	const strokes = screen?.querySelector<SVGGElement>("[data-loading-strokes]");
	const label = screen?.querySelector("[data-loading-label]");
	if (!screen || !label) return;

	// The strokes ship in this bundle, so the initial HTML only needs the sketch and the three looping contours.
	const vi = document.documentElement.lang === "vi";
	screen.setAttribute("aria-label", vi ? "Đang tải Graphite" : "Downloading Graphite");
	screen.setAttribute("aria-valuenow", "0");
	label.textContent = "0%";
	const animate = strokes && !matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (animate) {
		screen.classList.add("downloading");
		strokes.innerHTML = __LOADING_STROKES__;
	}

	let target = 0;
	let filtered = 0;
	let drawn = 0;
	let frame: number | undefined;
	let lastTime = 0;

	const draw = (now: number) => {
		frame = undefined;
		if (!strokes?.isConnected) return;

		// Two short exponential filters soften both the jumps in progress and the changes in drawing speed.
		const weight = 1 - Math.exp(-Math.max(0, now - lastTime) / 55);
		lastTime = now;
		filtered += (target - filtered) * weight;
		drawn += (filtered - drawn) * weight;
		if (target - drawn > 0.0001) {
			frame = requestAnimationFrame(draw);
		} else {
			filtered = target;
			drawn = target;
		}
		strokes.style.setProperty("--loading-progress", String(drawn));
	};

	return (progress) => {
		if (!screen.isConnected) return;
		if (progress === 1) {
			// Never hold up initialization to finish an animation.
			if (frame !== undefined) cancelAnimationFrame(frame);
			strokes?.style.setProperty("--loading-progress", "1");
			label.textContent = vi ? "Đang khởi động…" : "Starting…";
			screen.setAttribute("aria-label", vi ? "Đang khởi động Graphite" : "Starting Graphite");
			screen.removeAttribute("aria-valuenow");
			return;
		}

		const percent = Math.floor(progress * 100);
		if (percent !== Math.floor(target * 100)) {
			label.textContent = `${percent}%`;
			screen.setAttribute("aria-valuenow", String(percent));
		}
		target = progress;
		if (animate && frame === undefined) {
			lastTime = performance.now();
			frame = requestAnimationFrame(draw);
		}
	};
}
