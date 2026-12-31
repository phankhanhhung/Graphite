import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import woff2 from 'wawoff2'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const run = (program, args, options) => execFileSync(program, args, { stdio: 'inherit', ...options })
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
if (!read(wasm + '.d.ts').includes('northstarRedraw(')) throw Error('Build WASM with the northstar feature first')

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
writeFileSync(out + '/engine-html.js', 'export default ' + JSON.stringify(html) + '\n')
rmSync(out + '/engine/index.html')
for (const file of ['app.js', 'drive.js', 'drafts.js', 'presentation.js']) cpSync('northstar/' + file, out + '/' + file)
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
  'Lato • Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic (http://www.typoland.com/) with Reserved Font Name "Lato".',
  read('node_modules/lato-font/README.md').split('## Licenses')[1].trim(),
  read('frontend/third-party-licenses.txt'),
].join('\n\n'))
