import { buildNetwork, solveNetwork, communityIndex } from './model.mjs';
import { createGraph } from './graph.mjs';
import { renderDistribution, renderHistory } from './charts.mjs';
import { createExperiments } from './experiments.mjs';
import { createSamplingPanel } from './sampling-panel.mjs';
import { topologyNames } from './topologies.mjs';
import { describeStructure } from './structure.mjs';
import { icon, mountIcons } from './icons.mjs';

mountIcons();
const byId = (id) => document.getElementById(id);
const form = byId('parameters');
const field = (name) => form.elements.namedItem(name);
const solver = { threshold: 1e-5, maxIterations: 100 };
for (const [id, name] of Object.entries(topologyNames)) {
  if (id !== 'small-world' && id !== 'custom') field('topology').add(new Option(name, id));
}
const ranges = ['size', 'delivery', 'acquisition', 'divulging'];
const agentName = (id) => 'A' + String(id + 1).padStart(2, '0');
let current;
let imported;
let selected = null;
let layout = 'spatial';
let tableView = false;
let savedSize = field('size').value;
let expanded = false;
const sort = { key: 'agent', ascending: true };

const graphView = createGraph(byId('network'), { onSelect: showAgent });
const experiments = createExperiments({ getSettings: () => current?.settings });
const sampling = createSamplingPanel();

function percentNumber(value, digits = 2) {
  const percent = value * 100;
  if (percent > 0 && percent < 10 ** -digits) return percent.toExponential(1);
  return percent.toFixed(digits);
}
const percent = (value) => percentNumber(value) + '%';

function updateFields() {
  const topology = field('topology').value;
  const custom = topology === 'custom';
  const fixed = topology === 'bottleneck';
  const smallWorld = topology === 'small-world';
  const size = field('size');
  if (fixed || custom) {
    if (!size.disabled) savedSize = size.value;
    const fixedSize = fixed ? 5 : imported.graph.nodes.length;
    size.min = Math.min(6, fixedSize);
    size.max = Math.max(120, fixedSize);
    size.value = fixedSize;
    size.disabled = true;
  } else if (size.disabled) {
    size.min = 6;
    size.max = 120;
    size.disabled = false;
    size.value = savedSize;
  }
  for (const name of ranges) {
    const input = field(name);
    if (name !== 'size') {
      input.closest('.slider-field').hidden = custom;
      input.disabled = custom;
    }
    const value = Number(input.value);
    byId(name + '-value').value = name === 'size' ? value : value.toFixed(name === 'divulging' ? 3 : 2);
    input.style.setProperty(
      '--fill',
      (100 * (value - Number(input.min))) / (Number(input.max) - Number(input.min)) + '%'
    );
  }
  const note = byId('custom-note');
  note.hidden = !custom;
  note.textContent = custom ? 'Using the individual probabilities from ' + imported.name + '.' : '';
  form.querySelector('label[for="size"]').textContent =
    smallWorld && field('hub').checked ? 'Agents before adding hub' : 'Number of agents';
  function toggleField(label, visible) {
    label.hidden = !visible;
    label.querySelector('input,select').disabled = !visible;
  }
  for (const label of form.querySelectorAll('[data-for]'))
    toggleField(label, label.dataset.for.split(' ').includes(topology));
  for (const label of form.querySelectorAll('[data-spread]')) toggleField(label, !fixed && !custom);
  toggleField(field('seed').parentElement, !fixed && !custom);
  toggleField(byId('hub-field'), smallWorld && field('hub').checked);
  toggleField(
    byId('cutoff-field'),
    !field('firewallTarget').disabled && field('firewallTarget').value !== 'none'
  );
  const hints = {
    'erdos-renyi': 'Each pair independently forms a two-way connection with this probability.',
    preferential: 'New agents are more likely to connect to agents that already have many neighbors.',
    community:
      field('communityRoles').value === 'separated'
        ? 'Only group 1 can acquire directly. Only agents in the other groups can divulge.'
        : 'Set separate connection probabilities for pairs in the same group and pairs in different groups.'
  };
  byId('structure-fields').hidden = !Object.hasOwn(hints, topology);
  byId('structure-help').textContent = hints[topology] ?? '';
  field('attachments').max = Math.min(8, Number(size.value) - 1);
  field('groupCount').max = Math.min(8, Number(size.value));
}

