import test from "node:test";
import assert from "node:assert/strict";
import { setupViewportResizeObserver, viewportLength } from "../frontend/src/utility-functions/viewports.ts";

test("viewport keeps browser pixel snapping at integral and fractional display scales", () => {
	for (const [css, pixels, scale] of [[575, 1150, 2], [1035.796875, 1295, 1.25], [575, 862, 1.5], [575, 863, 1.5], [288.25, 289, 1]]) {
		assert.equal(viewportLength(css, pixels, scale), pixels / scale);
	}
});

test("viewport keeps its CSS size if device pixels are unavailable, stale or reported as CSS pixels", () => {
	for (const reported of [undefined, 0, NaN, 1036, 1554]) {
		assert.equal(viewportLength(1035.796875, reported, 2), 1035.796875);
	}
	assert.equal(viewportLength(575, 1150, 1), 575);
});

test("a hidden viewport sends no empty size and a display change preserves the ruler offset", (t) => {
	class Element {
		getBoundingClientRect() { return { x: 84, y: 110 }; }
		closest() { return { getBoundingClientRect: () => ({ x: 32, y: 78 }) }; }
	}
	const target = new Element();
	let notify;
	const calls = [];
	const editor = { updateViewport: (...args) => calls.push(args) };
	const screen = { document: { querySelectorAll: () => [target] }, devicePixelRatio: 2 };
	for (const [key, value] of Object.entries({
		window: screen,
		HTMLElement: Element,
		ResizeObserver: class {
			constructor(callback) { this.callback = callback; }
			observe(element) { assert.equal(element, target); notify = this.callback; }
			disconnect() { notify = undefined; }
		},
	})) {
		const previous = Object.getOwnPropertyDescriptor(globalThis, key);
		t.after(() => {
			if (previous) Object.defineProperty(globalThis, key, previous);
			else delete globalThis[key];
		});
		globalThis[key] = value;
	}
	const dispose = setupViewportResizeObserver(editor);
	notify([{ target, contentRect: { width: 0, height: 575 } }]);
	assert.deepEqual(calls, []);
	const entry = { target, contentRect: { width: 1040, height: 575 }, devicePixelContentBoxSize: [{ inlineSize: 1040, blockSize: 575 }] };
	notify([entry]);
	dispose();
	assert.equal(notify, undefined);
	screen.devicePixelRatio = 1.5;
	const stop = setupViewportResizeObserver(editor);
	notify([{ ...entry, devicePixelContentBoxSize: undefined }]);
	stop();
	assert.deepEqual(calls, [[84, 110, 1040, 575, 2, 20, 32], [84, 110, 1040, 575, 1.5, 20, 32]]);
});
