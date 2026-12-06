import { renderSweep, sweepValueFormatter } from './charts.mjs';
import { sweepParameters } from './sweep-parameters.mjs';
import { topologyNames } from './topologies.mjs';
const columns = [
  'parameter',
  'value',
  'replicate',
  'topology',
  'size',
  'seed',
  'neighbors',
  'shortcut',
  'bridgeDelivery',
  'hubDelivery',
  'connectionProbability',
  'attachments',
  'groupCount',
  'communityRoles',
  'withinProbability',
  'betweenProbability',
  'firewallTarget',
  'firewallPercentile',
  'delivery',
  'acquisition',
  'divulging',
  'deliveryStd',
  'acquisitionStd',
  'divulgingStd',
  'threshold',
  'maxIterations',
  'agents',
  'edges',
  'meanPossession',
  'leak',
  'iterations',
  'residual',
  'converged'
];

function describeNetwork(settings, sizeRange) {
  const hasHub = settings.topology === 'small-world' && settings.hubDelivery !== undefined;
  const size = settings.topology === 'bottleneck' ? 5 : settings.size + Number(hasHub);
  const count = sizeRange ? sizeRange.map((n) => n + Number(hasHub)).join('–') : size;
  return `${topologyNames[settings.topology]} · ${count} agents`;
}

function signature(settings) {
  return JSON.stringify(settings, Object.keys(settings).sort());
}

function percent(value) {
  return Number((value * 100).toPrecision(5)) + '%';
}

