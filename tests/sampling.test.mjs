import test from 'node:test';
import assert from 'node:assert/strict';
import { solveNetwork } from '../web/model.mjs';
import { sampleCascades } from '../web/sampling.mjs';

function near(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} ≈ ${expected}`);
}

test('counts each directed, cyclically connected agent once and each leak once per trial', () => {
  const graph = {
    nodes: [
      { id: 0, acquisition: 1, divulging: 0 },
      { id: 1, acquisition: 0, divulging: 1 },
      { id: 2, acquisition: 0, divulging: 1 },
      { id: 3, acquisition: 0, divulging: 1 }
    ],
    edges: [
      [0, 1],
      [1, 0],
      [1, 2],
      [2, 1],
      [3, 0]
    ].map(([source, target]) => ({ source, target, p: 1 }))
  };
  const settings = { seed: 0xffffffff, trials: 10 };
  const result = sampleCascades(graph, settings);
  assert.equal(result.meanPossession, 3 / 4);
  assert.equal(result.leak, 1);
  assert.equal(result.leaks, 10);
  assert.equal(result.leakInterval[1], 1);
  near(result.leakInterval[0], 0.7224672001371107, 1e-12);
  graph.edges[0].p = 0;
  const blocked = sampleCascades(graph, settings);
  assert.equal(blocked.meanPossession, 1 / 4);
  assert.equal(blocked.leak, 0);
  assert.equal(blocked.leakInterval[0], 0);
  near(blocked.leakInterval[1], 0.2775327998628892, 1e-12);
  graph.nodes[0].acquisition = 0;
  assert.equal(sampleCascades(graph, settings).meanPossession, 0);
});

test('sampling retains common-source dependencies in the outside leak event', () => {
  const graph = {
    nodes: [
      { id: 0, acquisition: 0.5, divulging: 0 },
      { id: 1, acquisition: 0, divulging: 1 },
      { id: 2, acquisition: 0, divulging: 1 }
    ],
    edges: [
      { source: 0, target: 1, p: 1 },
      { source: 0, target: 2, p: 1 }
    ]
  };
  const bp = solveNetwork(graph);
  near(bp.leak, 0.75, 1e-14);
  const result = sampleCascades(graph, { trials: 30000, seed: 31415 });
  near(result.leak, 0.5, 0.015);
  assert.equal(result.meanPossession, result.leak);
  assert.ok(result.leakInterval[1] < bp.leak);
  for (const endpoint of result.leakInterval) {
    const squaredScore = (result.trials * (result.leak - endpoint) ** 2) / (endpoint * (1 - endpoint));
    near(squaredScore, 3.841458820694124, 1e-11);
  }
});

test('a stochastic fork matches its analytical leak and is reproducible across edge orderings', () => {
  const graph = {
    nodes: [
      { id: 0, acquisition: 0.3, divulging: 0 },
      { id: 1, acquisition: 0, divulging: 0.5 },
      { id: 2, acquisition: 0, divulging: 0.25 }
    ],
    edges: [
      { source: 0, target: 2, p: 0.6 },
      { source: 0, target: 1, p: 0.8 }
    ]
  };
  const settings = { trials: 40000, seed: 2718 };
  let done;
  const result = sampleCascades(graph, settings, (i, n) => {
    done = [i, n];
  });
  near(result.leak, 0.3 * (1 - (1 - 0.8 * 0.5) * (1 - 0.6 * 0.25)), 0.009);
  near(result.meanPossession, (0.3 + 0.24 + 0.18) / 3, 0.009);
  assert.deepEqual(done, [settings.trials, settings.trials]);
  graph.edges.reverse();
  assert.deepEqual(sampleCascades(graph, settings), result);
  assert.notDeepEqual(sampleCascades(graph, { ...settings, seed: 2719 }).leaks, result.leaks);
  graph.nodes[1].divulging = graph.nodes[2].divulging = 0;
  const privateResult = sampleCascades(graph, settings);
  assert.equal(privateResult.meanPossession, result.meanPossession);
  assert.equal(privateResult.leaks, 0);
});

test('sampling accepts only supported trial counts and seeds', () => {
  const graph = { nodes: [{ id: 0, acquisition: 1, divulging: 1 }], edges: [] };
  for (const trials of [-1, 0, 0.5, NaN, 100001]) assert.throws(() => sampleCascades(graph, { trials }));
  for (const seed of [-1, 0.5, Infinity, 2 ** 32]) assert.throws(() => sampleCascades(graph, { seed }));
  assert.equal(sampleCascades(graph, { trials: 1, seed: 0 }).leak, 1);
  assert.throws(() => sampleCascades({ nodes: [], edges: [] }));
});
