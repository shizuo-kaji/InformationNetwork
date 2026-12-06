import { buildNetwork, solveNetwork } from './model.mjs';
import { sweepParameters, sweepValues } from './sweep-parameters.mjs';

export function runSweep({ settings, parameter, min, max, steps, trials }, onProgress = () => {}) {
  const parameters = sweepParameters(settings);
  const spec = Object.hasOwn(parameters, parameter) ? parameters[parameter] : null;
  const values = sweepValues(spec, min, max, steps);
  if (!Number.isInteger(trials) || trials < 1 || trials > 30) {
    throw new RangeError('Use 1–30 seeds per value.');
  }
  const firstSeed = settings.seed ?? 42;
  if (!Number.isInteger(firstSeed) || firstSeed < 0 || firstSeed > 0xffffffff) {
    throw new RangeError('The initial seed must be an unsigned 32-bit integer.');
  }
  // The fixed five-agent example does not sample any quantities.
  const count = settings.topology === 'bottleneck' ? 1 : trials;
  const solver = { maxIterations: settings.maxIterations ?? 100, threshold: settings.threshold ?? 1e-5 };
  const rows = [];
  const points = [];
  const total = steps * count;
  let lastProgress = -Infinity;
  for (const value of values) {
    let sum = 0;
    let minimum = Infinity;
    let maximum = -Infinity;
    let converged = 0;
    for (let trial = 0; trial < count; trial++) {
      const seed = (firstSeed + trial) >>> 0;
      const config = { ...settings, [parameter]: value, seed };
      const graph = buildNetwork(config);
      const result = solveNetwork(graph, solver);
      rows.push({
        ...config,
        ...solver,
        agents: graph.nodes.length,
        edges: graph.edges.length,
        parameter,
        value,
        replicate: trial + 1,
        leak: result.leak,
        meanPossession: result.meanPossession,
        converged: result.converged,
        iterations: result.iterations,
        residual: result.residual
      });
      sum += result.leak;
      minimum = Math.min(minimum, result.leak);
      maximum = Math.max(maximum, result.leak);
      if (result.converged) converged++;
      const now = performance.now();
      if (now - lastProgress >= 100 || rows.length === total) {
        onProgress(rows.length, total);
        lastProgress = now;
      }
    }
    points.push({ value, mean: sum / count, min: minimum, max: maximum, converged, count });
  }
  return { rows, points };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    try {
      const result = runSweep(data, (done, total) => self.postMessage({ type: 'progress', done, total }));
      self.postMessage({ type: 'complete', ...result });
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message });
    }
  };
}
