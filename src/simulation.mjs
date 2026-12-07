export const STEP_SECONDS = 0.04;
export const TARGET = Object.freeze({ min: 0.44, max: 0.56, center: 0.50 });
export const HOLD_STEPS = 30;
export const MAX_STEPS = 350;
export const BREAK_FORCE = 0.72;
export const DELAY_STEPS = 12;

const FAMILIAR_STIFFNESS = 0.80;
const BLOCKS = {
  familiar: { stiffness: FAMILIAR_STIFFNESS, variation: 0.06 },
  transfer: { stiffness: 1.08, variation: 0.25 }
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function encode(command, random) {
  const noise = () => (random() + random() - 1) * 0.16;
  return [0.82 * command + 0.08 + noise(), -0.58 * command - 0.12 + noise()];
}

export function fitDecoder(seed = 41) {
  const random = seededRandom(seed);
  const samples = Array.from({ length: 121 }, (_, i) => {
    const intent = (i % 11) / 5 - 1;
    return { intent, channels: encode(intent, random) };
  });
  const n = samples.length;
  const meanX = samples.reduce((sum, sample) => sum + sample.channels[0], 0) / n;
  const meanY = samples.reduce((sum, sample) => sum + sample.channels[1], 0) / n;
  const meanIntent = samples.reduce((sum, sample) => sum + sample.intent, 0) / n;
  let xx = 0.2;
  let yy = 0.2;
  let xy = 0;
  let xIntent = 0;
  let yIntent = 0;
  for (const { channels, intent } of samples) {
    const x = channels[0] - meanX;
    const y = channels[1] - meanY;
    xx += x * x;
    yy += y * y;
    xy += x * y;
    xIntent += x * (intent - meanIntent);
    yIntent += y * (intent - meanIntent);
  }
  const determinant = xx * yy - xy * xy;
  const weightX = (yy * xIntent - xy * yIntent) / determinant;
  const weightY = (xx * yIntent - xy * xIntent) / determinant;
  return {
    weights: [weightX, weightY],
    intercept: meanIntent - weightX * meanX - weightY * meanY
  };
}

export function decode(channels, { weights, intercept }) {
  return clamp(intercept + weights[0] * channels[0] + weights[1] * channels[1], -1, 1);
}

export function createTrial({
  seed = 1, block = 'familiar', feedback = 'force', decoder = fitDecoder()
} = {}) {
  const material = BLOCKS[block];
  if (!material) throw new RangeError('Unknown trial block');
  const random = seededRandom(seed);
  const stiffness = material.stiffness + (2 * random() - 1) * material.variation;
  const initialForce = stiffness * 0.05;
  return {
    random,
    decoder,
    stiffness,
    position: 0.05,
    force: initialForce,
    observedForce: initialForce,
    forceHistory: Array(feedback === 'delayed' ? DELAY_STEPS : 0).fill(initialForce),
    channels: [0, 0],
    decodedCommand: 0,
    steps: 0,
    held: 0,
    timeInRange: 0,
    peakForce: 0,
    status: 'running'
  };
}

export function stepTrial(trial, intent) {
  if (trial.status !== 'running') return trial;
  const channels = encode(clamp(intent, -1, 1), trial.random);
  const decodedCommand = decode(channels, trial.decoder);
  const position = clamp(trial.position + decodedCommand * 0.43 * STEP_SECONDS, 0, 1);
  const force = trial.stiffness * position;
  const [observedForce, ...forceHistory] = [...trial.forceHistory, force];
  const inRange = force >= TARGET.min && force <= TARGET.max;
  const steps = trial.steps + 1;
  const held = inRange ? trial.held + 1 : 0;
  let status = 'running';
  if (force >= BREAK_FORCE) status = 'broken';
  else if (held >= HOLD_STEPS) status = 'success';
  else if (steps >= MAX_STEPS) status = 'timeout';
  return {
    ...trial, position, force, observedForce, forceHistory, channels, decodedCommand, steps, held, status,
    timeInRange: trial.timeInRange + (inRange ? 1 : 0),
    peakForce: Math.max(trial.peakForce, force)
  };
}

export function runControllerTrial({ seed, block, feedback, decoder }) {
  let trial = createTrial({ seed, block, feedback, decoder });
  while (trial.status === 'running') {
    // Both controllers use the same rule. Only their force observation differs.
    const observedForce = feedback === 'position' ? FAMILIAR_STIFFNESS * trial.position : trial.observedForce;
    const intent = clamp(7 * (TARGET.center - observedForce), -1, 1);
    trial = stepTrial(trial, intent);
  }
  return trial;
}
