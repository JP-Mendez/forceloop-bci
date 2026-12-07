import {
  BREAK_FORCE, createTrial, fitDecoder, HOLD_STEPS, MAX_STEPS, STEP_SECONDS, stepTrial, TARGET
} from './simulation.mjs';

const element = id => document.getElementById(id);
const blockField = element('block');
const feedbackField = element('feedback');
const seedField = element('seed');
const openButton = element('open');
const closeButton = element('close');
const startButton = element('start');
const stage = document.querySelector('.stage');
const sample = document.querySelector('.sample');
const duration = STEP_SECONDS * MAX_STEPS;
const decoder = fitDecoder();
const results = [];
const heldKeys = new Set();
const resultNames = {
  success: 'Stable grip',
  broken: 'Object broke',
  timeout: 'Time expired'
};
let timer = null;
let trial = null;
let settings = null;
let pointerIntent = 0;
let nudge = 0;

function blockName(block) {
  return block === 'transfer' ? 'Stiffer' : 'Familiar';
}

function feedbackName(feedback) {
  if (feedback === 'delayed') return 'Delayed force';
  return feedback === 'force' ? 'Position + force' : 'Position only';
}

function draw(state, withForce) {
  const { position, status, steps, observedForce, decodedCommand } = state;
  stage.style.setProperty('--spread', (104 - 58 * position) + 'px');
  sample.style.setProperty('--compression', String(1 - 0.16 * position));
  sample.classList.toggle('broken', status === 'broken');
  element('timer').textContent = (duration - steps * STEP_SECONDS).toFixed(1) + ' s';
  element('position').textContent = Math.round(position * 100) + '%';
  element('command').textContent = decodedCommand.toFixed(2);
  element('force').textContent = withForce ? observedForce.toFixed(2) : 'Hidden';
  element('force-feedback').hidden = !withForce;
  if (withForce) {
    const bounds = Math.min(observedForce, BREAK_FORCE);
    element('force-scale').setAttribute('aria-valuenow', bounds.toFixed(3));
    element('force-pointer').style.left = (100 * bounds / BREAK_FORCE) + '%';
  }
}

function showReady() {
  const block = blockField.value;
  element('object-label').textContent = blockName(block) + ' object';
  sample.classList.toggle('stiff', block === 'transfer');
  draw({ position: 0.05, steps: 0, observedForce: 0, decodedCommand: 0, status: 'ready' }, false);
  const holdSeconds = (HOLD_STEPS * STEP_SECONDS).toFixed(1);
  element('trial-status').textContent = 'Hold the object within the target force band for ' + holdSeconds + ' seconds.';
}

function setRunning(running) {
  startButton.disabled = running;
  for (const button of [openButton, closeButton]) button.disabled = !running;
  for (const field of [feedbackField, blockField, seedField]) field.disabled = running;
}

function currentIntent() {
  const keyboardIntent = Number(heldKeys.has('ArrowUp')) - Number(heldKeys.has('ArrowDown'));
  const intent = pointerIntent || keyboardIntent || nudge;
  nudge = 0;
  openButton.dataset.active = String(intent < 0);
  closeButton.dataset.active = String(intent > 0);
  return intent;
}

function stop() {
  clearInterval(timer);
  timer = null;
  heldKeys.clear();
  pointerIntent = 0;
  currentIntent();
  setRunning(false);
  const { status, peakForce, steps, timeInRange } = trial;
  const entry = {
    ...settings, status,
    seconds: (steps * STEP_SECONDS).toFixed(2),
    timeInRange: (timeInRange * STEP_SECONDS).toFixed(2),
    peakForce: peakForce.toFixed(4)
  };
  results.push(entry);
  const row = element('log').insertRow(0);
  const values = [
    blockName(entry.block), entry.seed, feedbackName(entry.feedback),
    resultNames[status], entry.seconds + ' s', entry.peakForce
  ];
  for (const value of values) row.insertCell().textContent = value;
  element('history').hidden = false;
  element('trial-status').textContent = resultNames[status] + '. Peak force ' + peakForce.toFixed(2) + '.';
}

function tick() {
  trial = stepTrial(trial, currentIntent());
  draw(trial, settings.feedback !== 'position');
  if (trial.status !== 'running') stop();
}

function start() {
  if (timer || !seedField.reportValidity()) return;
  settings = {
    block: blockField.value,
    feedback: feedbackField.value,
    seed: seedField.valueAsNumber
  };
  trial = createTrial({ ...settings, decoder });
  const label = settings.feedback === 'position'
    ? 'Position only. You will see the peak force after the trial.'
    : 'Force feedback ' + (settings.feedback === 'delayed' ? 'is delayed. ' : 'is live. ') +
      'Green marks the target band.';
  element('trial-status').textContent = label;
  draw(trial, settings.feedback !== 'position');
  setRunning(true);
  if (window.matchMedia('(max-width: 680px)').matches) {
    document.querySelector('.instrument').scrollIntoView({ block: 'start' });
  }
  timer = setInterval(tick, STEP_SECONDS * 1000);
}

function wireDrive(button, intent) {
  button.addEventListener('pointerdown', event => {
    button.setPointerCapture(event.pointerId);
    pointerIntent = intent;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(event, () => { pointerIntent = 0; });
  }
  button.addEventListener('click', event => {
    if (event.detail === 0 && timer) nudge = intent;
  });
}

document.addEventListener('keydown', event => {
  if (timer && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault();
    heldKeys.add(event.key);
  }
});
document.addEventListener('keyup', event => heldKeys.delete(event.key));
window.addEventListener('blur', () => {
  heldKeys.clear();
  pointerIntent = 0;
});
wireDrive(openButton, -1);
wireDrive(closeButton, 1);
startButton.addEventListener('click', start);
blockField.addEventListener('change', showReady);
feedbackField.addEventListener('change', showReady);
element('export').addEventListener('click', () => {
  const header = 'block,seed,feedback,status,seconds,time_in_range,peak_force';
  const rows = results.map(row => [
    row.block, row.seed, row.feedback, row.status, row.seconds, row.timeInRange, row.peakForce
  ].join(','));
  const url = URL.createObjectURL(new Blob([[header, ...rows, ''].join('\n')], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'forceloop-trials.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const targetBand = document.querySelector('.target-band');
targetBand.style.left = (100 * TARGET.min / BREAK_FORCE) + '%';
targetBand.style.width = (100 * (TARGET.max - TARGET.min) / BREAK_FORCE) + '%';
showReady();
