const SVG_NS = 'http://www.w3.org/2000/svg';
const gridColor = '#29354a';
const tickColor = '#a8b5ca';
const leakColor = '#50d7c2';
const possessionColor = '#9d93ff';
const height = 190;
const chartStates = new WeakMap();
const resizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const state = chartStates.get(entry.target);
    const width = Math.floor(entry.contentRect.width);
    if (state && width > 0 && width !== state.width) state.draw(width);
  }
});

function svg(parent, tag, attributes, content) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (content !== undefined) node.textContent = content;
  parent.append(node);
  return node;
}

function percent(value, digits = 3) {
  const n = Number((value * 100).toPrecision(digits));
  return (n > 0 && n < 0.001 ? n.toExponential() : n) + '%';
}

// Resolve adjacent labels in narrow ranges even when their leading digits agree.
function percentFormatter(low, high, divisions) {
  if (low === high) return (value) => percent(value, 8);
  const step = Math.max(Number.MIN_VALUE, (high - low) / divisions);
  const places = Math.ceil(Math.log10(Math.max(high, step)) - Math.log10(step)) + 3;
  const digits = Math.max(3, Math.min(17, places));
  return (value) => percent(value, digits);
}

function probabilityLimit(maximum) {
  if (maximum <= 0) return 1;
  const scale = 10 ** Math.floor(Math.log10(maximum));
  if (scale === 0) return maximum;
  const unit = [1, 2, 4, 5, 8, 10].find((n) => n * scale >= maximum);
  return Math.min(1, (unit ?? 10) * scale);
}

function quarters(high, low = 0) {
  return [...new Set([low, ...[0.25, 0.5, 0.75].map((f) => low + f * (high - low)), high])];
}

function pathFor(points, x, y, field) {
  return points.map((point, i) => (i ? 'L' : 'M') + x(point.value) + ',' + y(point[field])).join(' ');
}

