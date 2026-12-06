const formatCount = new Intl.NumberFormat('en-US');

// Keep rare events distinguishable from the two endpoints, even at the trial cap.
function percent(value) {
  const margin = 100 * Math.min(value, 1 - value);
  const digits = margin > 0 ? Math.min(10, Math.max(2, 1 - Math.floor(Math.log10(margin)))) : 0;
  return (value * 100).toFixed(digits) + '%';
}

function difference(sample, estimate) {
  const points = 100 * (sample - estimate);
  if (points === 0) return '0 pp';
  const magnitude = Math.abs(points);
  return (
    (points < 0 ? '−' : '+') + (magnitude < 0.005 ? magnitude.toExponential(1) : magnitude.toFixed(2)) + ' pp'
  );
}

export function createSamplingPanel() {
  const byId = (id) => document.getElementById(id);
  const form = byId('sampling-form');
  const trials = form.elements.namedItem('trials');
  const seed = form.elements.namedItem('seed');
  const run = byId('sample-run');
  const cancel = byId('sample-cancel');
  const status = byId('sample-status');
  const results = byId('sample-results');
  let graph = null;
  let estimate = null;
  let active = null;
  let completed = null;

  function finish() {
    const returnFocus = document.activeElement === cancel;
    active?.terminate();
    active = null;
    run.disabled = !graph;
    cancel.hidden = true;
    trials.disabled = false;
    seed.disabled = false;
    if (returnFocus) run.focus();
  }
  function clearResult() {
    completed = null;
    results.hidden = true;
  }
  function setRun(nextGraph, nextEstimate) {
    graph = nextGraph;
    estimate = nextEstimate;
    finish();
    clearResult();
    status.textContent = '';
  }
  function showResult(result) {
    completed = {
      ...result,
      bpLeak: estimate.leak,
      bpMeanPossession: estimate.meanPossession,
      bpConverged: estimate.converged,
      leakDifference: result.leak - estimate.leak
    };
    byId('sample-leak').textContent = percent(result.leak);
    byId('sample-possession').textContent = percent(result.meanPossession);
    byId('sample-interval').textContent = result.leakInterval.map(percent).join(' – ');
    byId('sample-difference').textContent = difference(result.leak, estimate.leak);
    results.hidden = false;
    status.textContent =
      formatCount.format(result.leaks) +
      ' leaks in ' +
      formatCount.format(result.trials) +
      ' trials · seed ' +
      result.seed +
      '.' +
      (estimate.converged ? '' : ' The BP estimate reached its iteration limit.');
  }
  function fail(message) {
    finish();
    status.textContent = 'Sampling failed. ' + message;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (active || !graph || !form.reportValidity()) return;
    const settings = { trials: trials.valueAsNumber, seed: seed.valueAsNumber };
    clearResult();
    try {
      const worker = new Worker(new URL('./sampling-worker.mjs', import.meta.url), { type: 'module' });
      active = worker;
      run.disabled = true;
      trials.disabled = true;
      seed.disabled = true;
      cancel.hidden = false;
      status.textContent = 'Sampling ' + formatCount.format(settings.trials) + ' cascades…';
      worker.onmessage = ({ data }) => {
        if (worker !== active) return;
        if (data.type === 'complete') {
          showResult(data.result);
          finish();
        } else if (data.type === 'progress') {
          status.textContent =
            formatCount.format(data.done) + ' of ' + formatCount.format(data.total) + ' trials complete.';
        } else if (data.type === 'error') {
          fail(data.message);
        }
      };
      worker.onerror = (event) => {
        if (worker === active) fail(event.message || 'The worker could not finish.');
      };
      worker.onmessageerror = () => {
        if (worker === active) fail('The worker result could not be read.');
      };
      worker.postMessage({ graph, settings });
    } catch (error) {
      fail(error.message);
    }
  });
  cancel.addEventListener('click', () => {
    if (!active) return;
    finish();
    status.textContent = 'Sampling canceled.';
  });
  function restoreSettings(saved) {
    if (
      !Number.isInteger(saved?.trials) ||
      saved.trials < 1 ||
      saved.trials > 100000 ||
      !Number.isInteger(saved.seed) ||
      saved.seed < 0 ||
      saved.seed > 0xffffffff
    )
      return;
    finish();
    clearResult();
    trials.value = saved.trials;
    seed.value = saved.seed;
    status.textContent = 'Sampling settings restored. Run the check to recompute estimates.';
  }
  run.disabled = true;
  return { setRun, restoreSettings, getResult: () => completed };
}
