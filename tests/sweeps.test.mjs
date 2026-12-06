import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork, solveNetwork } from '../web/model.mjs';
import { sweepParameters, sweepValues } from '../web/sweep-parameters.mjs';
import { runSweep } from '../web/sweep-worker.mjs';

test('available experimental axes follow the topology and active intervention', () => {
  assert.deepEqual(Object.keys(sweepParameters({ topology: 'bottleneck' })), [
    'delivery',
    'acquisition',
    'divulging'
  ]);
  assert.deepEqual(sweepParameters({ topology: 'custom' }), {});
  const plain = sweepParameters({ topology: 'small-world' });
  assert.ok(plain.shortcut && plain.size);
  assert.equal(plain.hubDelivery, undefined);
  assert.equal(plain.firewallPercentile, undefined);
  const intervention = sweepParameters({
    topology: 'small-world',
    hubDelivery: 0,
    firewallTarget: 'divulging'
  });
  assert.equal(intervention.hubDelivery.unit, 'probability');
  assert.equal(intervention.firewallPercentile.unit, 'percentile');
  assert.equal(sweepParameters({ topology: 'barbell' }).bridgeDelivery.unit, 'probability');
  assert.ok(!sweepParameters({ topology: 'complete', firewallTarget: 'divulging' }).firewallPercentile);
  assert.equal(sweepParameters({ topology: 'small-world', neighbors: 8 }).size.min, 9);
  assert.equal(sweepParameters({ topology: 'preferential', size: 9, attachments: 7 }).size.min, 8);
  assert.equal(sweepParameters({ topology: 'community', groupCount: 8 }).size.min, 8);
});

test('integer designs have distinct, feasible values and preserve the chosen endpoints', () => {
  const spec = sweepParameters({ topology: 'community', size: 6 }).groupCount;
  assert.deepEqual(sweepValues(spec, 2, 6, 4), [2, 3, 5, 6]);
  assert.throws(() => sweepValues(spec, 2, 6, 6), /distinct/);
  assert.throws(() => sweepValues(spec, 2.5, 6, 4), /whole numbers/);
  assert.throws(() => sweepValues(spec, 2, 7, 5), /between 2 and 6/);
  const attachments = sweepParameters({ topology: 'preferential', size: 6 }).attachments;
  assert.deepEqual(sweepValues(attachments, 1, 5, 5), [1, 2, 3, 4, 5]);
  const continuous = sweepParameters().delivery;
  assert.throws(() => sweepValues(continuous, 0.5, 0.5 + Number.EPSILON, 5), /wider interval/);
  assert.throws(
    () =>
      runSweep({
        settings: { topology: 'complete' },
        parameter: 'shortcut',
        min: 0,
        max: 1,
        steps: 2,
        trials: 1
      }),
    /available/
  );
});

test('size sweeps build the requested counts and use identical seed sequences at every size', () => {
  const result = runSweep({
    settings: { topology: 'complete', size: 8, seed: 0xffffffff },
    parameter: 'size',
    min: 6,
    max: 14,
    steps: 6,
    trials: 2
  });
  assert.deepEqual(
    result.points.map((p) => p.value),
    [6, 8, 9, 11, 12, 14]
  );
  for (const row of result.rows) {
    assert.equal(row.agents, row.value);
    assert.equal(row.size, row.value);
    assert.equal(row.edges, row.size * (row.size - 1));
    assert.equal(row.seed, row.replicate === 1 ? 0xffffffff : 0);
  }
});

test('model-specific wiring and firewall sweeps replay every captured setting', () => {
  const cases = [
    [{ topology: 'erdos-renyi' }, 'connectionProbability', 0, 1],
    [{ topology: 'preferential' }, 'attachments', 1, 3],
    [{ topology: 'community', communityRoles: 'separated' }, 'betweenProbability', 0, 0.2],
    [{ topology: 'community' }, 'groupCount', 2, 4],
    [
      { topology: 'small-world', hubDelivery: 0.2, firewallTarget: 'acquisition' },
      'firewallPercentile',
      0,
      100
    ]
  ];
  for (const [config, parameter, min, max] of cases) {
    const settings = { ...config, seed: 65, size: 7 };
    const { rows, points } = runSweep({ settings, parameter, min, max, steps: 3, trials: 2 });
    assert.equal(rows.length, 6);
    assert.deepEqual(
      points.map((p) => p.value),
      [min, (min + max) / 2, max]
    );
    for (const row of rows) {
      assert.equal(row[parameter], row.value);
      if (settings.communityRoles) assert.equal(row.communityRoles, settings.communityRoles);
      const graph = buildNetwork(row);
      assert.equal(graph.edges.length, row.edges);
      assert.equal(solveNetwork(graph, row).leak, row.leak);
    }
  }
});
