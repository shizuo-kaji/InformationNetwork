import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork, communityIndex, solveNetwork } from '../web/model.mjs';

const families = ['erdos-renyi', 'preferential', 'community'];
const key = (u, v) => u + ':' + v;
const weights = (graph) => new Map(graph.edges.map(({ source, target, p }) => [key(source, target), p]));

function assertReciprocal(graph) {
  const channels = weights(graph);
  assert.equal(channels.size, graph.edges.length);
  for (const { source, target, p } of graph.edges) {
    assert.notEqual(source, target);
    assert.ok(channels.has(key(target, source)));
    assert.ok(p >= 0 && p <= 1);
  }
}

test('new topology families replay the same seed and preserve the legacy small-world result', () => {
  for (const topology of families) {
    const graph = buildNetwork({ topology, seed: 42 });
    assert.deepEqual(buildNetwork({ topology }), graph);
    assert.notDeepEqual(buildNetwork({ topology, seed: 43 }).edges, graph.edges);
    assertReciprocal(graph);
    assert.equal(graph.nodes.length, 48);
    assert.deepEqual(graph.nodes, buildNetwork({ seed: 42 }).nodes);
    const result = solveNetwork(graph);
    assert.ok(result.converged && result.leak > 0 && result.leak < 1);
  }
  const legacy = buildNetwork();
  assert.equal(legacy.edges.length, 242);
  assert.ok(Math.abs(solveNetwork(legacy).leak - 0.07916131637285342) < 1e-12);
});

test('Erdős–Rényi includes isolated agents and permits empty and complete graphs down to size one', () => {
  for (const size of [1, 2, 19]) {
    const settings = { topology: 'erdos-renyi', size };
    const empty = buildNetwork({ ...settings, connectionProbability: 0 });
    assert.equal(empty.nodes.length, size);
    assert.equal(empty.edges.length, 0);
    for (const { id, acquisition } of empty.nodes) {
      assert.ok(Math.abs(solveNetwork(empty).possession[id] - acquisition) < 1e-14);
    }
    const complete = buildNetwork({ ...settings, connectionProbability: 1 });
    assert.equal(complete.edges.length, size * (size - 1));
    assertReciprocal(complete);
  }
});

test('community blocks have balanced, contiguous membership and separate within/between probabilities', () => {
  for (const [size, groupCount] of [
    [11, 4],
    [8, 2],
    [6, 6]
  ]) {
    const settings = { topology: 'community', size, groupCount };
    const groups = Array.from({ length: size }, (_, id) => communityIndex(id, size, groupCount));
    const counts = Array.from({ length: groupCount }, (_, group) => groups.filter((g) => g === group).length);
    assert.equal(new Set(groups).size, groupCount);
    assert.deepEqual(
      groups,
      [...groups].sort((a, b) => a - b)
    );
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
    for (const [withinProbability, betweenProbability] of [
      [0, 1],
      [1, 0],
      [0, 0],
      [1, 1]
    ]) {
      const graph = buildNetwork({ ...settings, withinProbability, betweenProbability });
      const channels = weights(graph);
      for (let u = 0; u < size; u++) {
        for (let v = 0; v < size; v++) {
          const probability = groups[u] === groups[v] ? withinProbability : betweenProbability;
          assert.equal(channels.has(key(u, v)), u !== v && probability === 1);
        }
      }
    }
  }
});

test('structural probability sweeps keep all earlier links and their independently sampled directed weights', () => {
  const seed = 417;
  for (const [topology, parameter] of [
    ['erdos-renyi', 'connectionProbability'],
    ['community', 'withinProbability'],
    ['community', 'betweenProbability']
  ]) {
    const settings = { topology, seed, size: 33, delivery: 0.5, deliveryStd: 0.15 };
    const sparse = buildNetwork({ ...settings, [parameter]: 0.14 });
    const dense = buildNetwork({ ...settings, [parameter]: 0.67 });
    assert.deepEqual(sparse.nodes, dense.nodes);
    assert.ok(sparse.edges.length > 0 && sparse.edges.length < dense.edges.length);
    const denserWeights = weights(dense);
    for (const { source, target, p } of sparse.edges) assert.equal(denserWeights.get(key(source, target)), p);
    assert.ok(sparse.edges.some(({ source, target, p }) => p !== denserWeights.get(key(target, source))));
  }
  // Identical connectivity probabilities give the same realization regardless of the block partition.
  const er = buildNetwork({ topology: 'erdos-renyi', connectionProbability: 0.2, seed });
  const block = buildNetwork({
    topology: 'community',
    withinProbability: 0.2,
    betweenProbability: 0.2,
    seed
  });
  assert.deepEqual(er, block);
});

