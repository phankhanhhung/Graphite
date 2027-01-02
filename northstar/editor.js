import theme from './editor-theme.js'

// The document and the dock stay mounted during resize. Show the original
// inspector/layers subdivision as a drawer only for the side-by-side layout.
// No changes to saved split weights or user-defined panel layouts.
export function panelButton(doc, locale) {
  const bar = doc?.querySelector('.main-window > .title-bar')
  if (!bar) return
  const toggle = doc.createElement('button')
  toggle.type = 'button'
  toggle.className = 'ns-dock-toggle'
  const show = open => toggle.setAttribute('aria-expanded', String(open))
  const translate = lang => {
    toggle.textContent = lang === 'vi' ? 'Bảng' : 'Panels'
    toggle.title = lang === 'vi' ? 'Thuộc tính và các lớp' : 'Properties and layers'
  }
  translate(locale)
  show(false)
  toggle.addEventListener('click', () => show(toggle.getAttribute('aria-expanded') !== 'true'))
  doc.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !doc.querySelector('[data-dialog]')) show(false)
  })
  doc.defaultView.matchMedia('(max-width: 600px)').addEventListener('change', () => show(false))
  bar.prepend(toggle)
  return translate
}

// CSS is part of srcdoc on both engines. Leave the document, rulers, node
// type colours and colour pickers on Graphite's own palette.
export default theme + `
body .main-window :is(.menu-bar, .tool-shelf, .control-bar, .inspector, .layers,
  .tab-bar, .status-bar, .floating-menu-content) {
  --color-2-mildblack: var(--ec-surface);
  --color-3-darkgray: var(--ec-surface-2);
  --color-4-dimgray: var(--ec-border);
  --color-5-dullgray: var(--ec-line);
  --color-b-lightgray: var(--ec-muted);
  --color-d-mildwhite: var(--ec-text);
  accent-color: var(--ec-accent);
}
.main-window .panel .tab-bar, .main-window .document .tool-shelf,
.main-window .panel .control-bar, .main-window .panel .inspector,
.main-window .panel .layers, .main-window .title-bar {
  background-color: var(--ec-surface);
  color: var(--ec-text);
}
.main-window .tab-bar .tab.active {
  box-shadow: inset 0 -2px var(--ec-accent);
  background-color: var(--ec-surface-2);
}
.main-window :is(.tool-shelf, .control-bar, .inspector, .dialog, .layers)
  :is(.icon-button, .text-button, .dropdown-box, .field-input) {
  border-radius: var(--ec-radius-s);
}
.main-window .tool-shelf .icon-button.emphasized,
.main-window .menu-list .floating-menu-content .row:is(.hovered,.open,.active):not(.disabled) {
  background-color: var(--ec-accent-soft);
  box-shadow: inset 0 0 0 1px var(--ec-accent);
  color: var(--ec-text);
}
.main-window .menu-list .floating-menu-container .floating-menu-content,
.main-window .dialog .floating-menu-container .floating-menu-content {
  background: var(--ec-surface);
  border-color: var(--ec-line);
  border-radius: var(--ec-radius-m);
  box-shadow: var(--ec-shadow-2);
  max-width: calc(100vw - 8px);
  box-sizing: border-box;
}
.main-window .dialog > .floating-menu-container > .floating-menu-content {
  border-radius: var(--ec-radius-l);
  box-shadow: var(--ec-shadow-3);
  max-height: calc(100dvh - 12px);
  overflow: auto;
  overscroll-behavior: contain;
}
.main-window .dialog .footer-area { background: var(--ec-surface-2); }
.main-window :is(button,input,select,[tabindex]):focus-visible {
  outline: 2px solid var(--ec-accent);
  outline-offset: -2px;
}
.ns-dock-toggle { display: none; }
@media (max-width: 600px) {
  .main-window:has(> .workspace > .workspace-grid-subdivision:first-child .document):has(
    > .workspace > [data-gutter-horizontal]:nth-child(2) + .workspace-grid-subdivision:last-child :is(.inspector,.layers)
  ):not(:has(> .workspace > .workspace-grid-subdivision:last-child .document)) {
    .ns-dock-toggle {
      display: block;
      flex: none;
      border: 1px solid var(--ec-line);
      border-radius: var(--ec-radius-s);
      color: var(--ec-text);
      background: var(--ec-surface-2);
      padding: 0 7px;
      margin: 2px;
      font: inherit;
      cursor: pointer;
    }
    .ns-dock-toggle[aria-expanded=true] { background: var(--ec-accent); color: var(--ec-on-accent); }
    .title-bar .menu-bar { min-width: 0; flex: 1 1 auto; overflow-x: auto; scrollbar-width: none; }
    > .workspace { position: relative; }
    > .workspace > .workspace-grid-subdivision:has(.document) + [data-gutter-horizontal] { display: none; }
    > .workspace > .workspace-grid-subdivision:has(.document) + [data-gutter-horizontal] +
      .workspace-grid-subdivision:has(.inspector, .layers):not(:has(.document)) {
      position: absolute;
      inset: 0 0 0 auto;
      width: min(320px, calc(100% - 12px));
      z-index: 3;
      background: var(--ec-surface);
      box-shadow: var(--ec-shadow-3);
      visibility: hidden;
    }
    &:has(.ns-dock-toggle[aria-expanded=true]) > .workspace > .workspace-grid-subdivision:has(.document) +
      [data-gutter-horizontal] + .workspace-grid-subdivision:has(.inspector, .layers):not(:has(.document)) {
      visibility: visible;
    }
  }
  .main-window .dialog :is(.header-area, .content, .footer-area) { padding: 12px; }
  .main-window .dialog :is(.content, .footer-area, .details.row) {
    flex-wrap: wrap;
    row-gap: 6px;
    overflow: visible;
  }
  .main-window .dialog .content .column-1 + .column-2 { margin-left: 0; }
  .main-window .dialog .content :is(.column-1, .column-2, .details.row) {
    min-width: 0;
    max-width: 100%;
    height: auto;
  }
  .main-window .dialog .content .details.row:has(.field-input) > .text-label:first-child {
    flex: 0 0 100%;
    text-align: left;
  }
  .main-window .dialog .content .details.row:has(.field-input) > .separator.unrelated { display: none; }
  .main-window .menu-list .floating-menu-content .row .entry-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
`