function readSettings() {
  const topology = field('topology').value;
  if (topology === 'custom') return { topology, size: imported.graph.nodes.length, filename: imported.name };
  const settings = { topology, size: Number(field('size').value), ...solver };
  for (const name of [
    'delivery',
    'acquisition',
    'divulging',
    'seed',
    'shortcut',
    'bridgeDelivery',
    'deliveryStd',
    'acquisitionStd',
    'divulgingStd',
    'hubDelivery',
    'firewallPercentile',
    'connectionProbability',
    'attachments',
    'groupCount',
    'withinProbability',
    'betweenProbability'
  ]) {
    if (!field(name).disabled) settings[name] = field(name).valueAsNumber;
  }
  if (topology === 'small-world') settings.neighbors = 4;
  if (!field('firewallTarget').disabled) settings.firewallTarget = field('firewallTarget').value;
  if (topology === 'community') settings.communityRoles = field('communityRoles').value;
  return settings;
}

function sparkline(values, name) {
  const low = Math.min(...values),
    high = Math.max(...values);
  const points = values
    .map((value, index) => {
      const x = 2 + (60 * index) / Math.max(1, values.length - 1);
      const y = high === low ? 15 : 25 - ((value - low) * 21) / (high - low);
      return x.toFixed(2) + ',' + y.toFixed(2);
    })
    .join(' ');
  return (
    '<svg viewBox="0 0 64 30"><defs><linearGradient id="' +
    name +
    '" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".19"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><polygon points="2,30 ' +
    points +
    ' 62,30" fill="url(#' +
    name +
    ')"/><polyline points="' +
    points +
    '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>'
  );
}

function miniatures(graph, degrees, history) {
  const maxOut = Math.max(1, ...degrees.map((d) => d.out));
  const bins = Array(12).fill(0);
  for (const d of degrees) bins[Math.round((d.out / maxOut) * (bins.length - 1))]++;
  const peak = Math.max(...bins);
  const bars = bins
    .map((count, i) => {
      const height = count ? 3 + (22 * count) / peak : 1;
      return (
        '<rect x="' +
        i * 5.3 +
        '" y="' +
        (28 - height) +
        '" width="3.1" height="' +
        height +
        '" rx="1" fill="currentColor" opacity="' +
        (count ? '.75' : '.23') +
        '"/>'
      );
    })
    .join('');
  byId('mini-links').innerHTML = '<svg viewBox="0 0 64 30">' + bars + '</svg>';
  // Project the first six agents’ actual connections into a small adjacency sketch.
  const points = [
    [3, 18],
    [16, 5],
    [24, 25],
    [37, 12],
    [47, 24],
    [60, 6]
  ].slice(0, graph.nodes.length);
  const paths = graph.edges
    .filter((e) => points[e.source] && points[e.target])
    .map((e) => 'M' + points[e.source].join(',') + 'L' + points[e.target].join(','))
    .join('');
  byId('mini-nodes').innerHTML =
    '<svg viewBox="0 0 64 30"><path d="' +
    paths +
    '" fill="none" stroke="currentColor" stroke-width="1" opacity=".55"/>' +
    points.map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="2.3" fill="currentColor"/>').join('') +
    '</svg>';
  byId('mini-possession').innerHTML = sparkline(
    history.map((row) => row.meanPossession),
    'possession-fill'
  );
  byId('mini-leak').innerHTML = sparkline(
    history.map((row) => row.leak),
    'leak-fill'
  );
}

