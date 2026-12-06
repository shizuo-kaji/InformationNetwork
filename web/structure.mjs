// Count structural channels, including channels with a delivery probability of zero.
export function describeStructure(graph, possession, groups = null) {
  const n = graph.nodes.length;
  const degrees = graph.nodes.map(() => ({ in: 0, out: 0 }));
  const neighbors = graph.nodes.map(() => new Set());
  const communities = groups
    ? Array.from({ length: Math.max(...groups) + 1 }, (_, i) => ({
        group: i + 1,
        agents: 0,
        incomingFromOtherGroups: 0,
        meanAcquisition: 0,
        meanPossession: 0
      }))
    : [];
  for (const { source, target } of graph.edges) {
    degrees[source].out++;
    degrees[target].in++;
    neighbors[source].add(target);
    neighbors[target].add(source);
    if (groups && groups[source] !== groups[target]) communities[groups[target]].incomingFromOtherGroups++;
  }
  if (groups) {
    for (const { id, acquisition } of graph.nodes) {
      const group = communities[groups[id]];
      group.agents++;
      group.meanAcquisition += acquisition;
      group.meanPossession += possession[id];
    }
    for (const group of communities) {
      group.meanAcquisition /= group.agents;
      group.meanPossession /= group.agents;
    }
  }
  const visited = new Set();
  let weakComponents = 0;
  for (const { id } of graph.nodes) {
    if (visited.has(id)) continue;
    weakComponents++;
    visited.add(id);
    const queue = [id];
    for (let i = 0; i < queue.length; i++) {
      for (const neighbor of neighbors[queue[i]]) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return {
    degrees,
    summary: {
      directedDensity: n > 1 ? graph.edges.length / (n * (n - 1)) : 0,
      meanNeighbors: neighbors.reduce((sum, adjacent) => sum + adjacent.size, 0) / n,
      weakComponents,
      ...(groups ? { communities } : {})
    }
  };
}
