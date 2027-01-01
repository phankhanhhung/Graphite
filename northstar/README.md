# Graphite for NorthStar

This preview embeds the Graphite web editor in its own frame. Home supplies the session, locale, file picker, permissions and Drive API. The editor and Drive controls follow the Home language (Vietnamese or English) without reloading the drawing.

The editable names, file contents and menu action values are independent of the display locale. Keep English source strings in the editor, add their Vietnamese equivalents to `frontend/src/vi.json`, and translate only at presentation boundaries. The node graph uses the same catalog when it draws its labels. The shell walk switches languages with a dialog open and with an unsaved layer, searches for a node without accents and verifies names on Drive.

The embedded editor uses the same dark panels and blue selection as miniPaint. The tool shelf renders 20 px icons inside 32 px buttons. Its compact separator height also feeds the column calculation. Keep the NorthStar-only rules in `frontend/northstar-chrome.css` and the compact tool drawings in `frontend/vite.northstar.ts`. No miniPaint installation or asset request is needed.

## Build

Use Node 22 or newer, Rust with the `wasm32-unknown-unknown` target, the wasm-bindgen CLI matching Cargo.lock, cargo-about and NorthStar CLI. This checkout was tested with Node 24, Rust nightly, wasm-bindgen 0.2.129 and cargo-about 0.9.2. Start with a clean clone without the separately licensed official branding directory. The integration uses Lucide icons and an independent label. Third-party notices are packaged with the editor.

```sh
npm ci
npm ci --prefix frontend --include=dev
npm test
ns build
ns walk --shell <test-shell-folder> --shots <output-folder>
npm run dev -- --shell <test-shell-folder> --drive <drive-repo-folder>
```

Use an unpacked NorthStar test shell with a built Home. The optional Drive repo needs its own built version and local components. The preview uses a private browser disk on port 4517. Use the same origin to reopen files. The shell test uses a simulated company Drive. For a cross-app test, pass both built apps, Drive components and `northstar/drive-walk.mjs` to the test shell's `runWalk`, with Drive as the starting app.

`npm run build:remote` builds the engine and wrapper. The CLI assembles the version in `dist/version`. For frontend-only development after a full build, set `NORTHSTAR_FRONTEND_ONLY=1` before `ns build`. Set `NORTHSTAR_GRAPHITE=1` for Svelte checks inside frontend.

NorthStar downloads at most three 2 MiB WebAssembly parts at a time into one buffer. Each part must have the expected length. An interrupted, incomplete or stalled part (12 seconds without progress) gets up to three retries after 0.5, 1.5 and 3 seconds. A short Retry-After from the storage worker extends that wait.

If downloads still fail, Retry resumes in the same frame one part at a time. Completed parts stay in memory until the frame closes. Keep the tab open to resume. The editor initializes only after all parts arrive and Drive writes stay disabled until the design is visible.

### Local Memory64 build

Run `npm run build:dual -- NORTHSTAR_ROOT NEW_OUTPUT --control` to take a single source snapshot and build a WASM32 fallback and a compressed WASM64 engine. Use absolute paths, a NorthStar checkout containing `scripts/wasm/graphics-build.py`, and a new output directory outside both repositories. The build requires Python 3.12+, Rust nightly with rust-src, the locked Cargo sources cached locally, matching wasm-bindgen and the generated license list. Point `WASM_BINDGEN` at the CLI if needed.

Use `NEW_OUTPUT/pair` for the Home test shell. The optional `--control` retains an uncompressed WASM64 package for comparisons. With both packages available, `--pair-only DIST32 DIST64` validates and combines them in a fresh destination. The normal release build stays unchanged.

### SVG and navigation regression test

After changes to the Rust engine, rebuild the WebAssembly wrapper and frontend together. Pass `northstar/navigation-walk.mjs` as the walk module to the test shell's `runWalk` with Graphite as the starting app. Run it once with the simulated company Drive. Then pass `{ ...walk, drive: false }`, both built apps and Drive components to verify reopening through the private Drive file list. The test imports 1,000 sibling shapes, cancels and commits panel drags, checks pan and wheel rendering against a forced redraw, then verifies layer IDs and ordering after reopening.

Large sibling stacks are split into unstyled folders during SVG import. Each shape remains a separate layer. During navigation, the WebGL preview can briefly show a clipped edge until the next full render. On release, check that the artwork returns to full detail and that merely moving the view creates no extra Drive revision.

For drawings with at least 2,048 entries in the layer tree, check the NorthStar camera path with the 10,000-layer grouped fixture in NorthStar's `scripts/render/graphics`. Test a middle-button drag from idle, wheel movement after a pan, and a redraw after release. A clipped source needs refreshing only when it exposes missing artwork. The frame loop wakes on input and keeps running for playback, caret, snapping and other active listeners. Idle polling for history and sync runs every 200 ms, independently of the one-second document autosave.

For the stepwise pan regression, measure the cached artwork bounds before the first camera change. With a 32 by 23 pixel first step, using the new camera to interpret old footprints would shift those bounds and force a full evaluation mid-drag. Set `GRAPHICS_AFTER_WHEEL=1` for the 10,000-layer benchmark to include an immediate wheel-to-gutter transition. Confirm the inspector tracks the pointer, Escape restores its width, release keeps the final width, and neither path leaves fixed widths on the layers or inspector contents. Saving the view alone can wait for panel resizing. Content changes still use the normal autosave schedule.

## File handling

- Home routes are `/graphite`, `/graphite/new` and `/graphite/file-<id>`. Graphite is included with `drive.files` in CORE. The file kind is `northstar.graphite.design`.
- Press M and drag to draw a rectangle. Ctrl+S or File → Save writes the active tab's native .graphite bytes through Home. Save As creates a fresh file. A failed, incomplete or conflicting save leaves the original intact.
- An outstanding sync is shown separately from a confirmed Drive write. Keep the tab open until saving finishes. The private disk stays in the current browser.
- On an in-app switch to another Home app, the integration attempts to keep edited drawings on that account's local disk through `disk.held`. The Drafts button restores a separate copy. Closing the browser, a crash or unavailable local storage may prevent recovery. Save explicitly before leaving.
- The engine uses WebGL 2. Its working set stays in memory. The embedded build omits the upstream service worker and shared browser session restoration.
- On a file route, Graphite first reads the exact Drive ID. After 12 seconds the user can wait or retry. A late response from a superseded read cannot bind a revision. While online, Graphite allows one additional read after an interrupted transfer or a slow company Drive startup. Save and Save As remain unavailable until the document has been decoded and painted.
- If the read is still pending after 150 ms, the shell can download and compile the static engine at low network priority. Data Saver skips this step. The editor frame starts only after the file passes validation. Retrying the same read can reuse the engine for up to one minute after a network failure. The retry always requests the document and its revision from Drive again. Leaving the route cancels outstanding engine downloads.
- To check the overlap, delay the first Drive index or interrupt the first three design downloads in an isolated browser. Check that engine requests start before the file response, each successful part is fetched once, and neither save button is available while waiting. After recovery verify the original file ID, revision, hash, layers and text in another browser.
- Hiding the page or collapsing the frame pauses the first-paint timeout. On return, the editor renders its live graph again without reopening the file or committing changes. Test a switch away during Drive open and after an unsaved edit, then return at the same window size and check the artwork, layer contents and revision.
- Home blocks external font requests. This build serves the default Lato family (five weights, upright and italic) from the same version as the editor. It does not replace other font families in imported designs.

Publish the remote version and register its manifest with the gateway before enabling it. Existing Drive access and restrictions apply.
