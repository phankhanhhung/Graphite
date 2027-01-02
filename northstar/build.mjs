import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import woff2 from 'wawoff2'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const run = (program, args, options) => execFileSync(program, args, { stdio: 'inherit', ...options })
if (process.argv[2] === '--dual') {
  const [, , , checkout, output, ...flags] = process.argv
  if (!checkout || !output) throw Error('npm run build:dual -- NORTHSTAR_ROOT NEW_OUTPUT [--control | --pair-only DIST32 DIST64]')
  // Only the isolated builds invoke --frontend-only. Do not replace dist-remote.
  run(process.env.PYTHON || 'python', [resolve(checkout, 'scripts/wasm/graphics-build.py'), 'graphite', process.cwd(), output, ...flags])
  process.exit(0)
}
const read = path => readFileSync(path, 'utf8')
if (!existsSync('frontend/node_modules/vite') || !existsSync('node_modules/lucide-static')) {
  throw Error('Run npm ci and npm ci --prefix frontend --include=dev first')
}
const wasm = 'frontend/wrapper/pkg/graphite_wasm_wrapper'
if (existsSync('branding')) throw Error('Use a clean checkout without the official branding directory')
if (!process.argv.includes('--frontend-only') && process.env.NORTHSTAR_FRONTEND_ONLY !== '1') {
  const target = resolve(process.env.CARGO_TARGET_DIR || 'target')
  run('cargo', ['build', '--locked', '--release', '--lib', '--package', 'graphite-wasm-wrapper', '--features', 'northstar', '--target', 'wasm32-unknown-unknown'])
  run('wasm-bindgen', ['--target', 'web', '--out-name', 'graphite_wasm_wrapper', '--out-dir', 'frontend/wrapper/pkg',
    resolve(target, 'wasm32-unknown-unknown/release/graphite_wasm_wrapper.wasm'), '--no-demangle'])
  run('cargo', ['run', '--locked', '-p', 'third-party-licenses'])
}
const bindings = read(wasm + '.d.ts')
if (!['northstarRedraw(', 'northstarNavigation(', 'northstarGutterResize('].every(name => bindings.includes(name))) {
  throw Error('Rebuild WASM with the northstar feature before building the frontend')
}

const out = resolve('dist-remote')
rmSync(out, { recursive: true, force: true })
mkdirSync(out)
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--base', './', '--mode', 'northstar', '--outDir', resolve(out, 'engine'), '--emptyOutDir'], {
  cwd: 'frontend',
  env: { ...process.env, NORTHSTAR_GRAPHITE: '1', SPLIT_WASM: '1' },
})
// The shell serves assets at versioned paths. Embed the HTML so no document
// navigation, service worker or global stylesheet can take over Home.
const html = read(out + '/engine/index.html')
// Use the same downloader and the exact files emitted by Vite in both realms.
// Only the shell can start work while the Drive read is still pending.
const ts = createRequire(resolve('frontend/package.json'))('typescript')
const loader = ts.transpileModule(read('frontend/src/utility-functions/wasm-parts.ts'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
const assets = out + '/engine/assets/'
const parts = readdirSync(assets).filter(n => /^graphite_wasm_wrapper_bg-.*-part\d+\.wasm$/.test(n))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
const lengths = parts.map(n => statSync(assets + n).size)
const size = statSync(wasm + '_bg.wasm').size
if (parts.length < 2 || parts.some((part, i) => !part.endsWith('-part' + i + '.wasm')) ||
    lengths.slice(0, -1).some(length => length !== lengths[0]) || lengths.reduce((a, b) => a + b, 0) !== size) {
  throw Error('Unexpected Graphite WASM split')
}
writeFileSync(out + '/engine-html.js', [
  'export default ' + JSON.stringify(html) + ';',
  loader,
  'const parts = ' + JSON.stringify(parts) + ';',
  'export const prepareEngine = () => prepareWasm(parts.map(p => new URL("./engine/assets/" + p, import.meta.url).href), ' + size + ', ' + lengths[0] + ');',
].join('\n'))
rmSync(out + '/engine/index.html')
for (const file of ['app.js', 'drive.js', 'drafts.js', 'presentation.js', 'file-bar.js', 'editor.js', 'editor-theme.js']) cpSync('northstar/' + file, out + '/' + file)
// The text engine reads SFNT bytes. Unpack the complete fonts at build time
// so the same-origin catalog also works with Vietnamese text and no external API.
const fonts = out + '/engine/fonts'
mkdirSync(fonts, { recursive: true })
for (const [weight, style] of [[100, 'hairline'], [300, 'light'], [400, 'normal'], [700, 'bold'], [900, 'black']]) {
  for (const suffix of ['', '-italic']) {
    const name = 'lato-' + style + suffix
    const bytes = readFileSync('node_modules/lato-font/fonts/' + name + '/' + name + '.woff2')
    writeFileSync(fonts + '/lato-' + weight + suffix + '.ttf', await woff2.decompress(bytes))
  }
}
writeFileSync(fonts + '/lato.css', '@font-face{font-family:Lato;src:url("./lato-400.ttf") format("truetype");font-display:swap}')
cpSync('demo-artwork', out + '/engine/demo-artwork', { recursive: true })
writeFileSync(out + '/engine/third-party-licenses.txt', [
  'Graphite • https://github.com/GraphiteEditor/Graphite • Modified for NorthStar',
  read('LICENSE-MIT'), read('LICENSE-APACHE'), 'Lucide', read('node_modules/lucide-static/LICENSE'),
  // cargo-about's default feature set omits the embedded WASM allocator.
  'dlmalloc • https://github.com/alexcrichton/dlmalloc-rs', read('northstar/dlmalloc-LICENSE-MIT.txt'),
  'Lato • Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic (http://www.typoland.com/) with Reserved Font Name "Lato".',
  read('node_modules/lato-font/README.md').split('## Licenses')[1].trim(),
  read('frontend/third-party-licenses.txt'),
].join('\n\n'))