function renderTable() {
  const body = byId('agent-table');
  const rows = document.createDocumentFragment();
  const sortValue = (node) => {
    if (sort.key === 'agent') return node.id;
    if (sort.key === 'possession') return current.result.possession[node.id];
    if (sort.key === 'degree') return current.degrees[node.id].in + current.degrees[node.id].out;
    return node[sort.key];
  };
  const sorted = [...current.graph.nodes].sort(
    (a, b) => (sortValue(a) - sortValue(b)) * (sort.ascending ? 1 : -1) || a.id - b.id
  );
  byId('agent-group-heading').hidden = !current.groups;
  for (const node of sorted) {
    const tr = document.createElement('tr');
    tr.dataset.id = node.id;
    tr.classList.toggle('selected', selected === node.id);
    const button = document.createElement('button');
    button.className = 'agent-link';
    button.dataset.id = node.id;
    button.textContent = agentName(node.id);
    tr.insertCell().append(button);
    if (current.groups) tr.insertCell().textContent = current.groups[node.id] + 1;
    const degree = current.degrees[node.id];
    for (const value of [
      degree.in + ' / ' + degree.out,
      percent(node.acquisition),
      percent(node.divulging),
      percent(current.result.possession[node.id])
    ])
      tr.insertCell().textContent = value;
    rows.append(tr);
  }
  body.replaceChildren(rows);
}

for (const button of document.querySelectorAll('[data-sort]')) {
  button.addEventListener('click', () => {
    sort.ascending = sort.key === button.dataset.sort ? !sort.ascending : button.dataset.sort === 'agent';
    sort.key = button.dataset.sort;
    for (const th of byId('agent-table-shell').querySelectorAll('th')) th.removeAttribute('aria-sort');
    button.closest('th').setAttribute('aria-sort', sort.ascending ? 'ascending' : 'descending');
    renderTable();
  });
}

function renderStructure(summary) {
  byId('link-density').textContent = percentNumber(summary.directedDensity, 1) + '%';
  byId('mean-neighbors').textContent = summary.meanNeighbors.toFixed(1);
  byId('component-count').textContent = String(summary.weakComponents);
  byId('group-outcomes').hidden = !summary.communities;
  const body = byId('group-table');
  body.replaceChildren();
  for (const g of summary.communities ?? []) {
    const row = body.insertRow();
    for (const value of [g.group, g.agents, g.incomingFromOtherGroups, percent(g.meanAcquisition)])
      row.insertCell().textContent = value;
    const cell = row.insertCell();
    const bar = document.createElement('span');
    bar.className = 'possession-bar';
    bar.style.setProperty('--amount', g.meanPossession * 100 + '%');
    cell.append(bar, percent(g.meanPossession));
  }
}

function showAgent(id) {
  selected = id;
  byId('inspector').hidden = id === null;
  for (const tr of byId('agent-table').rows)
    tr.classList.toggle('selected', id !== null && Number(tr.dataset.id) === id);
  if (id === null) return;
  const node = current.graph.nodes[id];
  byId('selected-name').textContent =
    'Agent ' + agentName(id) + (current.groups ? ' · Group ' + (current.groups[id] + 1) : '');
  byId('selected-info').textContent =
    'Possession ' +
    percent(current.result.possession[id]) +
    '   ·   Acquisition ' +
    percent(node.acquisition) +
    '   ·   Divulging ' +
    percent(node.divulging);
  const neighbors = new Map();
  for (const { source, target, p } of current.graph.edges) {
    if (source !== id && target !== id) continue;
    const other = source === id ? target : source;
    if (!neighbors.has(other)) neighbors.set(other, { incoming: '—', outgoing: '—' });
    neighbors.get(other)[source === id ? 'outgoing' : 'incoming'] = percent(p);
  }
  const body = byId('agent-edges');
  body.replaceChildren();
  for (const [neighbor, probabilities] of [...neighbors].sort((a, b) => a[0] - b[0])) {
    const tr = body.insertRow();
    for (const value of [agentName(neighbor), probabilities.incoming, probabilities.outgoing])
      tr.insertCell().textContent = value;
  }
  byId('agent-links-count').textContent =
    neighbors.size + (neighbors.size === 1 ? ' neighbor' : ' neighbors') + ' · Delivery probabilities';
  byId('agent-links').open = false;
}

function selectAgent(id) {
  graphView.select(id);
  showAgent(id);
}

