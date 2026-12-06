import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork, solveNetwork } from '../web/model.mjs';
import { runSweep } from '../web/sweep-worker.mjs';

function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} ≈ ${expected}`);
}

test('reproduces the numerical results saved in the original notebook', () => {
  const examples = [
    ['serial', [1, 0.5, 0.25, 0.125, 0.0625, 0.03125, 0.015625], 0.0078125],
    ['bottleneck', [0.354, 0.4, 0.3, 0.1416, 0.1062], 0.1136620368],
    ['triangle', [0.4411038001291413, 0.4355823521716683, 0.4355823521716683], 0.1255704814755919]
  ];
  for (const [topology, possession, leak] of examples) {
    const result = solveNetwork(buildNetwork({ topology }));
    assert.equal(result.converged, true);
    result.possession.forEach((p, i) => near(p, possession[i]));
    near(result.leak, leak);
  }
});

test('neighbor exclusion blocks immediate feedback on reciprocal unit-probability channels', () => {
  const graph = {
    nodes: [
      { id: 0, acquisition: 1, divulging: 0 },
      { id: 1, acquisition: 0, divulging: 0 },
      { id: 2, acquisition: 0, divulging: 1 }
    ],
    edges: [
      [0, 1],
      [1, 0],
      [1, 2],
      [2, 1]
    ].map(([source, target]) => ({ source, target, p: 1 }))
  };
  const result = solveNetwork(graph);
  assert.deepEqual(result.possession, [1, 1, 1]);
  assert.equal(result.leak, 1);
  assert.equal(result.iterations, 2);
  const dyad = solveNetwork(buildNetwork({ topology: 'reciprocal' }));
  near(dyad.possession[0], 0.44);
  near(dyad.possession[1], 0.49);
  assert.equal(dyad.iterations, 1);
});

test('history records the initialized messages and distinguishes an iteration limit from convergence', () => {
  const result = solveNetwork(buildNetwork({ topology: 'serial' }), { maxIterations: 1 });
  assert.equal(result.converged, false);
  assert.equal(result.iterations, 1);
  assert.equal(result.history.length, 2);
  assert.equal(result.history[0].residual, null);
  near(result.history[0].meanPossession, 1.5 / 7);
  near(result.history[1].residual, 0.25);
  near(result.history[1].meanPossession, 1.75 / 7);
});

test('isolated agents preserve both very small probabilities and boundary values', () => {
  for (const acquisition of [0, 1e-20, 1]) {
    const graph = buildNetwork({ topology: 'single', acquisition, divulging: 0.5 });
    const result = solveNetwork(graph);
    near(result.possession[0], acquisition, 1e-30);
    near(result.leak, acquisition * 0.5, 1e-30);
    assert.equal(result.residual, 0);
  }
});

test('small-world generation is seeded, symmetric, and preserves the lattice', () => {
  const graph = buildNetwork();
  assert.deepEqual(buildNetwork({ seed: 42 }), graph);
  assert.notDeepEqual(buildNetwork({ seed: 43 }), graph);
  const links = new Set(graph.edges.map((e) => `${e.source}-${e.target}`));
  assert.equal(graph.nodes.length, 48);
  assert.equal(links.size, graph.edges.length);
  for (const { source, target } of graph.edges) {
    assert.notEqual(source, target);
    assert.ok(links.has(`${target}-${source}`));
  }
  for (const { id } of graph.nodes) {
    assert.ok(links.has(`${id}-${(id + 2) % 48}`));
  }
  const lattice = buildNetwork({ shortcut: 0 });
  assert.equal(lattice.edges.length, 4 * 48);
  const homogeneousAcquisition = buildNetwork({ acquisitionStd: 0 });
  assert.deepEqual(homogeneousAcquisition.edges, graph.edges);
  assert.deepEqual(
    homogeneousAcquisition.nodes.map((n) => n.divulging),
    graph.nodes.map((n) => n.divulging)
  );
});

test('barbell cliques transmit across their sole bridge with acquisition on the left', () => {
  const options = { topology: 'barbell', size: 7, delivery: 0.6, acquisition: 0.2 };
  const open = buildNetwork({ ...options, bridgeDelivery: 1 });
  assert.equal(open.edges.length, 3 * 2 + 4 * 3 + 2);
  assert.ok(
    solveNetwork(open)
      .possession.slice(3)
      .every((p) => p > 0)
  );
  const closed = buildNetwork({ ...options, bridgeDelivery: 0 });
  assert.ok(
    solveNetwork(closed)
      .possession.slice(3)
      .every((p) => p === 0)
  );
});

test('adding a hub preserves the base network and adds fixed-probability arcs in both directions', () => {
  const base = buildNetwork({ size: 8, seed: 21 });
  for (const hubDelivery of [0, 0.4, 1]) {
    const hub = buildNetwork({ size: 8, seed: 21, hubDelivery });
    assert.equal(hub.nodes.length, 9);
    assert.deepEqual(hub.nodes.slice(0, 8), base.nodes);
    assert.deepEqual(hub.edges.slice(0, base.edges.length), base.edges);
    const added = hub.edges.slice(base.edges.length);
    assert.equal(added.length, 16);
    for (let id = 0; id < 8; id++) {
      assert.ok(added.some((e) => e.source === id && e.target === 8 && e.p === hubDelivery));
      assert.ok(added.some((e) => e.source === 8 && e.target === id && e.p === hubDelivery));
    }
  }
  assert.throws(() => buildNetwork({ hubDelivery: 1.1 }), /hubDelivery/);
});

test('degree-based firewall acts on the selected probability strictly above the percentile', () => {
  const options = {
    size: 8,
    neighbors: 4,
    shortcut: 0,
    hubDelivery: 0.3,
    acquisition: 0.25,
    acquisitionStd: 0,
    divulging: 0.15,
    divulgingStd: 0
  };
  // Eight ring members have total degree 10; the extra hub has degree 16.
  const open = buildNetwork(options);
  for (const target of ['acquisition', 'divulging']) {
    for (const percentile of [0, 70, 87.5, 99]) {
      const filtered = buildNetwork({ ...options, firewallTarget: target, firewallPercentile: percentile });
      assert.deepEqual(filtered.nodes.slice(0, 8), open.nodes.slice(0, 8));
      assert.deepEqual(filtered.nodes[8], { ...open.nodes[8], [target]: 0 });
      assert.deepEqual(filtered.edges, open.edges);
    }
  }
  assert.deepEqual(
    buildNetwork({ ...options, firewallTarget: 'acquisition', firewallPercentile: 100 }),
    open
  );
  const complete = { ...options, topology: 'complete' };
  assert.deepEqual(buildNetwork({ ...complete, firewallTarget: 'divulging' }), buildNetwork(complete));
  assert.equal(buildNetwork(complete).nodes.length, 8);
});

test('sweep rows replay the base size, optional hub, firewall, and paired seeds', () => {
  const settings = {
    topology: 'small-world',
    size: 8,
    seed: 42,
    hubDelivery: 0.5,
    firewallTarget: 'acquisition',
    firewallPercentile: 75
  };
  const result = runSweep({ settings, parameter: 'delivery', min: 0.1, max: 0.4, steps: 3, trials: 2 });
  assert.equal(result.rows.length, 6);
  assert.deepEqual(
    result.rows.map((row) => row.seed),
    [42, 43, 42, 43, 42, 43]
  );
  for (const row of result.rows) {
    assert.equal(row.size, 8);
    assert.equal(row.agents, 9);
    const replay = buildNetwork(row);
    assert.equal(replay.nodes.length, row.agents);
    assert.equal(replay.edges.length, row.edges);
    assert.equal(solveNetwork(replay, row).leak, row.leak);
  }
});
