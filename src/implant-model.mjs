export function decodeVelocity(counts, model, mode) {
  const velocity = [...model.intercept];
  if (mode === 'baseline') return velocity;

  const indices = mode === 'top' ? model.topUnits : model.weights.keys();
  for (const index of indices) {
    const standardized = (counts[index] - model.mean[index]) / model.scale[index];
    velocity[0] += standardized * model.weights[index][0];
    velocity[1] += standardized * model.weights[index][1];
  }
  return velocity;
}

export function integrateVelocity(velocity, dt) {
  const points = [[0, 0]];
  for (const [vx, vy] of velocity) {
    const [x, y] = points.at(-1);
    points.push([x + dt * vx, y + dt * vy]);
  }
  return points;
}

export function evaluateDataset(dataset, mode) {
  const trials = dataset.trials.map(trial => ({
    ...trial,
    prediction: trial.counts.map(counts => decodeVelocity(counts, dataset.model, mode))
  }));
  const actual = trials.flatMap(trial => trial.velocity);
  const prediction = trials.flatMap(trial => trial.prediction);
  const meanX = actual.reduce((sum, point) => sum + point[0], 0) / actual.length;
  const meanY = actual.reduce((sum, point) => sum + point[1], 0) / actual.length;
  let squaredError = 0;
  let absoluteError = 0;
  let variation = 0;
  for (const [index, [x, y]] of actual.entries()) {
    const [predictedX, predictedY] = prediction[index];
    const distance = Math.hypot(x - predictedX, y - predictedY);
    squaredError += distance * distance;
    absoluteError += distance;
    variation += (x - meanX) ** 2 + (y - meanY) ** 2;
  }
  return {
    trials,
    r2: 1 - squaredError / variation,
    rmse: Math.sqrt(squaredError / actual.length),
    meanVelocityError: absoluteError / actual.length
  };
}
