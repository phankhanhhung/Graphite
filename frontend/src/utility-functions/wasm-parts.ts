// Split builds can reuse each completed part even when another connection fails.
// A retry includes reading the entire body: fetch() resolves as soon as headers arrive.
const RETRY_DELAYS = [500, 1500, 3000];
const IDLE_MS = 12000;

export async function cachedWasm(url: string): Promise<Response | undefined> {
	try {
		return await caches.match(url);
	} catch {
		// Cache Storage may be unavailable in a private window.
		return undefined;
	}
}

export function withProgress(response: Response, received: (bytes: number) => void): Response {
	if (!response.body) return response;
	const counter = new TransformStream<Uint8Array, Uint8Array>({
		transform(chunk, controller) {
			received(chunk.byteLength);
			controller.enqueue(chunk);
		},
	});
	return new Response(response.body.pipeThrough(counter), { headers: response.headers });
}

export function downloadError(response: Response): Error {
	return new Error(`The editor download failed (HTTP ${response.status}). Reload the page to try again.`, { cause: response });
}

async function readPart(url: string, expected: number, signal: AbortSignal, report: (bytes: number) => void): Promise<Blob> {
	const cached = await cachedWasm(url);
	if (cached?.ok) {
		const blob = await cached.blob().catch(() => undefined);
		if (blob?.size === expected) return blob;
	}

	for (let attempt = 0; ; attempt++) {
		signal.throwIfAborted();
		const request = new AbortController();
		const abort = () => request.abort();
		signal.addEventListener("abort", abort, { once: true });
		let timeout = setTimeout(abort, IDLE_MS);
		let loaded = 0;
		let response: Response | undefined;
		try {
			response = await fetch(url, { signal: request.signal, cache: attempt || cached ? "reload" : "default" });
			if (!response.ok) {
				void response.body?.cancel().catch(() => undefined);
				throw downloadError(response);
			}
			const part = await withProgress(response, (bytes) => {
				clearTimeout(timeout);
				timeout = setTimeout(abort, IDLE_MS);
				loaded += bytes;
				report(Math.min(loaded, expected - 1));
			}).blob();
			if (part.size !== expected) throw new TypeError(`Unexpected WebAssembly part size: ${part.size} of ${expected}`);
			return part;
		} catch (cause) {
			signal.throwIfAborted();
			// Don't retry missing assets, permission errors or a server-directed pause.
			if (response && !response.ok) {
				if (![408, 500, 502, 503, 504].includes(response.status) || response.headers.has("Retry-After")) throw cause;
			} else if (!(cause instanceof TypeError || cause instanceof DOMException)) throw cause;
			if (attempt >= RETRY_DELAYS.length) {
				if (cause instanceof DOMException) throw new TypeError("WebAssembly transfer interrupted", { cause });
				throw cause;
			}
		} finally {
			clearTimeout(timeout);
			signal.removeEventListener("abort", abort);
		}
		await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt]));
	}
}

export async function loadWasmParts(urls: string[], totalSize: number, partSize: number, progress?: (fraction: number) => void): Promise<Blob[]> {
	const batch = new AbortController();
	let total = 0;
	const parts = urls.map(async (url, index) => {
		const expected = Math.min(partSize, totalSize - index * partSize);
		// Count the high-water mark once per part, even after an interrupted read.
		let counted = 0;
		const report = (bytes: number) => {
			if (bytes <= counted) return;
			total += bytes - counted;
			counted = bytes;
			progress?.(total / totalSize);
		};
		const blob = await readPart(url, expected, batch.signal, report);
		report(blob.size);
		return blob;
	});
	try {
		return await Promise.all(parts);
	} catch (error) {
		batch.abort();
		throw error;
	}
}