function displayRun(settings, graph, result) {
  const groups =
    settings.topology === 'community'
      ? graph.nodes.map((n) => communityIndex(n.id, settings.size, settings.groupCount))
      : null;
  const { degrees, summary } = describeStructure(graph, result.possession, groups);
  const groupLayout = byId('layout').querySelector('[value="grouped"]');
  groupLayout.hidden = groupLayout.disabled = !groups;
  if (groups && !current?.groups) layout = 'grouped';
  if (!groups && layout === 'grouped') layout = 'spatial';
  byId('layout').value = layout;
  current = { settings, graph, result, degrees, groups, summary };
  graphView.update(graph, result, { layout, groups });
  renderStructure(summary);
  sampling.setRun(graph, result);
  renderTable();
  selectAgent(null);
  byId('topology-badge').textContent =
    settings.topology === 'custom' && imported.example
      ? 'Notebook bottleneck'
      : topologyNames[settings.topology];
  const low = Math.min(...result.possession),
    high = Math.max(...result.possession);
  const uniform = high - low < 1e-12;
  let digits = 1;
  while (!uniform && digits < 13 && percentNumber(low, digits) === percentNumber(high, digits)) digits++;
  byId('legend-low').textContent = percentNumber(low, digits) + '%';
  byId('legend-high').textContent = percentNumber(high, digits) + '%';
  document.querySelector('.color-ramp').classList.toggle('uniform', uniform);
  byId('m-agents').textContent = graph.nodes.length;
  byId('m-links').textContent = graph.edges.length.toLocaleString('en-US');
  byId('m-possession').textContent = percentNumber(result.meanPossession);
  byId('m-leak').textContent = percentNumber(result.leak);
  miniatures(graph, degrees, result.history);
  const status = byId('solver-status');
  status.textContent = result.converged ? 'Converged' : 'Iteration limit';
  status.classList.toggle('warning', !result.converged);
  status.title =
    result.iterations + ' updates. Final message residual ' + result.residual.toExponential(3) + '.';
  byId('dist-meta').textContent = graph.nodes.length + ' agents';
  byId('hist-meta').textContent = result.iterations + ' iterations';
  renderDistribution(byId('distribution'), result.possession);
  renderHistory(byId('history'), result.history);
  byId('form-status').textContent = '';
  experiments.updateBasis();
}

function runModel() {
  const settings = readSettings();
  const graph = settings.topology === 'custom' ? imported.graph : buildNetwork(settings);
  displayRun(settings, graph, solveNetwork(graph, solver));
}

function markDraft() {
  updateFields();
  const changed = JSON.stringify(readSettings()) !== JSON.stringify(current?.settings);
  byId('form-status').textContent = changed ? 'Run to apply these settings.' : '';
}
form.addEventListener('input', markDraft);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    runModel();
  } catch (error) {
    byId('form-status').textContent = error.message;
  }
});
byId('reset').addEventListener('click', () => {
  form.reset();
  savedSize = '48';
  updateFields();
  runModel();
});

const filePicker = byId('network-file');
byId('import').addEventListener('click', () => filePicker.click());

function openCustom(graph, result, name, example = false) {
  imported = { graph, name, example };
  let option = field('topology').querySelector('[value="custom"]');
  if (!option) {
    option = new Option('Imported network', 'custom');
    field('topology').add(option);
  }
  option.text = example ? 'Notebook bottleneck' : 'Imported network';
  field('topology').value = 'custom';
  updateFields();
  displayRun(readSettings(), graph, result);
}

// A full export carries both the generated graph and its design. Restore the
// controls only when those settings reproduce the actual supplied network.
function restoreDesign(data, graph, result) {
  const settings = data.settings;
  if (
    data.model !== 'InformationNetwork' ||
    data.version !== 1 ||
    !settings ||
    !Object.hasOwn(topologyNames, settings.topology) ||
    settings.topology === 'custom'
  )
    return false;
  let regenerated;
  try {
    regenerated = buildNetwork(settings);
  } catch {
    return false;
  }
  if (JSON.stringify(regenerated) !== JSON.stringify(graph)) return false;
  form.reset();
  savedSize = '48';
  field('topology').value = settings.topology;
  updateFields();
  for (const control of form.querySelectorAll('input[name], select[name]')) {
    const name = control.name;
    if (name !== 'topology' && Object.hasOwn(settings, name)) control.value = settings[name];
  }
  field('hub').checked = settings.hubDelivery !== undefined;
  updateFields();
  // Imported settings outside the UI's slider bounds can still be inspected.
  const restored = readSettings();
  if (!form.checkValidity() || JSON.stringify(buildNetwork(restored)) !== JSON.stringify(graph)) return false;
  displayRun(restored, graph, result);
  return true;
}

