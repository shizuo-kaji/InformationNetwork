const NS = 'http://www.w3.org/2000/svg';
const COLORS = [
  [73, 217, 223],
  [129, 153, 255],
  [196, 139, 250]
];
const BINS = 24;
let instanceCount = 0;

function element(tag, attributes = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) e.setAttribute(key, value);
  parent?.append(e);
  return e;
}

function mix(a, b, t) {
  return a.map((channel, i) => Math.round(channel + (b[i] - channel) * t));
}

function color(bin) {
  const t = (bin / BINS) * 2;
  return t < 1 ? mix(COLORS[0], COLORS[1], t) : mix(COLORS[1], COLORS[2], t - 1);
}

const rgb = (channels) => `rgb(${channels.join(',')})`;
const label = (id) => `A${String(id + 1).padStart(2, '0')}`;
const bound = (value, low, high) => Math.max(low, Math.min(value, high));

// Retain both directions for inspection while drawing one line per agent pair.
function indexGraph(graph) {
  const nodes = graph.nodes.map((n) => ({ id: n.id, incoming: 0, outgoing: 0, neighbors: new Set() }));
  const lookup = new Map();
  for (const edge of graph.edges) {
    const i = edge.source,
      j = edge.target;
    const a = Math.min(i, j),
      b = Math.max(i, j);
    const key = a * nodes.length + b;
    if (!lookup.has(key)) lookup.set(key, { a, b, ab: false, ba: false });
    lookup.get(key)[i === a ? 'ab' : 'ba'] = true;
    nodes[i].outgoing++;
    nodes[j].incoming++;
    nodes[i].neighbors.add(j);
    nodes[j].neighbors.add(i);
  }
  return { nodes, pairs: [...lookup.values()] };
}

function normalize(points) {
  const x = points.map((p) => p.x),
    y = points.map((p) => p.y);
  const left = Math.min(...x),
    right = Math.max(...x);
  const top = Math.min(...y),
    bottom = Math.max(...y);
  return points.map((p) => ({
    x: right - left < 1e-8 ? 0.5 : (p.x - left) / (right - left),
    y: bottom - top < 1e-8 ? 0.5 : (p.y - top) / (bottom - top)
  }));
}