function chart(container, spec) {
  if (!spec.points.length) {
    resizeObserver.unobserve(container);
    chartStates.delete(container);
    container.replaceChildren(document.createTextNode('No observations.'));
    return;
  }
  const wrapper = document.createElement('div');
  wrapper.style.cssText = 'position:relative;width:100%;min-width:0;';
  const root = svg(wrapper, 'svg', {
    width: '100%',
    height,
    tabindex: '0',
    role: 'group',
    'aria-roledescription': 'interactive chart',
    'aria-label': spec.summary + ' Use the left and right arrow keys to inspect observations.',
    'font-family': 'Inter, system-ui, sans-serif',
    'font-size': 11,
    style: 'display:block;overflow:visible;outline-offset:2px;font-variant-numeric:tabular-nums'
  });
  const tooltip = document.createElement('div');
  tooltip.setAttribute('role', 'status');
  tooltip.style.cssText =
    'position:absolute;z-index:1;top:24px;max-width:calc(100% - 16px);padding:6px 9px;border:1px solid #435067;border-radius:5px;background:#131d2c;color:#e6edf9;font:11px/1.5 Inter,system-ui,sans-serif;white-space:pre-line;pointer-events:none;box-shadow:0 3px 10px #0005;';
  tooltip.hidden = true;
  wrapper.append(tooltip);
  container.replaceChildren(wrapper);
  let selected = spec.startIndex ?? 0;
  let geometry;
  let guide;

  function inspect(index) {
    selected = Math.max(0, Math.min(index, spec.points.length - 1));
    const point = spec.points[selected];
    const px = geometry.x(point.value);
    guide.replaceChildren();
    svg(guide, 'line', {
      x1: px,
      x2: px,
      y1: geometry.top,
      y2: geometry.bottom,
      stroke: '#dbe8ff',
      'stroke-opacity': 0.7,
      'stroke-dasharray': '3 3'
    });
    for (const [field, color] of spec.markers) {
      svg(guide, 'circle', {
        cx: px,
        cy: geometry.y(point[field]),
        r: 3.6,
        fill: color,
        stroke: '#0f1828',
        'stroke-width': 1.4
      });
    }
    tooltip.textContent = spec.describe(point);
    tooltip.hidden = false;
    const w = tooltip.offsetWidth;
    tooltip.style.left =
      Math.max(4, Math.min(px + w + 10 < geometry.width ? px + 8 : px - w - 8, geometry.width - w - 4)) +
      'px';
  }

  function hide() {
    guide.replaceChildren();
    tooltip.hidden = true;
  }

  function draw(width) {
    state.width = width;
    root.replaceChildren();
    root.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    const formatY = spec.formatY ?? percentFormatter(0, spec.yMax, 4);
    const yTicks = spec.yTicks ?? quarters(spec.yMax);
    const left = Math.max(36, ...yTicks.map((n) => formatY(n).length * 6.7 + 9));
    const right = width - 12;
    const top = 27;
    const bottom = 146;
    const xMin = spec.xMin ?? 0;
    const span = spec.xMax - xMin;
    const x = (value) => left + (right - left) * (span ? (value - xMin) / span : 0.5);
    const y = (value) => bottom - (bottom - top) * (value / spec.yMax);
    geometry = { left, right, top, bottom, x, y, width, xMin, span };
    const axes = svg(root, 'g', { fill: tickColor, 'aria-hidden': 'true' });
    svg(axes, 'text', { x: left, y: 13 }, spec.yLabel);
    svg(axes, 'text', { x: right, y: height - 4, 'text-anchor': 'end' }, spec.xLabel);
    for (const tick of yTicks) {
      const py = y(tick);
      svg(axes, 'line', { x1: left, x2: right, y1: py, y2: py, stroke: gridColor });
      svg(axes, 'text', { x: left - 7, y: py + 3, 'text-anchor': 'end' }, formatY(tick));
    }
    // Reserve space for both endpoints, then add intermediate ticks that fit.
    const ticks = spec.xTicks.map((value) => {
      const label = spec.formatX(value);
      const halfWidth = label.length * 3.6;
      const px = x(value);
      const center = Math.max(halfWidth + 2, Math.min(width - halfWidth - 2, px));
      return { px, label, center, left: center - halfWidth, right: center + halfWidth };
    });
    const last = ticks.at(-1);
    const visible = [ticks[0]];
    for (const tick of ticks.slice(1, -1)) {
      if (tick.left >= visible.at(-1).right + 7 && tick.right <= last.left - 7) visible.push(tick);
    }
    if (last !== visible[0]) visible.push(last);
    for (const tick of visible) {
      const { px, center, label } = tick;
      const stagger = tick === last && tick !== visible[0] && tick.left < visible[0].right + 5;
      svg(axes, 'line', { x1: px, x2: px, y1: bottom, y2: bottom + 4, stroke: gridColor });
      svg(axes, 'text', { x: center, y: bottom + (stagger ? 30 : 16), 'text-anchor': 'middle' }, label);
    }
    const plot = svg(root, 'g', { 'aria-hidden': 'true' });
    spec.plot(plot, geometry);
    guide = svg(root, 'g', { 'aria-hidden': 'true', 'pointer-events': 'none' });
    if (!tooltip.hidden) inspect(selected);
  }

  function inspectAtPointer(event) {
    const box = root.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * geometry.width;
    const value = geometry.xMin + ((px - geometry.left) / (geometry.right - geometry.left)) * geometry.span;
    // Select the closest observation in data coordinates, including irregular sweep grids.
    let lo = 0;
    let hi = spec.points.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (value < (spec.points[mid].value + spec.points[mid + 1].value) / 2) hi = mid;
      else lo = mid + 1;
    }
    inspect(lo);
  }
  root.addEventListener('pointermove', inspectAtPointer);
  root.addEventListener('pointerdown', inspectAtPointer);
  root.addEventListener('pointerleave', hide);
  root.addEventListener('focus', () => inspect(selected));
  root.addEventListener('blur', hide);
  root.addEventListener('keydown', (event) => {
    const targets = {
      ArrowLeft: selected - 1,
      ArrowRight: selected + 1,
      Home: 0,
      End: spec.points.length - 1
    };
    if (event.key === 'Escape') hide();
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    inspect(targets[event.key]);
  });
  const state = { draw, width: 0 };
  chartStates.set(container, state);
  draw(Math.floor(wrapper.getBoundingClientRect().width) || 360);
  resizeObserver.observe(container);
}

