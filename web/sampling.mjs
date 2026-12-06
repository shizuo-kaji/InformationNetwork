import { randomStream } from './model.mjs';

// Two-sided 95% Wilson score interval for the binomial leak event.
function wilsonInterval(leaks, trials) {
  const z = 1.959963984540054;
  const z2 = z * z;
  const fraction = leaks / trials;
  const center = leaks + z2 / 2;
  const radius = z * Math.sqrt(leaks * (1 - fraction) + z2 / 4);
  return [
    leaks === 0 ? 0 : (center - radius) / (trials + z2),
    leaks === trials ? 1 : (center + radius) / (trials + z2)
  ];
}

/**
 * Sample independent cascades on the fixed, validated model graph.
 * Each trial uses fresh acquisition, transmission and disclosure draws.
 */
export function sampleCascades(graph, { trials = 2000, seed = 31415 } = {}, onProgress = () => {}) {
  if (!Number.isInteger(trials) || trials < 1 || trials > 100000) {
    throw new RangeError('Use 1 to 100,000 cascade trials.');
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('The sampling seed must be an unsigned 32-bit integer.');
  }
  const { nodes, edges } = graph;
  const size = nodes.length;
  if (!size) throw new RangeError('A network must contain at least one agent.');
  const outgoing = Array.from({ length: size }, () => []);
  for (const edge of edges) {
    if (edge.p > 0) outgoing[edge.source].push(edge);
  }
  // Equivalent edge lists give identical samples regardless of their file order.
  for (const channels of outgoing) channels.sort((a, b) => a.target - b.target);

  const acquisition = nodes.map((node) => node.acquisition);
  const divulging = nodes.map((node) => node.divulging);
  const acquireDraw = randomStream(seed ^ 0x7f4a7c15);
  const deliveryDraw = randomStream(seed ^ 0x6a09e667);
  const divulgeDraw = randomStream(seed ^ 0xbb67ae85);
  const reachedInTrial = new Uint32Array(size);
  const queue = new Uint32Array(size);
  let informedTotal = 0;
  let leaks = 0;
  let lastProgress = performance.now();

  for (let trial = 1; trial <= trials; trial++) {
    let count = 0;
    for (let id = 0; id < size; id++) {
      const p = acquisition[id];
      if (p === 1 || (p > 0 && acquireDraw() < p)) {
        reachedInTrial[id] = trial;
        queue[count++] = id;
      }
    }
    // Informed agents enter the queue once. A failed channel is never retried.
    for (let head = 0; head < count && count < size; head++) {
      for (const { target, p } of outgoing[queue[head]]) {
        if (reachedInTrial[target] !== trial && (p === 1 || deliveryDraw() < p)) {
          reachedInTrial[target] = trial;
          queue[count++] = target;
        }
      }
    }
    informedTotal += count;
    // The leak event is the union over the *realized* set of informed agents.
    for (let i = 0; i < count; i++) {
      const d = divulging[queue[i]];
      if (d === 1 || (d > 0 && divulgeDraw() < d)) {
        leaks++;
        break;
      }
    }
    if (trial % 16 === 0 || trial === trials) {
      const now = performance.now();
      if (now - lastProgress >= 120 || trial === trials) {
        onProgress(trial, trials);
        lastProgress = now;
      }
    }
  }

  return {
    method: 'independent-cascade',
    seed,
    trials,
    leaks,
    leak: leaks / trials,
    meanPossession: informedTotal / (trials * size),
    leakInterval: wilsonInterval(leaks, trials),
    intervalMethod: 'Wilson',
    confidence: 0.95
  };
}