test('preferential growth starts from a clique and each arrival has exactly m distinct older neighbors', () => {
  for (const [size, attachments] of [
    [2, 1],
    [8, 7],
    [36, 1],
    [36, 4]
  ]) {
    const graph = buildNetwork({ topology: 'preferential', size, attachments });
    const channels = weights(graph);
    assertReciprocal(graph);
    const initial = attachments + 1;
    assert.equal(graph.edges.length, initial * attachments + 2 * (size - initial) * attachments);
    for (let u = 0; u < initial; u++) {
      for (let v = 0; v < initial; v++) assert.equal(channels.has(key(u, v)), u !== v);
    }
    for (let id = initial; id < size; id++) {
      assert.equal(graph.edges.filter((e) => e.source === id && e.target < id).length, attachments);
    }
  }
});

test('separating acquisition and divulgence by group makes cross-group delivery necessary for leakage', () => {
  const settings = { topology: 'community', size: 15, groupCount: 3, seed: 98 };
  const base = buildNetwork(settings);
  assert.deepEqual(buildNetwork({ ...settings, communityRoles: 'all' }), base);
  const separated = buildNetwork({ ...settings, communityRoles: 'separated' });
  assert.deepEqual(separated.edges, base.edges);
  for (const node of separated.nodes) {
    const isSource = communityIndex(node.id, settings.size, settings.groupCount) === 0;
    assert.equal(node.acquisition, isSource ? base.nodes[node.id].acquisition : 0);
    assert.equal(node.divulging, isSource ? 0 : base.nodes[node.id].divulging);
  }
  assert.equal(
    solveNetwork(buildNetwork({ ...settings, communityRoles: 'separated', betweenProbability: 0 })).leak,
    0
  );
  // Two singleton groups, one certain cross-group delivery, L = a_source * d_sink.
  const pair = buildNetwork({
    ...settings,
    communityRoles: 'separated',
    size: 2,
    groupCount: 2,
    betweenProbability: 1,
    acquisition: 0.5,
    delivery: 1,
    divulging: 0.25,
    acquisitionStd: 0,
    deliveryStd: 0,
    divulgingStd: 0
  });
  assert.equal(solveNetwork(pair).leak, 0.125);
  assert.throws(() => buildNetwork({ ...settings, communityRoles: 'unknown' }), /communityRoles/);
});

test('preferential attachment samples existing agents in proportion to degree', () => {
  // At four nodes with m=1, the previous target has two of the four edge endpoints.
  let attachedToPrevious = 0;
  for (let seed = 0; seed < 1024; seed++) {
    const { edges } = buildNetwork({ topology: 'preferential', size: 4, attachments: 1, seed });
    const previousTarget = edges.find((e) => e.source === 2 && e.target < 2).target;
    if (edges.some((e) => e.source === 3 && e.target === previousTarget)) attachedToPrevious++;
  }
  assert.ok(attachedToPrevious > 450 && attachedToPrevious < 575);
});

test('degree intervention on each new family leaves channel weights and untargeted agent attributes intact', () => {
  for (const topology of families) {
    const settings = { topology, size: 40, seed: 101, acquisition: 0.25, acquisitionStd: 0 };
    const base = buildNetwork(settings);
    const degrees = new Array(base.nodes.length).fill(0);
    for (const { source, target } of base.edges) {
      degrees[source]++;
      degrees[target]++;
    }
    const minimum = Math.min(...degrees);
    assert.ok(Math.max(...degrees) > minimum);
    const intervention = buildNetwork({ ...settings, firewallTarget: 'acquisition', firewallPercentile: 0 });
    assert.deepEqual(intervention.edges, base.edges);
    for (const node of intervention.nodes) {
      assert.equal(node.acquisition, degrees[node.id] > minimum ? 0 : 0.25);
      assert.equal(node.divulging, base.nodes[node.id].divulging);
    }
  }
});

test('family parameters enforce support and integer counts while defaults remain valid at minimum sizes', () => {
  for (const [topology, parameter, invalid] of [
    ['erdos-renyi', 'connectionProbability', [-0.1, 1.1, NaN]],
    ['community', 'withinProbability', [-1, 1.1, Infinity]],
    ['community', 'betweenProbability', [-1, 1.1, NaN]],
    ['community', 'groupCount', [1, 2.5, 6]],
    ['preferential', 'attachments', [0, 2.5, 5]]
  ]) {
    for (const value of invalid) {
      assert.throws(() => buildNetwork({ topology, size: 5, [parameter]: value }), new RegExp(parameter));
    }
  }
  for (const topology of ['preferential', 'community']) {
    assert.throws(() => buildNetwork({ topology, size: 1 }), /size/);
    assert.equal(buildNetwork({ topology, size: 2 }).nodes.length, 2);
  }
});