function histogramBins(values) {
  let low = 1;
  let high = 0;
  for (const p of values) {
    low = Math.min(low, p);
    high = Math.max(high, p);
  }
  // Give a constant sample a visible band; keep bin boundaries representably distinct.
  const precisionFloor = Math.max(high * Number.EPSILON, Number.MIN_VALUE) * 128;
  const spread = low === high ? Math.min(0.01, (high || 1) * 0.1) : high - low;
  const padding = (Math.max(spread, precisionFloor) - (high - low)) / 2;
  low = Math.max(0, low - padding);
  high = Math.min(1, high + padding);
  const ideal = (high - low) / 10;
  const magnitude = 10 ** Math.floor(Math.log10(ideal)) || Number.MIN_VALUE;
  const steps = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((n) => n * magnitude);
  const step = steps.reduce((best, s) => (Math.abs(s - ideal) < Math.abs(best - ideal) ? s : best));
  const xMin = Math.max(0, Math.min(low, Math.floor(low / step) * step));
  const xMax = Math.min(1, Math.max(high, Math.ceil(high / step) * step));
  const count = Math.max(8, Math.min(12, Math.round((xMax - xMin) / step)));
  const edges = Array.from({ length: count }, (_, i) => xMin + (i / count) * (xMax - xMin));
  edges.push(xMax);
  const bins = edges.slice(0, -1).map((from, i) => ({
    from,
    to: edges[i + 1],
    value: from + (edges[i + 1] - from) / 2,
    count: 0
  }));
  for (const p of values) {
    const index = bins.findIndex((bin) => p < bin.to);
    bins[index < 0 ? bins.length - 1 : index].count++;
  }
  return bins;
}

export function renderDistribution(el, possession) {
  if (!possession.length) return chart(el, { points: [] });
  const bins = histogramBins(possession);
  const xMin = bins[0].from;
  const xMax = bins.at(-1).to;
  const formatX = percentFormatter(xMin, xMax, bins.length);
  const peak = bins.reduce((best, bin) => (bin.count > best.count ? bin : best));
  const stepScale = 10 ** Math.floor(Math.log10(Math.max(1, peak.count / 4)));
  const step = [1, 2, 5, 10].find((n) => n * stepScale >= peak.count / 4) * stepScale;
  const yMax = Math.max(1, Math.ceil(peak.count / step) * step);
  const yTicks = Array.from({ length: Math.floor(yMax / step) + 1 }, (_, i) => i * step);
  const colors = [
    '#49d9df',
    '#50cddd',
    '#61bded',
    '#70b0f7',
    '#8199ff',
    '#9096ff',
    '#9c92ff',
    '#aa8ffa',
    '#b38efa',
    '#c48bfa'
  ];
  function describe(bin) {
    const end = bin === bins.at(-1) ? '≤' : '<';
    return (
      formatX(bin.from) +
      ' ≤ possession ' +
      end +
      ' ' +
      formatX(bin.to) +
      '\n' +
      bin.count +
      ' of ' +
      possession.length +
      ' agents (' +
      percent(bin.count / possession.length) +
      ')'
    );
  }
  chart(el, {
    points: bins,
    startIndex: bins.indexOf(peak),
    xMin,
    xMax,
    xTicks: quarters(xMax, xMin),
    formatX,
    yMax,
    yTicks,
    formatY: String,
    xLabel: 'Possession probability',
    yLabel: 'Agent count',
    summary: 'Possession probability distribution. Peak bin: ' + describe(peak),
    describe,
    markers: [],
    plot(group, { x, y, bottom }) {
      bins.forEach((bin, i) => {
        const width = x(bin.to) - x(bin.from);
        svg(group, 'rect', {
          x: x(bin.from) + width * 0.08,
          y: y(bin.count),
          width: width * 0.84,
          height: bottom - y(bin.count),
          rx: 2,
          fill: colors[Math.round((i / (bins.length - 1)) * (colors.length - 1))]
        });
      });
    }
  });
}

