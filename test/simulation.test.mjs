import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BREAK_FORCE, createTrial, decode, DELAY_STEPS, fitDecoder, HOLD_STEPS,
  runControllerTrial, stepTrial
} from '../src/simulation.mjs';

test('the fitted decoder distinguishes opening, holding, and closing', () => {
  const decoder = fitDecoder();
  for (const intent of [-1, -0.4, 0, 0.4, 1]) {
    const channels = [0.82 * intent + 0.08, -0.58 * intent - 0.12];
    assert.ok(Math.abs(decode(channels, decoder) - intent) < 0.04);
  }
});

test('the three feedback conditions start with the same paired object', () => {
  const conditions = ['position', 'force', 'delayed'];
  const trials = conditions.map(feedback => createTrial({ seed: 124, block: 'transfer', feedback }));
  assert.deepEqual(trials.map(trial => trial.stiffness), Array(3).fill(trials[0].stiffness));
  const firstStep = trials.map(trial => stepTrial(trial, 1));
  assert.deepEqual(firstStep[0].channels, firstStep[2].channels);
});

test('the delayed sensor reports force exactly twelve steps later', () => {
  let trial = createTrial({ feedback: 'delayed' });
  const initialForce = trial.force;
  trial = stepTrial(trial, 1);
  const firstForce = trial.force;
  assert.ok(firstForce > initialForce);
  for (let i = 0; i < DELAY_STEPS - 1; i += 1) trial = stepTrial(trial, 1);
  assert.equal(trial.observedForce, initialForce);
  trial = stepTrial(trial, 1);
  assert.equal(trial.observedForce, firstForce);
});

test('sustained force succeeds and overpressure stops the trial', () => {
  const result = runControllerTrial({ seed: 124, block: 'transfer', feedback: 'force' });
  assert.equal(result.status, 'success');
  assert.equal(result.held, HOLD_STEPS);
  let trial = createTrial({ seed: 124, block: 'transfer' });
  while (trial.status === 'running') trial = stepTrial(trial, 1);
  assert.equal(trial.status, 'broken');
  assert.ok(trial.force >= BREAK_FORCE);
  assert.equal(stepTrial(trial, -1), trial);
});