filePicker.addEventListener('change', async () => {
  const file = filePicker.files[0];
  if (!file) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('Choose a JSON file smaller than 8 MB.');
    const data = JSON.parse(await file.text());
    const input = data?.network ?? data;
    if (!Array.isArray(input?.nodes) || !Array.isArray(input?.edges) || input.nodes.length > 121) {
      throw new Error('Supply nodes and edges arrays with at most 121 agents. See Methods for the format.');
    }
    const graph = {
      nodes: input.nodes
        .map(({ id, acquisition, divulging }) => ({ id, acquisition, divulging }))
        .sort((a, b) => a.id - b.id),
      edges: input.edges.map(({ source, target, p }) => ({ source, target, p }))
    };
    const result = solveNetwork(graph, solver);
    if (!restoreDesign(data, graph, result)) openCustom(graph, result, file.name);
    sampling.restoreSettings(data?.sampling);
  } catch (error) {
    byId('form-status').textContent = 'Import failed. ' + error.message;
  }
  filePicker.value = '';
});
byId('open-example').addEventListener('click', () => {
  const graph = buildNetwork({ topology: 'bottleneck' });
  openCustom(graph, solveNetwork(graph, solver), 'the notebook’s five-agent bottleneck example', true);
  location.hash = 'workspace';
});

function setView(table) {
  tableView = table;
  byId('plot-shell').hidden = table;
  byId('agent-table-shell').hidden = !table;
  for (const [id, active] of [
    ['table-view', table],
    ['graph-view', !table]
  ]) {
    byId(id).classList.toggle('active', active);
    byId(id).setAttribute('aria-pressed', active);
  }
  byId('graph-hint').innerHTML = table
    ? icon('table') + 'Select an agent for details'
    : icon('pointer') + 'Drag to pan <b>·</b> Scroll to zoom <b>·</b> Select an agent';
  if (!table && current) graphView.update(current.graph, current.result, { layout, groups: current.groups });
}
byId('graph-view').addEventListener('click', () => setView(false));
byId('table-view').addEventListener('click', () => setView(true));
byId('agent-table').addEventListener('click', (event) => {
  const button = event.target.closest('.agent-link');
  if (button) selectAgent(Number(button.dataset.id));
});
byId('close-inspector').addEventListener('click', () => {
  const previous = selected;
  selectAgent(null);
  const selector = tableView ? '.agent-link[data-id="' + previous + '"]' : '[data-agent="' + previous + '"]';
  document.querySelector(selector)?.focus();
});
byId('zoom-in').addEventListener('click', () => graphView.zoom(1.25));
byId('zoom-out').addEventListener('click', () => graphView.zoom(0.8));
byId('fit').addEventListener('click', () => graphView.reset());
byId('layout').addEventListener('change', () => {
  layout = byId('layout').value;
  graphView.update(current.graph, current.result, { layout, groups: current.groups });
});
function expandGraph(value) {
  expanded = value;
  const panel = byId('graph-panel');
  panel.classList.toggle('expanded', value);
  document.body.classList.toggle('expanded-view', value);
  // Keep keyboard and assistive navigation inside the enlarged graph.
  for (const el of document.querySelectorAll(
    '.masthead, .skip-link, #workspace>.page-heading, .metrics, .parameter-panel, .analysis-grid, .research-panel, footer'
  ))
    el.inert = value;
  const button = byId('expand');
  button.setAttribute('aria-pressed', value);
  button.title = value ? 'Restore workspace view' : 'Expand network';
  button.setAttribute('aria-label', button.title);
  button.innerHTML = icon(value ? 'collapse' : 'expand');
}
byId('expand').addEventListener('click', () => expandGraph(!expanded));

