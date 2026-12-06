// Node IDs are zero-based indices. Each edge represents one directed delivery channel.
function probability(value, name) {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be a probability between 0 and 1.`);
  }
  return value;
}

function integer(value, minimum, maximum, name) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return value;
}

// Mulberry32 provides deterministic draws for the browser's synthetic networks.
export function randomStream(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleProbability(mean, standardDeviation, random) {
  if (!standardDeviation) return mean;
  const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  return Math.min(1, Math.max(0, mean + standardDeviation * normal));
}

// Notebook examples with distinct probabilities assigned to individual channels and agents.
const examples = {
  single: { acquisition: [0.6], divulging: [0.4], edges: [] },
  dyad: {
    acquisition: [0.3, 0.4],
    divulging: [0.8, 0.1],
    edges: [
      [0, 1, 0.5],
      [1, 0, 0]
    ]
  },
  reciprocal: {
    acquisition: [0.3, 0.4],
    divulging: [0.8, 0.1],
    edges: [
      [0, 1, 0.5],
      [1, 0, 0.5]
    ]
  },
  triangle: {
    acquisition: [0.1, 0, 0],
    divulging: [0.1, 0.1, 0.1],
    edges: [
      [0, 1, 0.9],
      [0, 2, 0.9],
      [1, 2, 0.9],
      [1, 0, 0.9],
      [2, 0, 0.9],
      [2, 1, 0.9]
    ]
  },
  bottleneck: {
    acquisition: [0, 0.4, 0.3, 0, 0],
    divulging: [0, 0, 0, 0.3, 0.7],
    edges: [
      [1, 0, 0.6],
      [2, 0, 0.5],
      [0, 3, 0.4],
      [0, 4, 0.3]
    ]
  }
};

function exampleNetwork(topology, options) {
  const example = examples[topology];
  const nodes = example.acquisition.map((acquisition, id) => ({
    id,
    acquisition: acquisition > 0 ? (options.acquisition ?? acquisition) : 0,
    divulging: example.divulging[id] > 0 ? (options.divulging ?? example.divulging[id]) : 0
  }));
  const edges = example.edges.map(([source, target, p]) => ({
    source,
    target,
    p: p > 0 ? (options.delivery ?? p) : 0
  }));
  return { nodes, edges };
}

function addClique(start, end, addPair) {
  for (let i = start; i < end; i++) {
    for (let j = i + 1; j < end; j++) addPair(i, j);
  }
}

// Balanced contiguous blocks, with group IDs starting at zero.
export function communityIndex(id, size, groupCount) {
  return Math.floor((id * groupCount) / size);
}

// With one group this is G(n,p); multiple groups give an undirected stochastic block model.
function independentPairs(size, groupCount, within, between, random, drawDelivery, addEdge) {
  const groups = Array.from({ length: size }, (_, id) => communityIndex(id, size, groupCount));
  for (let v = 1; v < size; v++) {
    for (let u = 0; u < v; u++) {
      // Draw both directed channel weights for every candidate pair, including absent links.
      // Thus a threshold change preserves the weights of all links shared between runs.
      const forward = drawDelivery();
      const reverse = drawDelivery();
      if (random() < (groups[u] === groups[v] ? within : between)) {
        addEdge(u, v, forward);
        addEdge(v, u, reverse);
      }
    }
  }
}

function preferentialAttachment(size, attachments, random, addPair) {
  // Sampling an edge endpoint picks each existing agent in proportion to its undirected degree.
  const endpoints = [];
  function connect(u, v) {
    addPair(u, v);
    endpoints.push(u, v);
  }
  addClique(0, attachments + 1, connect);
  for (let v = attachments + 1; v < size; v++) {
    const targets = new Set();
    while (targets.size < attachments) {
      targets.add(endpoints[Math.floor(random() * endpoints.length)]);
    }
    // Finish choosing distinct targets before changing the degree weights.
    for (const u of targets) connect(u, v);
  }
}

// A ring lattice with Newman–Watts shortcuts. Every undirected link becomes two arcs.
function smallWorld(size, neighbors, shortcut, random, addPair) {
  const links = Array.from({ length: size }, () => new Set());
  function connect(u, v) {
    links[u].add(v);
    links[v].add(u);
    addPair(u, v);
  }
  const origins = [];
  for (let offset = 1; offset <= Math.floor(neighbors / 2); offset++) {
    for (let u = 0; u < size; u++) {
      const v = (u + offset) % size;
      if (!links[u].has(v)) {
        connect(u, v);
        origins.push(u);
      }
    }
  }
  for (const u of origins) {
    if (random() >= shortcut || links[u].size === size - 1) continue;
    let v;
    do v = Math.floor(random() * size);
    while (v === u || links[u].has(v));
    connect(u, v);
  }
}

function applyDegreeFirewall(nodes, edges, target, percentile) {
  if (!['none', 'acquisition', 'divulging'].includes(target)) {
    throw new RangeError('Unknown degree-based firewall target.');
  }
  if (!Number.isFinite(percentile) || percentile < 0 || percentile > 100) {
    throw new RangeError('Degree percentile must be between 0 and 100.');
  }
  if (target === 'none') return;
  const degrees = new Array(nodes.length).fill(0);
  for (const { source, target: destination } of edges) {
    degrees[source]++;
    degrees[destination]++;
  }
  const sorted = [...degrees].sort((a, b) => a - b);
  const rank = ((nodes.length - 1) * percentile) / 100;
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  const threshold = sorted[low] + (sorted[high] - sorted[low]) * (rank - low);
  for (const node of nodes) {
    if (degrees[node.id] > threshold) node[target] = 0;
  }
}

/** Build a reproducible synthetic network. Specified probabilities are means before clipping. */
export function buildNetwork(options = {}) {
  const topology = options.topology ?? 'small-world';
  for (const key of [
    'acquisition',
    'divulging',
    'delivery',
    'shortcut',
    'bridgeDelivery',
    'deliveryStd',
    'acquisitionStd',
    'divulgingStd'
  ]) {
    if (options[key] !== undefined) probability(options[key], key);
  }
  if (Object.hasOwn(examples, topology)) return exampleNetwork(topology, options);
  const randomTopology = ['small-world', 'erdos-renyi', 'preferential', 'community'].includes(topology);
  if (!randomTopology && !['complete', 'barbell', 'serial'].includes(topology)) {
    throw new RangeError(`Unknown topology: ${topology}`);
  }
  const serial = topology === 'serial';
  const barbell = topology === 'barbell';
  const smallWorldPreset = topology === 'small-world';
  const hasHub = smallWorldPreset && options.hubDelivery !== undefined;
  if (hasHub) probability(options.hubDelivery, 'hubDelivery');
  const defaultSize = randomTopology ? 48 : { complete: 30, barbell: 10, serial: 7 }[topology];
  const minimumSize = { barbell: 4, preferential: 2, community: 2 }[topology] ?? 1;
  const size = integer(options.size ?? defaultSize, minimumSize, 500, 'size');
  const seed = integer(options.seed ?? 42, 0, 0xffffffff, 'seed');
  const structureRandom = randomStream(seed);
  // Independent streams preserve paired comparisons when changing a single parameter.
  const deliveryRandom = randomStream(seed ^ 0x9e3779b9);
  const acquisitionRandom = randomStream(seed ^ 0x243f6a88);
  const divulgingRandom = randomStream(seed ^ 0xb7e15162);
  const defaultMeans = randomTopology
    ? [0.16, 0.05, 0.012]
    : {
        complete: [0.1, 0.1, 0.01],
        barbell: [0.1, 0.2, 0.1],
        serial: [0.5, 1, 0.5]
      }[topology];
  const delivery = options.delivery ?? defaultMeans[0];
  const acquisition = options.acquisition ?? defaultMeans[1];
  const divulging = options.divulging ?? defaultMeans[2];
  const deliveryStd = options.deliveryStd ?? (randomTopology ? 0.03 : 0);
  const acquisitionStd = options.acquisitionStd ?? (randomTopology ? 0.025 : 0);
  const divulgingStd = options.divulgingStd ?? (randomTopology ? 0.003 : 0);
  const split = Math.floor(size / 2);
  const nodes = Array.from({ length: size + Number(hasHub) }, (_, id) => ({
    id,
    acquisition:
      (serial && id !== 0) || (barbell && id >= split)
        ? 0
        : sampleProbability(acquisition, acquisitionStd, acquisitionRandom),
    divulging: serial && id !== size - 1 ? 0 : sampleProbability(divulging, divulgingStd, divulgingRandom)
  }));
  const edges = [];
  const drawDelivery = () => sampleProbability(delivery, deliveryStd, deliveryRandom);
  function addEdge(source, target, fixedDelivery) {
    const p = fixedDelivery ?? drawDelivery();
    edges.push({ source, target, p });
  }
  function addPair(u, v, fixedDelivery) {
    addEdge(u, v, fixedDelivery);
    addEdge(v, u, fixedDelivery);
  }
  if (serial) {
    for (let u = 0; u + 1 < size; u++) addEdge(u, u + 1);
  } else if (barbell) {
    addClique(0, split, addPair);
    addClique(split, size, addPair);
    addPair(split - 1, split, options.bridgeDelivery);
  } else if (topology === 'erdos-renyi') {
    const connection = probability(options.connectionProbability ?? 0.12, 'connectionProbability');
    independentPairs(size, 1, connection, connection, structureRandom, drawDelivery, addEdge);
  } else if (topology === 'community') {
    const groupCount = integer(options.groupCount ?? Math.min(3, size), 2, size, 'groupCount');
    const within = probability(options.withinProbability ?? 0.28, 'withinProbability');
    const between = probability(options.betweenProbability ?? 0.035, 'betweenProbability');
    const roles = options.communityRoles ?? 'all';
    if (!['all', 'separated'].includes(roles)) throw new RangeError('Unknown communityRoles assignment.');
    if (roles === 'separated') {
      for (const node of nodes) {
        if (communityIndex(node.id, size, groupCount) === 0) node.divulging = 0;
        else node.acquisition = 0;
      }
    }
    independentPairs(size, groupCount, within, between, structureRandom, drawDelivery, addEdge);
  } else if (topology === 'preferential') {
    const attachments = integer(options.attachments ?? Math.min(2, size - 1), 1, size - 1, 'attachments');
    preferentialAttachment(size, attachments, structureRandom, addPair);
  } else if (topology === 'complete' || size <= 2) {
    addClique(0, size, addPair);
  } else {
    const neighbors = integer(options.neighbors ?? Math.min(4, size), 2, size, 'neighbors');
    smallWorld(size, neighbors, options.shortcut ?? 0.24, structureRandom, addPair);
  }
  if (hasHub) {
    for (let id = 0; id < size; id++) addPair(id, size, options.hubDelivery);
  }
  if (randomTopology) {
    applyDegreeFirewall(nodes, edges, options.firewallTarget ?? 'none', options.firewallPercentile ?? 70);
  }
  return { nodes, edges };
}

function indexGraph({ nodes, edges }) {
  if (!Array.isArray(nodes) || !nodes.length || !Array.isArray(edges)) {
    throw new TypeError('A network requires at least one node and an array of edges.');
  }
  const incoming = Array.from({ length: nodes.length }, () => []);
  const directions = new Map();
  nodes.forEach(({ id, acquisition, divulging }, i) => {
    if (id !== i) throw new RangeError('Node IDs must match their zero-based indices.');
    probability(acquisition, 'acquisition');
    probability(divulging, 'divulging');
  });
  const edgeKey = (source, target) => source * nodes.length + target;
  edges.forEach(({ source, target, p }, i) => {
    integer(source, 0, nodes.length - 1, 'source');
    integer(target, 0, nodes.length - 1, 'target');
    probability(p, 'delivery');
    const key = edgeKey(source, target);
    if (source === target || directions.has(key)) {
      throw new RangeError('Each edge must be unique and connect distinct nodes.');
    }
    directions.set(key, i);
    incoming[target].push(i);
  });
  const reverse = edges.map(({ source, target }) => directions.get(edgeKey(target, source)));
  return { incoming, reverse };
}

/**
 * Synchronous loopy belief propagation as in InformationNet.compute(inplace=False).
 * Iteration zero uses the notebook's initial messages a[source] * edge.p.
 * Convergence compares the sum of absolute changes over all directed messages to threshold.
 */
export function solveNetwork(graph, { maxIterations = 100, threshold = 1e-5 } = {}) {
  integer(maxIterations, 1, 10000, 'maxIterations');
  if (!Number.isFinite(threshold) || threshold <= 0) throw new RangeError('threshold must be positive.');
  const { incoming, reverse } = indexGraph(graph);
  const { nodes, edges } = graph;
  let messages = Float64Array.from(edges, ({ source, p }) => nodes[source].acquisition * p);
  let next = new Float64Array(edges.length);
  const possession = new Float64Array(nodes.length);
  const cavity = new Float64Array(edges.length);
  const history = [];

  function record(iteration, residual) {
    let totalPossession = 0;
    let logNoLeak = 0;
    for (let u = 0; u < nodes.length; u++) {
      const incident = incoming[u];
      let left = Math.log1p(-nodes[u].acquisition);
      for (const edge of incident) {
        cavity[edge] = left;
        left += Math.log1p(-messages[edge]);
      }
      possession[u] = -Math.expm1(left);
      totalPossession += possession[u];
      logNoLeak += Math.log1p(-possession[u] * nodes[u].divulging);
      // Prefix/suffix products exclude each neighbor without division by a zero complement.
      let right = 0;
      for (let j = incident.length - 1; j >= 0; j--) {
        const edge = incident[j];
        cavity[edge] = -Math.expm1(cavity[edge] + right);
        right += Math.log1p(-messages[edge]);
      }
    }
    history.push({
      iteration,
      residual,
      leak: Math.abs(Math.expm1(logNoLeak)),
      meanPossession: totalPossession / nodes.length
    });
  }

  record(0, null);
  let converged = false;
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    let residual = 0;
    for (let i = 0; i < edges.length; i++) {
      const back = reverse[i];
      const available = back === undefined ? possession[edges[i].source] : cavity[back];
      next[i] = available * edges[i].p;
      residual += Math.abs(next[i] - messages[i]);
    }
    [messages, next] = [next, messages];
    record(iteration, residual);
    if (residual < threshold) {
      converged = true;
      break;
    }
  }
  const { iteration: iterations, leak, meanPossession, residual } = history.at(-1);
  return {
    possession: Array.from(possession, (value) => Math.abs(value)),
    leak,
    meanPossession,
    residual,
    iterations,
    converged,
    history
  };
}