function drawLine(group, geometry, points, field, color) {
  const { x, y } = geometry;
  svg(group, 'path', {
    d: pathFor(points, x, y, field),
    fill: 'none',
    stroke: color,
    'stroke-width': 2.1,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round'
  });
  if (points.length <= 16) {
    for (const p of points) svg(group, 'circle', { cx: x(p.value), cy: y(p[field]), r: 2.2, fill: color });
  }
}

export function renderHistory(el, history) {
  const points = history.map((p) => ({ ...p, value: p.iteration }));
  const last = points.at(-1);
  const xMax = Math.max(1, last?.value ?? 0);
  const maximum = points.reduce((acc, p) => Math.max(acc, p.leak, p.meanPossession), 0);
  function describe(p) {
    return (
      'Iteration ' +
      p.value +
      '\nExternal leak ' +
      percent(p.leak, 4) +
      '\nMean possession ' +
      percent(p.meanPossession, 4)
    );
  }
  chart(el, {
    points,
    startIndex: points.length - 1,
    xMax,
    xTicks: [...new Set(quarters(xMax).map(Math.round))],
    formatX: String,
    yMax: probabilityLimit(maximum),
    xLabel: 'BP iteration',
    yLabel: 'Probability',
    summary: 'Belief propagation history. ' + (last ? describe(last) : ''),
    describe,
    markers: [
      ['meanPossession', possessionColor],
      ['leak', leakColor]
    ],
    plot(group, geometry) {
      drawLine(group, geometry, points, 'meanPossession', possessionColor);
      drawLine(group, geometry, points, 'leak', leakColor);
    }
  });
}

export function sweepValueFormatter(points, unit = 'probability') {
  if (unit === 'count') return String;
  const low = points[0]?.value ?? 0,
    high = points.at(-1)?.value ?? 1;
  const divisions = Math.max(4, points.length - 1);
  if (unit === 'percentile') {
    const step = Math.max(Number.MIN_VALUE, (high - low) / divisions);
    const digits = Math.max(
      4,
      Math.min(17, 3 + Math.ceil(Math.log10(Math.max(high, step)) - Math.log10(step)))
    );
    return (value) => String(Number(value.toPrecision(digits)));
  }
  return percentFormatter(low, high, divisions);
}

export function renderSweep(el, points, parameterLabel, unit = 'probability') {
  points = [...points].sort((a, b) => a.value - b.value);
  const xMin = points[0]?.value ?? 0;
  const xMax = points.at(-1)?.value ?? 1;
  const formatX = sweepValueFormatter(points, unit);
  const maximum = points.reduce((acc, p) => Math.max(acc, p.max ?? p.mean), 0);
  const showRange =
    points.length > 1 && points.every((p) => Number.isFinite(p.min) && Number.isFinite(p.max));
  function describe(p) {
    const range =
      Number.isFinite(p.min) && Number.isFinite(p.max)
        ? '\nRange ' + percent(p.min, 4) + ' – ' + percent(p.max, 4)
        : '';
    return parameterLabel + ' ' + formatX(p.value) + '\nMean leak ' + percent(p.mean, 4) + range;
  }
  chart(el, {
    points,
    xMin,
    xMax,
    xTicks: unit === 'count' ? [...new Set(quarters(xMax, xMin).map(Math.round))] : quarters(xMax, xMin),
    formatX,
    yMax: probabilityLimit(maximum),
    xLabel: parameterLabel,
    yLabel: 'External leak probability',
    summary:
      'Parameter sweep. ' + points.length + ' settings. ' + (points.length ? describe(points.at(-1)) : ''),
    describe,
    markers: [['mean', leakColor]],
    plot(group, geometry) {
      const { x, y } = geometry;
      if (showRange) {
        const band = points
          .map((p) => x(p.value) + ',' + y(p.max))
          .concat([...points].reverse().map((p) => x(p.value) + ',' + y(p.min)))
          .join(' ');
        svg(group, 'polygon', { points: band, fill: leakColor, 'fill-opacity': 0.18 });
      }
      drawLine(group, geometry, points, 'mean', leakColor);
    }
  });
}
