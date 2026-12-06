const probability = (label, defaultMax = 0.5) => ({
  label,
  unit: 'probability',
  min: 0,
  max: 1,
  defaultMax
});
const count = (label, min, max, defaultMax = max) => ({
  label,
  unit: 'count',
  min,
  max,
  defaultMax,
  integer: true
});

// The experiment editor and worker use the same bounds, including constraints
// imposed by parameters that stay fixed during a size sweep.
export function sweepParameters(settings = {}) {
  const topology = settings.topology ?? 'small-world';
  if (topology === 'custom') return {};
  const options = {
    delivery: probability('Delivery probability'),
    acquisition: probability('Acquisition probability'),
    divulging: probability('Divulging probability')
  };
  if (['bottleneck', 'single', 'dyad', 'reciprocal', 'triangle'].includes(topology)) return options;
  const size = settings.size ?? 48;
  let minimumSize = 6;
  if (topology === 'small-world') minimumSize = Math.max(minimumSize, (settings.neighbors ?? 4) + 1);
  if (topology === 'preferential') minimumSize = Math.max(minimumSize, (settings.attachments ?? 2) + 1);
  if (topology === 'community') minimumSize = Math.max(minimumSize, settings.groupCount ?? 3);
  if (minimumSize < 120) {
    options.size = count(
      settings.hubDelivery !== undefined && topology === 'small-world'
        ? 'Agents before adding hub'
        : 'Number of agents',
      minimumSize,
      120,
      Math.min(120, Math.max(24, size, minimumSize + 1))
    );
  }
  if (topology === 'small-world') {
    options.shortcut = probability('Shortcut probability', 1);
    if (settings.hubDelivery !== undefined) options.hubDelivery = probability('Hub delivery probability', 1);
  } else if (topology === 'barbell') {
    options.bridgeDelivery = probability('Bridge delivery probability', 1);
  } else if (topology === 'erdos-renyi') {
    options.connectionProbability = probability('Connection probability', 0.3);
  } else if (topology === 'preferential' && size > 2) {
    options.attachments = count('Attachments per new agent', 1, Math.min(8, size - 1));
  } else if (topology === 'community') {
    if (size > 2) options.groupCount = count('Number of communities', 2, Math.min(8, size));
    options.withinProbability = probability('Within-community connection probability', 0.6);
    options.betweenProbability = probability('Between-community connection probability', 0.3);
  }
  if (
    ['small-world', 'erdos-renyi', 'preferential', 'community'].includes(topology) &&
    ['acquisition', 'divulging'].includes(settings.firewallTarget)
  ) {
    options.firewallPercentile = {
      label: 'Firewall degree percentile',
      unit: 'percentile',
      min: 0,
      max: 100,
      defaultMax: 100
    };
  }
  return options;
}

export function sweepValues(spec, min, max, steps) {
  if (!spec) throw new RangeError('Choose a parameter available for this network.');
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < spec.min || max > spec.max || min >= max) {
    throw new RangeError(`Choose an increasing interval between ${spec.min} and ${spec.max}.`);
  }
  if (spec.integer && (!Number.isInteger(min) || !Number.isInteger(max))) {
    throw new RangeError('Both endpoints must be whole numbers.');
  }
  const cap = spec.integer ? Math.min(31, max - min + 1) : 31;
  if (!Number.isInteger(steps) || steps < 2 || steps > cap) {
    throw new RangeError(`Choose 2–${cap} distinct parameter values.`);
  }
  const values = [];
  for (let i = 0; i < steps; i++) {
    const value = i === steps - 1 ? max : min + ((max - min) * i) / (steps - 1);
    const sample = spec.integer ? Math.round(value) : value;
    if (i && sample <= values.at(-1)) {
      throw new RangeError('Choose fewer values or a wider interval to resolve each step.');
    }
    values.push(sample);
  }
  return values;
}
