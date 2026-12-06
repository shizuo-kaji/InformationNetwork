import test from 'node:test';
import assert from 'node:assert/strict';
import { describeStructure } from '../web/structure.mjs';

test('structural summaries count reciprocal neighbors once and include isolated agents and zero-weight channels', () => {
  const graph = {
    nodes: [0, 1, 2, 3].map((id) => ({ id, acquisition: id / 4 })),
    edges: [
      { source: 0, target: 1, p: 0.8 },
      { source: 1, target: 0, p: 0.3 },
      { source: 1, target: 2, p: 0 }
    ]
  };
  const { degrees, summary } = describeStructure(graph, [0.2, 0.4, 0.5, 0.75], [0, 0, 1, 1]);
  assert.deepEqual(degrees, [
    { in: 1, out: 1 },
    { in: 1, out: 2 },
    { in: 1, out: 0 },
    { in: 0, out: 0 }
  ]);
  assert.equal(summary.directedDensity, 0.25);
  assert.equal(summary.weakComponents, 2);
  assert.equal(summary.meanNeighbors, 1);
  assert.deepEqual(
    summary.communities.map((g) => [g.group, g.agents, g.incomingFromOtherGroups]),
    [
      [1, 2, 0],
      [2, 2, 1]
    ]
  );
  assert.equal(summary.communities[0].meanAcquisition, 0.125);
  assert.equal(summary.communities[1].meanPossession, 0.625);
});

test('a single isolated agent has zero directed density', () => {
  const { summary } = describeStructure({ nodes: [{ id: 0 }], edges: [] }, [0.5]);
  assert.deepEqual(summary, { directedDensity: 0, meanNeighbors: 0, weakComponents: 1 });
});
