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

// Fill the final buffer directly. A retry overwrites only its own slice. In particular,
// don't pipe large downloads through Response.blob() and a second response in Chrome.
class IncompletePart extends TypeError {}

async function transfer(response: Response, output: Uint8Array, signal: AbortSignal, received: (n: number) => void) {
	const reader = response.body?.getReader();
	if (!reader) throw new IncompletePart("Missing WebAssembly body");
	let offset = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			if (value.length > output.length - offset) throw new IncompletePart("Oversized WebAssembly part");
			output.set(value, offset);
			offset += value.length;
			if (value.length) received(Math.min(offset, output.length - 1));
		}
		if (offset !== output.length) throw new IncompletePart(`Unexpected WebAssembly part size: ${offset} of ${output.length}`);
	} catch (cause) {
		void reader.cancel().catch(() => undefined);
		throw cause;
	} finally {
		reader.releaseLock();
	}
}

function retryDelay(response: Response | undefined, attempt: number): number | undefined {
	const backoff = RETRY_DELAYS[attempt];
	if (backoff === undefined || !response || response.ok) return backoff;
	if (![408, 429, 500, 502, 503, 504].includes(response.status)) return;
	const after = response.headers.get("Retry-After");
	if (!after) return backoff;
	// The Home worker asks for 5 seconds when storage is unavailable. Respect longer
	// pauses by leaving the next attempt to the user instead of retrying too early.
	const wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
	if (Number.isFinite(wait) && wait <= 15000) return Math.max(wait, backoff);
}

async function readPart(url: string, output: Uint8Array, signal: AbortSignal, report: (bytes: number) => void, resume: boolean) {
	const cached = resume ? undefined : await cachedWasm(url);
	if (cached?.ok) {
		try {
			await transfer(cached, output, signal, report);
			return;
		} catch {
			// Ignore a partial or unreadable Cache Storage entry.
		}
	}

	for (let attempt = 0; ; attempt++) {
		signal.throwIfAborted();
		const request = new AbortController();
		const abort = () => request.abort();
		signal.addEventListener("abort", abort, { once: true });
		let timeout = setTimeout(abort, IDLE_MS);
		let response: Response | undefined;
		let delay: number | undefined;
		try {
			response = await fetch(url, { signal: request.signal, cache: attempt || cached || resume ? "reload" : "default" });
			if (!response.ok) {
				void response.body?.cancel().catch(() => undefined);
				throw downloadError(response);
			}
			await transfer(response, output, request.signal, (bytes) => {
				clearTimeout(timeout);
				timeout = setTimeout(abort, IDLE_MS);
				report(bytes);
			});
			return;
		} catch (cause) {
			signal.throwIfAborted();
			if ((!response || response.ok) && !(cause instanceof TypeError || cause instanceof DOMException)) throw cause;
			delay = retryDelay(response, attempt);
			if (delay === undefined) throw cause;
		} finally {
			clearTimeout(timeout);
			signal.removeEventListener("abort", abort);
		}
		await new Promise((resolve) => setTimeout(resolve, delay));
	}
}

type ResumeDownload = (part: number, reason: string) => Promise<void>;

export async function loadWasmParts(urls: string[], totalSize: number, partSize: number, progress?: (fraction: number) => void, resume?: ResumeDownload) {
	const bytes = new Uint8Array(totalSize);
	const complete = new Set<number>();
	const counted = urls.map(() => 0);
	let total = 0;
	let resuming = false;

	// Retain completed slices across a manual retry. A fresh queue only contains
	// missing parts, and uses a single connection at a time after repeated failures.
	while (complete.size < urls.length) {
		const batch = new AbortController();
		const queue = urls.map((_, i) => i).filter((i) => !complete.has(i));
		async function worker() {
			while (!batch.signal.aborted) {
				const i = queue.shift();
				if (i === undefined) return;
				const output = bytes.subarray(i * partSize, (i + 1) * partSize);
				const report = (n: number) => {
					if (n <= counted[i] || batch.signal.aborted) return;
					total += n - counted[i];
					counted[i] = n;
					progress?.(total / totalSize);
				};
				try {
					await readPart(urls[i], output, batch.signal, report, resuming);
					batch.signal.throwIfAborted();
					complete.add(i);
					report(output.length);
				} catch (cause) {
					if (batch.signal.aborted) return;
					batch.abort();
					if (!resume) throw cause;
					const http = cause instanceof Error && cause.cause instanceof Response ? cause.cause.status : undefined;
					const reason = http ? `HTTP ${http}` : cause instanceof IncompletePart ? "size" : cause instanceof DOMException && cause.name === "AbortError" ? "timeout" : "network";
					await resume(i + 1, reason);
					resuming = true;
				}
			}
		}
		await Promise.all(Array.from({ length: resuming ? 1 : Math.min(3, urls.length) }, worker));
	}
	return bytes;
}
