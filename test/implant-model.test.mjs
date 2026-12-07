import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeVelocity, evaluateDataset, integrateVelocity } from '../src/implant-model.mjs';

const dataset = JSON.parse(readFileSync(new URL('../data/mc-maze-small.json', import.meta.url)));

test('the excerpt preserves complete, separate training and evaluation reaches', () => {
  const training = new Set(dataset.trainingIds);
  const evaluation = new Set(dataset.trials.map(trial => trial.id));
  assert.equal(training.size, 75);
  assert.equal(evaluation.size, 25);
  assert.equal(dataset.unitIds.length, 107);
  for (const trial of dataset.trials) {
    assert.ok(!training.has(trial.id));
    assert.equal(trial.counts.length, 16);
    assert.equal(trial.velocity.length, 16);
    assert.ok(trial.counts.every(counts => counts.length === 107 &&
      counts.every(count => Number.isInteger(count) && count >= 0)));
  }
});

test('JavaScript inference reproduces the Python held-out scores', () => {
  for (const mode of ['all', 'baseline']) {
    const scores = evaluateDataset(dataset, mode);
    const expected = dataset.referenceScores[mode];
    for (const metric of ['r2', 'rmse', 'meanVelocityError']) {
      assert.ok(Math.abs(scores[metric] - expected[metric]) < 1e-6, mode + ' ' + metric);
    }
  }
});

test('the 16-unit comparison replaces omitted inputs with training means', () => {
  const { model } = dataset;
  const counts = dataset.trials[0].counts[0];
  const restricted = model.mean.map((mean, index) => model.topUnits.includes(index) ? counts[index] : mean);
  const full = decodeVelocity(restricted, model, 'all');
  const top = decodeVelocity(counts, model, 'top');
  assert.ok(Math.hypot(full[0] - top[0], full[1] - top[1]) < 1e-10);
  assert.deepEqual(integrateVelocity([[1, 0], [0, -1]], 0.05), [[0, 0], [0.05, 0], [0.05, -0.05]]);
});