function exportRows({ rows, settings, parameter }) {
  // All columns contain controlled model identifiers, numbers or booleans.
  const content = [columns.join(','), ...rows.map((row) => columns.map((key) => row[key] ?? '').join(','))];
  const blob = new Blob([content.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const seedSuffix = settings.seed === undefined ? '' : '-seed-' + settings.seed;
  a.download = `information-network-${settings.topology}-${parameter}${seedSuffix}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createExperiments({ getSettings }) {
  const byId = (id) => document.getElementById(id);
  const form = byId('sweep-form');
  const field = (name) => form.elements.namedItem(name);
  const chart = byId('sweep-chart');
  const status = byId('sweep-status');
  const runButton = byId('run-sweep');
  const cancelButton = byId('cancel-sweep');
  let activeWorker = null;
  let runningSettings = null;
  let completed = null;
  let fixedExample = false;
  let previousTrials = field('trials').value;
  let available = {};
  let activeDomain = '';

  function setDomain() {
    const key = field('parameter').value;
    const spec = available[key];
    if (!spec) return;
    const domain = [key, spec.min, spec.max].join('/');
    if (domain === activeDomain) return;
    activeDomain = domain;
    for (const [name, label] of [
      ['min', 'From'],
      ['max', 'To']
    ]) {
      const input = field(name);
      input.min = spec.min;
      input.max = spec.max;
      input.step = spec.integer ? '1' : 'any';
      input.parentElement.firstChild.textContent = spec.unit === 'probability' ? label + ' (0–1)' : label;
      input.value = name === 'min' ? spec.min : spec.defaultMax;
    }
    field('steps').value = spec.integer ? Math.min(11, spec.defaultMax - spec.min + 1) : 11;
    validateInterval();
  }

  function updateParameters(settings) {
    available = sweepParameters(settings);
    const keys = Object.keys(available);
    const select = field('parameter');
    if (!keys.length) return;
    if (keys.join('/') !== Array.from(select.options, (o) => o.value).join('/')) {
      const previous = select.value;
      select.replaceChildren(...keys.map((key) => new Option(available[key].label, key)));
      select.value = keys.includes(previous) ? previous : keys[0];
    } else {
      for (const option of select.options) option.text = available[option.value].label;
    }
    setDomain();
  }
  field('parameter').addEventListener('change', setDomain);

  function updateBasis() {
    const workspace = getSettings();
    const settings = runningSettings ?? workspace;
    if (!settings) {
      byId('sweep-basis').textContent = 'Run a workspace simulation to set the network for this sweep.';
      runButton.disabled = true;
      return;
    }
    const fixed = settings.topology === 'bottleneck';
    if (fixed !== fixedExample) {
      if (fixed) previousTrials = field('trials').value;
      field('trials').value = fixed ? '1' : previousTrials;
      fixedExample = fixed;
    }
    const custom = settings.topology === 'custom';
    updateParameters(settings);
    runButton.disabled = Boolean(activeWorker) || custom;
    for (const control of form.querySelectorAll('input, select')) {
      control.disabled = runButton.disabled || (control === field('trials') && fixed);
    }
    byId('sweep-basis').textContent = custom
      ? 'An imported network is open. Choose a generated topology in the workspace and run it to enable sweeps.'
      : describeNetwork(settings) +
        (fixed
          ? '. The fixed bottleneck uses one deterministic run per value.'
          : ` · seeds starting at ${settings.seed}.`);
    if (completed) {
      const first = completed.points[0];
      const sample =
        completed.settings.topology === 'bottleneck'
          ? 'fixed example'
          : `${first.count} ${first.count === 1 ? 'seed' : 'seeds'} from ${completed.settings.seed}`;
      const previous = workspace && signature(workspace) !== signature(completed.settings);
      const sizeRange = completed.parameter === 'size' ? [first.value, completed.points.at(-1).value] : null;
      byId('sweep-meta').textContent =
        describeNetwork(completed.settings, sizeRange) +
        ' · ' +
        sample +
        (previous ? ' · earlier workspace settings' : '');
    }
  }

  function finishJob() {
    const focusedCancel = document.activeElement === cancelButton;
    activeWorker?.terminate();
    activeWorker = null;
    runningSettings = null;
    cancelButton.hidden = true;
    updateBasis();
    if (focusedCancel) runButton.focus();
  }

  function resize() {
    if (completed) renderSweep(chart, completed.points, completed.spec.label, completed.spec.unit);
  }

  function showResults(result) {
    completed = result;
    const body = byId('sweep-table');
    const fragment = document.createDocumentFragment();
    const formatValue = sweepValueFormatter(result.points, result.spec.unit);
    for (const point of result.points) {
      const tr = document.createElement('tr');
      const data = [
        formatValue(point.value),
        percent(point.mean),
        percent(point.min),
        percent(point.max),
        `${point.converged} / ${point.count}`
      ];
      for (const value of data) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      fragment.append(tr);
    }
    body.replaceChildren(fragment);
    byId('sweep-column').textContent = result.spec.label;
    byId('sweep-results').hidden = false;
    resize();
    const limited = result.rows.filter((row) => !row.converged).length;
    status.textContent =
      `${result.rows.length} runs complete.` +
      (limited ? ` ${limited} reached the iteration limit and are included in the summaries.` : '');
  }

  function validateInterval() {
    const min = field('min').valueAsNumber;
    const max = field('max').valueAsNumber;
    field('max').setCustomValidity(max <= min ? 'The upper bound must exceed the lower bound.' : '');
    const integer = available[field('parameter').value]?.integer;
    field('steps').max =
      integer && Number.isInteger(min) && Number.isInteger(max) && max > min
        ? Math.min(31, max - min + 1)
        : 31;
  }
  field('min').addEventListener('input', validateInterval);
  field('max').addEventListener('input', validateInterval);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (activeWorker) return;
    validateInterval();
    if (!form.reportValidity()) return;
    const workspace = getSettings();
    if (!workspace || workspace.topology === 'custom') return;
    const settings = { ...workspace };
    const parameter = field('parameter').value;
    const parameterSpec = available[parameter];
    const spec = {
      settings,
      parameter,
      min: field('min').valueAsNumber,
      max: field('max').valueAsNumber,
      steps: field('steps').valueAsNumber,
      trials: field('trials').valueAsNumber
    };
    const total = spec.steps * spec.trials;
    function fail(message) {
      finishJob();
      status.textContent = 'Sweep failed. ' + message;
    }
    try {
      const worker = new Worker(new URL('./sweep-worker.mjs', import.meta.url), { type: 'module' });
      activeWorker = worker;
      runningSettings = settings;
      cancelButton.hidden = false;
      updateBasis();
      status.textContent = `Computing 0 of ${total} runs…`;
      worker.onmessage = ({ data }) => {
        if (worker !== activeWorker) return;
        if (data.type === 'progress') {
          status.textContent = `Computing ${data.done} of ${data.total} runs…`;
        } else if (data.type === 'complete') {
          showResults({ settings, parameter, spec: parameterSpec, rows: data.rows, points: data.points });
          finishJob();
        } else if (data.type === 'error') {
          fail(data.message);
        }
      };
      worker.onerror = (event) => {
        if (worker === activeWorker) fail(event.message || 'The calculation could not complete.');
      };
      worker.onmessageerror = () => {
        if (worker === activeWorker) fail('The calculation result could not be read.');
      };
      worker.postMessage(spec);
    } catch (error) {
      fail(error.message);
    }
  });
  cancelButton.addEventListener('click', () => {
    if (!activeWorker) return;
    finishJob();
    status.textContent = 'Sweep canceled.' + (completed ? ' The last completed results are displayed.' : '');
  });
  byId('export-sweep').addEventListener('click', () => {
    if (completed) exportRows(completed);
  });
  updateBasis();
  function prepareCommunityStudy() {
    field('parameter').value = 'betweenProbability';
    setDomain();
    field('min').value = 0;
    field('max').value = 0.12;
    field('steps').value = 7;
    field('trials').value = 5;
    validateInterval();
  }
  return { updateBasis, resize, prepareCommunityStudy };
}
