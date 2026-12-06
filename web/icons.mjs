const shapes = {
  workspace:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  flask: '<path d="M9 3h6m-5 0v6L4.7 18.3A1.8 1.8 0 0 0 6.3 21h11.4a1.8 1.8 0 0 0 1.6-2.7L14 9V3M7 15h10"/>',
  book: '<path d="M12 6v15M3 4c3.1-.9 6.3-.2 9 2 2.7-2.2 5.9-2.9 9-2v14c-3.1-.9-6.3-.2-9 2-2.7-2.2-5.9-2.9-9-2z"/>',
  github:
    '<path d="M9 21c-1.6.2-2.6-.4-3.3-1.8-.6-1.2-1.4-1.3-1.7-1.5m11 4v-3.4c0-1-.4-1.6-.8-2 3.1-.3 6.3-1.5 6.3-6.9a5.6 5.6 0 0 0-1.5-3.8c.1-.4.6-1.9-.1-3.6 0 0-1.2-.4-4 1.5a13.5 13.5 0 0 0-7.1 0C5 1.6 3.9 2 3.9 2c-.7 1.7-.2 3.2-.1 3.6a5.6 5.6 0 0 0-1.5 3.8c0 5.4 3.2 6.6 6.4 6.9-.4.4-.7 1-.7 1.8v3.6" transform="translate(1 0)"/>',
  external: '<path d="M7 17 18 6M7 6h11v11"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  download: '<path d="M12 3v11m-4-4 4 4 4-4M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4"/>',
  nodes:
    '<circle cx="12" cy="5" r="2.4"/><circle cx="5" cy="18" r="2.4"/><circle cx="19" cy="18" r="2.4"/><path d="m11 7-5 9m7-9 5 9M7.5 18h9"/>',
  links:
    '<path d="m10 13 4-4m-6.1 1.8-3.1 3.1a3.9 3.9 0 0 0 5.5 5.5l3.1-3.1m-3-9.1 3-3a3.9 3.9 0 0 1 5.6 5.5l-3 3"/>',
  activity: '<path d="M2 13h5l3-8 4 14 3-8 2 2h3"/>',
  shield: '<path d="m12 2 8 3v6c0 5-4.2 8.6-8 11-3.8-2.4-8-6-8-11V5z"/><path d="M12 7v5m0 4v.1"/>',
  network:
    '<circle cx="4.5" cy="14.5" r="2"/><circle cx="11" cy="4" r="2"/><circle cx="20" cy="10" r="2"/><circle cx="14" cy="20" r="2"/><path d="m5.5 13 4.5-7m3-.2 5.4 3.4m.6 2.4-4 6.6m-2.8.7-5.8-3.3m5-9.5 2.3 11.6"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 9v11"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  collapse: '<path d="M3 8h5V3m8 0v5h5M8 21v-5H3m18 0h-5v5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4"/><circle cx="12" cy="12" r="3"/>',
  'circle-layout':
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="4" r="1.8" fill="currentColor"/><circle cx="5" cy="16" r="1.8" fill="currentColor"/><circle cx="19" cy="16" r="1.8" fill="currentColor"/>',
  pointer: '<path d="m4 3 5.8 17 2.7-6.5 6.5-2.7z"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  sliders:
    '<path d="M3 6h8m4 0h6M3 12h3m4 0h11M3 18h11m4 0h3"/><circle cx="13" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',
  reset: '<path d="M3 10a8.5 8.5 0 1 1 1 7M3 4v6h6"/>',
  play: '<path d="m8 4 11 8-11 8z" fill="currentColor" stroke-width="1.2"/>',
  bars: '<path d="M3 20h18M6 16v-5m6 5V4m6 12V8"/>'
};

export function icon(name, className = '') {
  return (
    '<svg aria-hidden="true" class="icon ' +
    className +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    shapes[name] +
    '</svg>'
  );
}

export function mountIcons() {
  for (const placeholder of document.querySelectorAll('i[data-icon]')) {
    placeholder.outerHTML = icon(placeholder.dataset.icon, placeholder.className);
  }
}