function diskPoint(i, count, rotation = 0) {
  const angle = i * Math.PI * (3 - Math.sqrt(5)) + rotation;
  const radius = count === 1 ? 0 : Math.sqrt((i + 0.5) / count);
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

function layeredLayout(nodes, pairs) {
  const out = nodes.map(() => []);
  for (const { a, b, ab, ba } of pairs) {
    if (ab && ba) return null;
    out[ab ? a : b].push(ab ? b : a);
  }
  const pending = nodes.map((n) => n.incoming);
  const queue = nodes.filter((n) => !n.incoming).map((n) => n.id);
  const rank = nodes.map(() => 0);
  for (let i = 0; i < queue.length; i++) {
    for (const target of out[queue[i]]) {
      rank[target] = Math.max(rank[target], rank[queue[i]] + 1);
      if (--pending[target] === 0) queue.push(target);
    }
  }
  if (queue.length !== nodes.length) return null;
  const ranks = [];
  rank.forEach((r, id) => (ranks[r] ??= []).push(id));
  // Fold long serial networks into rows so neighboring agents remain distinct.
  if (ranks.length > 12 && ranks.every((group) => group.length === 1)) {
    const columns = Math.ceil(Math.sqrt(nodes.length * 2));
    return normalize(
      rank.map((r) => {
        const row = Math.floor(r / columns),
          column = r % columns;
        return { x: row % 2 ? columns - column - 1 : column, y: row };
      })
    );
  }
  return nodes.map(({ id }) => {
    const group = ranks[rank[id]];
    return {
      x: ranks.length === 1 ? 0.5 : rank[id] / (ranks.length - 1),
      y: group.length === 1 ? 0.5 : 0.17 + (group.indexOf(id) / (group.length - 1)) * 0.66
    };
  });
}

function layoutGraph(nodes, pairs, mode) {
  const n = nodes.length;
  if (!n) return [];
  if (n === 1) return [{ x: 0.5, y: 0.5 }];
  const tau = 2 * Math.PI;
  if (mode === 'circular') {
    return nodes.map((_, i) => ({
      x: 0.5 + 0.5 * Math.sin((i / n) * tau),
      y: 0.5 - 0.5 * Math.cos((i / n) * tau)
    }));
  }
  const layers = pairs.length ? layeredLayout(nodes, pairs) : null;
  if (layers) return layers;
  if (!pairs.length || pairs.length === (n * (n - 1)) / 2) {
    // With no layers and identical neighborhoods, fill the plane evenly.
    return normalize(nodes.map((_, i) => diskPoint(i, n)));
  }
  const ringRadius = Math.sqrt(n) * 0.53;
  const points = nodes.map((_, i) => {
    const angle = (i / n) * tau - 0.43;
    const r = ringRadius * (1 + 0.13 * Math.sin(i * 11.17));
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, dx: 0, dy: 0 };
  });
  // Deterministic Fruchterman–Reingold relaxation with slow cooling.
  const steps = 190;
  for (let step = 0; step < steps; step++) {
    for (const p of points) {
      p.dx = -p.x * 0.06;
      p.dy = -p.y * 0.06;
    }
    for (let i = 0; i < n; i++) {
      const p = points[i];
      for (let j = i + 1; j < n; j++) {
        const q = points[j],
          x = p.x - q.x,
          y = p.y - q.y;
        const f = 1.35 / (x * x + y * y + 0.0001);
        p.dx += x * f;
        p.dy += y * f;
        q.dx -= x * f;
        q.dy -= y * f;
      }
    }
    for (const { a, b } of pairs) {
      const p = points[a],
        q = points[b],
        x = p.x - q.x,
        y = p.y - q.y;
      const f = Math.hypot(x, y) * 0.45;
      p.dx -= x * f;
      p.dy -= y * f;
      q.dx += x * f;
      q.dy += y * f;
    }
    const temperature = 0.5 * (1 - step / steps) ** 1.45 + 0.001;
    for (const p of points) {
      const scale = Math.min(0.55, temperature / Math.max(0.001, Math.hypot(p.dx, p.dy)));
      p.x += p.dx * scale;
      p.y += p.dy * scale;
    }
  }
  const meanX = points.reduce((sum, p) => sum + p.x, 0) / n;
  const meanY = points.reduce((sum, p) => sum + p.y, 0) / n;
  let xx = 0,
    yy = 0,
    xy = 0;
  for (const p of points) {
    p.x -= meanX;
    p.y -= meanY;
    xx += p.x * p.x;
    yy += p.y * p.y;
    xy += p.x * p.y;
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  return normalize(points.map((p) => ({ x: p.x * cos + p.y * sin, y: -p.x * sin + p.y * cos })));
}

function gradients(defs, uid) {
  for (let b = 0; b <= BINS; b++) {
    const c = color(b);
    const bead = element('radialGradient', { id: uid + 'b' + b, cx: '36%', cy: '26%', r: '85%' }, defs);
    for (const [offset, value] of [
      [0, mix(c, [255, 255, 255], 0.56)],
      [0.48, c],
      [1, mix(c, [29, 41, 95], 0.5)]
    ]) {
      element('stop', { offset, 'stop-color': rgb(value) }, bead);
    }
    const halo = element('radialGradient', { id: uid + 'h' + b }, defs);
    for (const [offset, opacity] of [
      [0.25, 0.24],
      [0.58, 0.1],
      [1, 0]
    ]) {
      element('stop', { offset, 'stop-color': rgb(c), 'stop-opacity': opacity }, halo);
    }
  }
}

function lineGeometry(pair, nodes, active) {
  const a = nodes[pair.a],
    b = nodes[pair.b];
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dist = Math.hypot(dx, dy);
  if (dist <= a.r + b.r + 2) return '';
  const ux = dx / dist,
    uy = dy / dist;
  const ax = a.x + ux * (a.r + 1.3),
    ay = a.y + uy * (a.r + 1.3);
  const bx = b.x - ux * (b.r + 1.3),
    by = b.y - uy * (b.r + 1.3);
  const pt = (x, y) => x.toFixed(1) + ' ' + y.toFixed(1);
  let d = 'M' + pt(ax, ay) + 'L' + pt(bx, by);
  if (active || !pair.ab || !pair.ba) {
    const arrow = (x, y, vx, vy) => {
      const len = Math.min(5, (dist - a.r - b.r) / 4),
        wing = len * 0.49;
      return (
        'M' +
        pt(x - vx * len - vy * wing, y - vy * len + vx * wing) +
        'L' +
        pt(x, y) +
        'L' +
        pt(x - vx * len + vy * wing, y - vy * len - vx * wing)
      );
    };
    if (pair.ab) d += arrow(bx, by, ux, uy);
    if (pair.ba) d += arrow(ax, ay, -ux, -uy);
  }
  return d;
}

// Use group membership and agent ID alone for placement. Threshold and seed changes
// can then be compared at fixed positions in a viewport of the same dimensions.
function positionGroups(nodes, width, height, paper) {
  const groups = new Map();
  for (const node of nodes) {
    if (!groups.has(node.group)) groups.set(node.group, []);
    groups.get(node.group).push(node);
  }
  const entries = [...groups].sort((a, b) => a[0] - b[0]);
  const margin = bound(width * 0.025, 12, 28);
  const gap = bound(width * 0.017, 8, 18);
  const top = paper ? 12 : 46;
  const availableWidth = width - margin * 2;
  const availableHeight = height - top - (paper ? 12 : 59);
  const header = paper ? 24 : 18;
  // Favor cells with enough horizontal and vertical space for their agents.
  let columns = 1,
    best = -Infinity;
  for (let cols = 1; cols <= entries.length; cols++) {
    const rows = Math.ceil(entries.length / cols);
    const w = (availableWidth - (cols - 1) * gap) / cols;
    const h = (availableHeight - (rows - 1) * gap) / rows;
    const score = Math.min(w, h - header);
    if (score > best) {
      columns = cols;
      best = score;
    }
  }
  const rows = Math.ceil(entries.length / columns);
  const cellWidth = (availableWidth - (columns - 1) * gap) / columns;
  const cellHeight = (availableHeight - (rows - 1) * gap) / rows;
  const pad = Math.min(14, cellWidth / 9, cellHeight / 9);
  const rx = Math.max(1, cellWidth / 2 - pad);
  const ry = Math.max(1, (cellHeight - header) / 2 - pad);
  const largest = Math.max(...entries.map(([, members]) => members.length));
  const radiusScale = Math.min(1, (2 * Math.min(rx, ry)) / (Math.sqrt(largest) * 12));
  return entries.map(([group, members], index) => {
    const row = Math.floor(index / columns);
    const rowLength = Math.min(columns, entries.length - row * columns);
    const x = margin + ((index % columns) + (columns - rowLength) / 2) * (cellWidth + gap);
    const y = top + row * (cellHeight + gap);
    for (const [i, node] of members.entries()) {
      const local = diskPoint(i, members.length, (index * Math.PI) / Math.sqrt(2));
      node.x = x + cellWidth / 2 + local.x * rx;
      node.y = y + (cellHeight + header) / 2 + local.y * ry;
      node.r *= radiusScale;
    }
    return { group, x, y, width: cellWidth, height: cellHeight, count: members.length };
  });
}

function drawGroups(background, captions, regions, paper = false) {
  for (const { group, x, y, width, height, count } of regions) {
    element(
      'rect',
      {
        x,
        y,
        width,
        height,
        rx: 8,
        'data-group-region': group,
        fill: paper ? '#f2f5fb' : '#22283e',
        'fill-opacity': paper ? 0.7 : 0.38,
        stroke: paper ? '#96a8bf' : '#505a77',
        'stroke-width': 1,
        'stroke-dasharray': '3 4'
      },
      background
    );
    element(
      'text',
      {
        x: x + 8,
        y: y + (paper ? 18 : 13),
        fill: paper ? '#324860' : '#c7d1e5',
        stroke: paper ? '#f2f5fb' : '#141926',
        'stroke-width': 3,
        'paint-order': 'stroke',
        'stroke-linejoin': 'round',
        'font-family': 'system-ui, sans-serif',
        'font-size': paper ? 13 : 10.5,
        'font-weight': 600
      },
      captions
    ).textContent =
      'Group ' + (group + 1) + (width >= 145 ? ' · ' + count + (count === 1 ? ' agent' : ' agents') : '');
  }
}

function positionNodes(nodes, coords, mode, width, height, paper = false) {
  const px = bound(width * 0.082, 20, 78),
    py = bound(height * 0.14, 32, 55);
  const degree = nodes.map((n) => n.neighbors.size);
  const low = Math.min(...degree),
    high = Math.max(...degree);
  const density = Math.min(1, Math.sqrt((width * height) / (2500 * nodes.length)));
  const smaller = mode === 'circular' ? Math.min(1, ((height - 2 * py) * Math.PI) / (nodes.length * 9)) : 1;
  for (const n of nodes) {
    if (mode !== 'grouped') {
      const p = coords[n.id];
      n.x = px + p.x * (width - 2 * px);
      n.y = py + p.y * (height - 2 * py);
    }
    const normalized = high === low ? 0.48 : (n.neighbors.size - low) / (high - low);
    n.r = Math.max(1.9, (3.75 + normalized * 4.35) * density * smaller);
  }
  const regions = mode === 'grouped' ? positionGroups(nodes, width, height, paper) : [];
  // Give a few well-separated agents persistent labels. All values remain
  // available on pointer or keyboard focus, including at narrow widths.
  const labeled = [];
  const budget = Math.max(2, Math.min(8, Math.round(width / 110)));
  for (const n of [...nodes].sort((a, b) => b.r - a.r || a.id - b.id)) {
    n.labelVisible =
      labeled.length < budget &&
      labeled.every((p) => Math.hypot(n.x - p.x, n.y - p.y) > Math.min(110, width / 4));
    if (n.labelVisible) labeled.push(n);
  }
  return regions;
}

function drawLinks(lines, pairs, nodes, paper = false) {
  const buckets = new Map();
  for (const pair of pairs) {
    const bin = Math.round((nodes[pair.a].bin + nodes[pair.b].bin) / 2);
    if (!buckets.has(bin)) buckets.set(bin, []);
    buckets.get(bin).push(lineGeometry(pair, nodes, false));
  }
  // Batch dense reciprocal links by color to avoid thousands of DOM elements.
  const alpha = bound(0.48 / Math.sqrt(Math.max(1, pairs.length / (nodes.length * 2))), 0.065, 0.48);
  for (const [bin, paths] of buckets) {
    element(
      'path',
      {
        d: paths.join(''),
        stroke: rgb(paper ? mix(color(bin), [40, 58, 85], 0.54) : color(bin)),
        'stroke-width': pairs.length > 800 ? 0.7 : 1.05,
        opacity: alpha
      },
      lines
    );
  }
}

function agentLabel(group, n, width, paper = false) {
  const left = n.x > width * 0.85;
  const text = element(
    'text',
    {
      x: (n.r + 4.5) * (left ? -1 : 1),
      y: -n.r - 1.5,
      fill: paper ? '#21314a' : '#c7d2ea',
      stroke: paper ? '#ffffff' : '#101728',
      'stroke-width': 3,
      'stroke-linejoin': 'round',
      'paint-order': 'stroke',
      'font-family': 'ui-monospace, Consolas, monospace',
      'font-size': paper ? 13 : 10.5,
      'text-anchor': left ? 'end' : 'start',
      'pointer-events': 'none',
      'letter-spacing': '0.4'
    },
    group
  );
  text.textContent = label(n.id);
  return text;
}

export function createGraph(container, { onSelect = () => {} } = {}) {
  const uid = 'research-graph-' + ++instanceCount + '-';
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const svg = element(
    'svg',
    {
      width: '100%',
      height: '100%',
      role: 'group',
      'aria-label': 'Interactive network of agents',
      'aria-describedby': uid + 'help',
      style:
        'display:block;position:absolute;inset:0;overflow:hidden;touch-action:none;user-select:none;cursor:grab'
    },
    container
  );
  element('desc', { id: uid + 'help' }, svg).textContent =
    'Use the arrow keys to move between agents. Press Enter or Space to select an agent, Escape to clear selection, and Home to reset the view.';
  const defs = element('defs', {}, svg);
  gradients(defs, uid);
  const scene = element('g', {}, svg);
  const groupFrames = element('g', { 'pointer-events': 'none' }, scene);
  const lines = element('g', { fill: 'none', 'pointer-events': 'none', 'stroke-linecap': 'round' }, scene);
  const activeLines = element(
    'g',
    { fill: 'none', 'pointer-events': 'none', 'stroke-linecap': 'round' },
    scene
  );
  const groupLabels = element('g', { 'pointer-events': 'none' }, scene);
  const dots = element('g', {}, scene);
  const tooltip = document.createElement('div');
  tooltip.style.cssText =
    'position:absolute;z-index:3;pointer-events:none;color:#e1e9fa;background:#111b2bf5;border:1px solid #435270;border-radius:7px;padding:8px 11px;box-shadow:0 4px 16px #05081166;font:12px/1.5 system-ui,sans-serif;white-space:nowrap;';
  tooltip.setAttribute('aria-hidden', 'true');
  container.append(tooltip);
  tooltip.hidden = true;

  let nodes = [],
    pairs = [],
    coords = [],
    mode,
    graph;
  let width = 0,
    height = 0,
    scale = 1,
    panX = 0,
    panY = 0;
  let selected = null,
    hovered = null,
    focused = null,
    tabId = 0;
  let drag = null;

  function showTooltip(id) {
    if (id == null || !nodes[id]) {
      tooltip.hidden = true;
      return;
    }
    const n = nodes[id];
    const name = document.createElement('strong');
    name.textContent = 'Agent ' + label(id) + (n.group == null ? '' : ' · Group ' + (n.group + 1));
    name.style.color = rgb(color(n.bin));
    const probability = document.createElement('div');
    probability.textContent = 'Possession ' + (100 * n.possession).toFixed(2) + '%';
    const degree = document.createElement('div');
    degree.textContent = n.incoming + ' incoming · ' + n.outgoing + ' outgoing';
    degree.style.color = '#aab8ce';
    tooltip.replaceChildren(name, probability, degree);
    tooltip.hidden = false;
    const x = n.x * scale + panX,
      y = n.y * scale + panY;
    const right = x + 14 + tooltip.offsetWidth < width;
    tooltip.style.left =
      bound(right ? x + 14 : x - 14 - tooltip.offsetWidth, 4, Math.max(4, width - tooltip.offsetWidth - 4)) +
      'px';
    tooltip.style.top =
      bound(y - tooltip.offsetHeight / 2, 4, Math.max(4, height - tooltip.offsetHeight - 4)) + 'px';
  }

  function highlight() {
    if (!nodes.length || !nodes[0].el?.isConnected) {
      tooltip.hidden = true;
      return;
    }
    const id = hovered ?? focused ?? selected;
    activeLines.replaceChildren();
    lines.setAttribute('opacity', id == null ? 1 : 0.24);
    if (id != null) {
      const d = pairs
        .filter((p) => p.a === id || p.b === id)
        .map((p) => lineGeometry(p, nodes, true))
        .join('');
      element(
        'path',
        { d, stroke: rgb(color(nodes[id].bin)), opacity: 0.86, 'stroke-width': 1.35 },
        activeLines
      );
    }
    for (const n of nodes) {
      n.el.setAttribute('opacity', id == null || n.id === id || nodes[id].neighbors.has(n.id) ? 1 : 0.31);
      n.ring.setAttribute('opacity', n.id === id || n.id === selected ? 0.95 : 0);
      n.el.setAttribute('aria-pressed', n.id === selected);
      n.text.setAttribute('visibility', n.id === id || n.labelVisible ? 'visible' : 'hidden');
    }
    showTooltip(hovered ?? focused);
  }

  function transform() {
    scene.setAttribute('transform', `translate(${panX} ${panY}) scale(${scale})`);
    showTooltip(hovered ?? focused);
  }

  function zoomAround(factor, x = width / 2, y = height / 2) {
    if (!(factor > 0 && Number.isFinite(factor))) return;
    const next = bound(scale * factor, 0.45, 5);
    panX = x - (x - panX) * (next / scale);
    panY = y - (y - panY) * (next / scale);
    scale = next;
    transform();
  }

  function reset() {
    scale = 1;
    panX = panY = 0;
    transform();
  }

  function select(id) {
    selected = Number.isInteger(id) && nodes[id] ? id : null;
    if (selected != null) setTabStop(selected);
    highlight();
  }

  function userSelect(id) {
    select(id);
    onSelect(selected);
  }

  function setTabStop(id) {
    nodes[tabId]?.el?.setAttribute('tabindex', -1);
    tabId = id;
    nodes[id]?.el?.setAttribute('tabindex', 0);
  }

  function render() {
    width = container.clientWidth;
    height = container.clientHeight;
    if (!width || !height) return;
    lines.replaceChildren();
    dots.replaceChildren();
    groupFrames.replaceChildren();
    groupLabels.replaceChildren();
    if (!nodes.length) {
      activeLines.replaceChildren();
      tooltip.hidden = true;
      return;
    }
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const regions = positionNodes(nodes, coords, mode, width, height);
    drawGroups(groupFrames, groupLabels, regions);
    drawLinks(lines, pairs, nodes);
    for (const n of nodes) {
      const group = element(
        'g',
        {
          transform: `translate(${n.x} ${n.y})`,
          'data-agent': n.id,
          tabindex: n.id === tabId ? 0 : -1,
          role: 'button',
          'aria-label': `Agent ${label(n.id)}${n.group == null ? '' : ', Group ' + (n.group + 1)}, possession ${(100 * n.possession).toFixed(2)}%, ${n.incoming} incoming and ${n.outgoing} outgoing links`,
          style: 'outline:none;cursor:pointer'
        },
        dots
      );
      n.el = group;
      const hex = rgb(color(n.bin));
      element('circle', { r: Math.max(10, n.r + 4), fill: 'transparent' }, group);
      element('circle', { r: n.r * 3.15, fill: `url(#${uid}h${n.bin})`, 'pointer-events': 'none' }, group);
      n.ring = element(
        'circle',
        {
          r: n.r + 3.6,
          fill: 'none',
          stroke: hex,
          'stroke-width': 1.1,
          opacity: 0,
          'pointer-events': 'none'
        },
        group
      );
      element(
        'circle',
        {
          r: n.r,
          fill: `url(#${uid}b${n.bin})`,
          stroke: rgb(mix(color(n.bin), [238, 248, 255], 0.54)),
          'stroke-width': 0.85,
          'stroke-opacity': 0.94
        },
        group
      );
      n.text = agentLabel(group, n, width);
    }
    highlight();
    transform();
  }

  function update(nextGraph, result, options = {}) {
    const groups = options.groups;
    const hasGroups =
      Array.isArray(groups) &&
      groups.length === nextGraph.nodes.length &&
      groups.every((id) => Number.isInteger(id) && id >= 0);
    const nextMode = options.layout === 'grouped' && !hasGroups ? 'spatial' : (options.layout ?? 'spatial');
    if (nextGraph !== graph || nextMode !== mode) {
      const indexed = indexGraph(nextGraph);
      nodes = indexed.nodes;
      pairs = indexed.pairs;
      coords = nextMode === 'grouped' ? [] : layoutGraph(nodes, pairs, nextMode);
      graph = nextGraph;
      mode = nextMode;
      if (!nodes[selected]) selected = null;
      if (!nodes[tabId]) tabId = 0;
      hovered = focused = null;
      scale = 1;
      panX = panY = 0;
    }
    const probabilities = result.possession;
    const min = Math.min(...probabilities),
      max = Math.max(...probabilities);
    for (const n of nodes) {
      n.group = hasGroups ? groups[n.id] : null;
      n.possession = probabilities[n.id];
      n.bin = max - min < 1e-12 ? BINS / 2 : Math.round(((n.possession - min) / (max - min)) * BINS);
    }
    render();
    // A parent may switch views in this same task, before ResizeObserver has
    // seen the intermediate hidden size. Check once after the layout settles.
    if (!width || !height)
      requestAnimationFrame(() => {
        if ((!width || !height) && container.clientWidth && container.clientHeight) render();
      });
  }

  // Build the figure from model values and normalized layout coordinates. The
  // workspace can be hidden, panned, or focused on a single agent during export.
  function toFigure({ title = 'Information network', subtitle = '' } = {}) {
    if (!graph) throw new Error('Run a simulation before exporting its network figure.');
    const plotWidth = 1008,
      plotHeight = 410;
    const figure = element('svg', {
      width: 1080,
      height: 640,
      viewBox: '0 0 1080 640',
      role: 'img',
      'aria-labelledby': 'network-title network-description',
      'font-family': 'Arial, Helvetica, sans-serif'
    });
    const summary =
      nodes.length +
      (nodes.length === 1 ? ' agent' : ' agents') +
      ' · ' +
      graph.edges.length.toLocaleString('en-US') +
      (graph.edges.length === 1 ? ' directed link' : ' directed links');
    element('title', { id: 'network-title' }, figure).textContent = title;
    element('desc', { id: 'network-description' }, figure).textContent = [
      subtitle,
      summary,
      'Node color represents estimated possession probability. Node size reflects distinct neighbors.',
      mode === 'grouped' ? 'Labeled regions show the assigned communities.' : ''
    ]
      .filter(Boolean)
      .join('. ');
    const defs = element('defs', {}, figure);
    const textAt = (x, y, value, size, attrs = {}) => {
      element('text', { x, y, 'font-size': size, fill: '#26334a', ...attrs }, figure).textContent = value;
    };
    element('rect', { width: 1080, height: 640, fill: '#ffffff' }, figure);
    textAt(36, 49, title, 30, { 'font-weight': 700 });
    if (subtitle) textAt(36, 79, subtitle, 17, { fill: '#43536b' });
    element(
      'rect',
      { x: 36, y: 100, width: plotWidth, height: plotHeight, rx: 4, fill: '#fbfcff', stroke: '#ccd4e0' },
      figure
    );
    const plot = element('g', { transform: 'translate(36 100)' }, figure);
    const points = nodes.map(({ id, neighbors, possession, bin, group }) => ({
      id,
      neighbors,
      possession,
      bin,
      group
    }));
    const regions = positionNodes(points, coords, mode, plotWidth, plotHeight, true);
    const groupFrames = element('g', {}, plot);
    const lines = element('g', { fill: 'none', 'stroke-linecap': 'round' }, plot);
    const groupLabels = element('g', {}, plot);
    drawGroups(groupFrames, groupLabels, regions, true);
    drawLinks(lines, pairs, points, true);
    for (const n of points) {
      const group = element('g', { transform: `translate(${n.x} ${n.y})`, 'data-agent': n.id }, plot);
      element('title', {}, group).textContent =
        `Agent ${label(n.id)}${n.group == null ? '' : ', Group ' + (n.group + 1)}, possession ${100 * n.possession}%`;
      element('circle', { r: n.r, fill: rgb(color(n.bin)), stroke: '#314661', 'stroke-width': 1 }, group);
      if (n.labelVisible) agentLabel(group, n, plotWidth, true);
    }
    const values = points.map((n) => n.possession);
    const min = Math.min(...values),
      max = Math.max(...values);
    const uniform = max - min < 1e-12;
    // Keep visibly distinct extrema when they coincide at the usual precision.
    let digits = 5;
    while (min !== max && (min * 100).toPrecision(digits) === (max * 100).toPrecision(digits) && digits < 16)
      digits++;
    const pct = (v) => Number((v * 100).toPrecision(digits)) + '%';
    const ramp = element('linearGradient', { id: 'possession-scale', x1: 0, x2: 1, y1: 0, y2: 0 }, defs);
    for (const [i, c] of COLORS.entries()) {
      element('stop', { offset: i / 2, 'stop-color': rgb(uniform ? COLORS[1] : c) }, ramp);
    }
    textAt(36, 550, 'Estimated possession probability', 17, { 'font-weight': 700 });
    element('rect', { x: 36, y: 565, width: 322, height: 10, fill: 'url(#possession-scale)', rx: 2 }, figure);
    textAt(36, 601, 'Min  ' + pct(min), 15);
    textAt(358, 601, 'Max  ' + pct(max), 15, { 'text-anchor': 'end' });
    textAt(400, 550, summary, 17, { 'font-weight': 700 });
    textAt(400, 578, 'Node size reflects the number of distinct neighbors.', 16);
    textAt(400, 603, 'Arrows show one-way delivery. Reciprocal links share a line.', 16);
    return new XMLSerializer().serializeToString(figure);
  }

  const getId = (target) => {
    const group = target.closest?.('[data-agent]');
    return group ? Number(group.dataset.agent) : null;
  };
  svg.addEventListener('pointerover', (e) => {
    if (drag || e.pointerType === 'touch') return;
    const id = getId(e.target);
    if (id !== hovered) {
      hovered = id;
      highlight();
    }
  });
  svg.addEventListener('pointerleave', () => {
    if (hovered != null) {
      hovered = null;
      highlight();
    }
  });
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: panX,
      startY: panY,
      moved: false,
      target: getId(e.target)
    };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) {
      hovered = null;
      highlight();
    }
    drag.moved = true;
    svg.style.cursor = 'grabbing';
    panX = drag.startX + dx;
    panY = drag.startY + dy;
    transform();
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const click = !drag.moved && e.type === 'pointerup';
    const target = drag.target;
    drag = null;
    svg.style.cursor = 'grab';
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    if (click) userSelect(target === selected ? null : target);
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    svg.addEventListener(event, endDrag);
  // Screen readers may activate a button by synthesizing a keyboard click.
  svg.addEventListener('click', (e) => {
    if (e.detail === 0) userSelect(getId(e.target));
  });
  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1);
      zoomAround(Math.exp(-bound(delta, -300, 300) * 0.002), e.clientX - rect.left, e.clientY - rect.top);
    },
    { passive: false }
  );
  svg.addEventListener('focusin', (e) => {
    focused = getId(e.target);
    if (focused != null) setTabStop(focused);
    highlight();
  });
  svg.addEventListener('focusout', () => {
    focused = null;
    highlight();
  });
  svg.addEventListener('keydown', (e) => {
    const id = getId(e.target);
    if (id == null) return;
    const directions = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    if (directions[e.key]) {
      e.preventDefault();
      const [vx, vy] = directions[e.key];
      let best = null,
        distance = Infinity;
      for (const p of nodes) {
        const dx = p.x - nodes[id].x,
          dy = p.y - nodes[id].y;
        const forward = dx * vx + dy * vy,
          across = Math.abs(dx * vy - dy * vx);
        const cost = Math.hypot(dx, dy) + across * 2;
        if (forward > 0.1 && cost < distance) {
          best = p;
          distance = cost;
        }
      }
      best?.el.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      userSelect(selected === id ? null : id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      userSelect(null);
    } else if (e.key === 'Home') {
      e.preventDefault();
      reset();
      nodes[0].el.focus();
    }
  });
  const observer = new ResizeObserver(() => {
    if (container.clientWidth === width && container.clientHeight === height) return;
    hovered = focused = null;
    scale = 1;
    panX = panY = 0;
    render();
  });
  observer.observe(container);
  return { update, select, reset, zoom: zoomAround, toFigure };
}