const exportMenu = byId('export-menu');
function toggleExport(open) {
  exportMenu.hidden = !open;
  byId('export-toggle').setAttribute('aria-expanded', open);
  if (open) exportMenu.querySelector('button').focus();
}
byId('export-toggle').addEventListener('click', () => toggleExport(exportMenu.hidden));
document.addEventListener('click', (event) => {
  if (!exportMenu.hidden && !event.target.closest('.export-wrap')) toggleExport(false);
});
document.querySelector('.export-wrap').addEventListener('focusout', (event) => {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) toggleExport(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (expanded) {
    expandGraph(false);
    byId('expand').focus();
  }
  if (!exportMenu.hidden) {
    toggleExport(false);
    byId('export-toggle').focus();
  }
});

function exportRun(kind) {
  const { settings, graph, result, degrees } = current;
  let content, extension;
  if (kind === 'json') {
    const sample = sampling.getResult();
    content = JSON.stringify(
      {
        model: 'InformationNetwork',
        version: 1,
        settings,
        solver,
        network: graph,
        result,
        structure: current.summary,
        ...(sample ? { sampling: sample } : {})
      },
      null,
      2
    );
    extension = 'json';
  } else if (kind === 'figure') {
    content = graphView.toFigure({
      title: byId('topology-badge').textContent,
      subtitle:
        'Mean possession ' +
        percent(result.meanPossession) +
        '   ·   Leak probability ' +
        percent(result.leak)
    });
    extension = 'svg';
  } else {
    let rows;
    if (kind === 'agents') {
      rows = [
        [
          'id',
          'agent',
          'in_degree',
          'out_degree',
          'acquisition',
          'divulging',
          'possession',
          ...(current.groups ? ['group'] : [])
        ],
        ...graph.nodes.map((n) => [
          n.id,
          agentName(n.id),
          degrees[n.id].in,
          degrees[n.id].out,
          n.acquisition,
          n.divulging,
          result.possession[n.id],
          ...(current.groups ? [current.groups[n.id] + 1] : [])
        ])
      ];
    } else if (kind === 'edges') {
      rows = [['source', 'target', 'p'], ...graph.edges.map((e) => [e.source, e.target, e.p])];
    } else {
      rows = [
        ['iteration', 'residual', 'mean_possession', 'leak'],
        ...result.history.map((h) => [h.iteration, h.residual ?? '', h.meanPossession, h.leak])
      ];
    }
    content = rows.map((row) => row.join(',')).join('\r\n') + '\r\n';
    extension = 'csv';
  }
  const media = { json: 'application/json', svg: 'image/svg+xml', csv: 'text/csv;charset=utf-8' };
  const url = URL.createObjectURL(new Blob([content], { type: media[extension] }));
  const a = document.createElement('a');
  a.href = url;
  a.download =
    ['information-network', settings.topology, settings.seed, kind]
      .filter((value) => value !== undefined)
      .join('-') +
    '.' +
    extension;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
exportMenu.addEventListener('click', (event) => {
  const button = event.target.closest('[data-export]');
  if (!button) return;
  exportRun(button.dataset.export);
  toggleExport(false);
  byId('export-toggle').focus();
});

function route() {
  const requested = location.hash.slice(1);
  const page = ['experiments', 'methods'].includes(requested) ? requested : 'workspace';
  expandGraph(false);
  toggleExport(false);
  document.querySelectorAll('.page').forEach((el) => {
    el.hidden = el.id !== page;
  });
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = byId(page + '-title').textContent + ' · Information Network';
  if (page === 'experiments') experiments.resize();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  byId('main').focus();
});
const communityStudy = new URLSearchParams(location.search).get('study') === 'communities';
if (communityStudy) {
  field('topology').value = 'community';
  field('communityRoles').value = 'separated';
}
updateFields();
runModel();
if (communityStudy) experiments.prepareCommunityStudy();
route();
