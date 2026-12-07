import {
  BREAK_FORCE, createTrial, fitDecoder, HOLD_STEPS, MAX_STEPS, STEP_SECONDS, stepTrial, TARGET
} from './simulation.mjs';
import { drawReplay } from './replay.mjs';

const $ = id => document.getElementById(id);
const challenge = [
  { name: 'First grip', block: 'familiar', feedback: 'force', seed: 1006,
    hint: 'Close until the force enters the green band. Then release to hold.' },
  { name: 'Blind transfer', block: 'transfer', feedback: 'position', seed: 1007,
    hint: 'Try the stiffer object with position alone. The replay reveals the force after you finish.' },
  { name: 'Live feedback', block: 'transfer', feedback: 'force', seed: 1007,
    hint: 'The same object is back. Use the live force cue to stop closing before you overshoot.' },
  { name: 'Signal lag', block: 'transfer', feedback: 'delayed', seed: 1007,
    hint: 'The force cue arrives 480 ms late. Try shorter presses and give the cue time to catch up.' }
];
const resultNames = { success: 'Stable grip', broken: 'Object broke', timeout: 'Time expired' };
const duration = STEP_SECONDS * MAX_STEPS;
const holdSeconds = (HOLD_STEPS * STEP_SECONDS).toFixed(1);
const storagePrefix = 'forceloop:v2:';
const trialPrefix = storagePrefix + 'trial:';
const decoder = fitDecoder();
const gripper = document.querySelector('.stage');
const object = document.querySelector('.sample');
const keys = new Set();
const pointers = new Map();
const stageButtons = [];

function loadSession() {
  try {
    const results = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(trialPrefix)) continue;
      const entry = JSON.parse(localStorage.getItem(key));
      if (entry && Object.hasOwn(resultNames, entry.status)) results.push(entry);
    }
    results.sort((a, b) => a.finishedAt - b.finishedAt);
    const replay = JSON.parse(localStorage.getItem(storagePrefix + 'replay'));
    const mode = localStorage.getItem(storagePrefix + 'mode');
    return { results, replay, mode };
  } catch (error) {
    console.info('Browser session could not be restored.', error.name);
    return { results: [], replay: null, mode: 'challenge' };
  }
}

const saved = loadSession();
const results = saved.results;
let lastReplay = saved.replay?.samples?.length ? saved.replay : null;
let mode = saved.mode === 'free' ? 'free' : 'challenge';
const incomplete = challenge.findIndex((_, index) => !stageResult(index));
let stageIndex = incomplete >= 0 ? incomplete : challenge.length - 1;
let phase = 'ready';
let trial;
let settings;
let samples;
let observedHold = 0;
let nudge = 0;
let timer = null;
let replayTimer = null;

function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    $('storage-note').hidden = false;
  }
}

function stageResult(index) {
  return results.findLast(entry => entry.stage === index);
}

function playing() {
  return phase === 'running' || phase === 'paused';
}

function blockName(block) {
  return block === 'transfer' ? 'Stiffer' : 'Familiar';
}

function feedbackName(feedback) {
  if (feedback === 'delayed') return 'Delayed force';
  return feedback === 'force' ? 'Live force' : 'Position only';
}

function updateControls() {
  $('challenge-mode').setAttribute('aria-pressed', mode === 'challenge');
  $('free-mode').setAttribute('aria-pressed', mode === 'free');
  $('challenge-setup').hidden = mode !== 'challenge';
  $('free-setup').hidden = mode !== 'free';
  for (const id of ['block', 'feedback', 'seed', 'start', 'challenge-mode', 'free-mode', 'play-replay', 'scrubber']) {
    $(id).disabled = playing();
  }
  $('open').disabled = phase !== 'running';
  $('close').disabled = phase !== 'running';
  $('hold').hidden = !playing();
  $('pause').hidden = !playing();
  $('pause').textContent = phase === 'paused' ? 'Resume' : 'Pause';
  $('start').textContent = phase === 'done' ? (mode === 'challenge' ? 'Retry stage' : 'Retry trial')
    : mode === 'challenge' ? 'Start stage' : 'Start trial';
  $('next-stage').hidden = mode !== 'challenge' || playing() ||
    !stageResult(stageIndex) || stageIndex >= challenge.length - 1;
  for (const [index, button] of stageButtons.entries()) {
    const completed = stageResult(index);
    button.disabled = playing() || (index > 0 && !stageResult(index - 1));
    if (stageIndex === index) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
    button.querySelector('.stage-result').textContent = completed ? resultNames[completed.status] : '';
  }
  const completedChallenge = stageIndex === challenge.length - 1 && stageResult(stageIndex) && !playing();
  const hint = completedChallenge ? 'Challenge complete. Review the comparison or retry any stage.'
    : challenge[stageIndex].hint;
  if ($('stage-hint').textContent !== hint) $('stage-hint').textContent = hint;
}

function draw(state, showForce) {
  const { position, status, steps, observedForce, decodedCommand } = state;
  gripper.style.setProperty('--spread', (104 - 58 * position) + 'px');
  object.style.setProperty('--compression', String(1 - 0.16 * position));
  object.classList.toggle('broken', status === 'broken');
  object.classList.toggle('gripped', status === 'success');
  $('timer').textContent = (duration - steps * STEP_SECONDS).toFixed(1) + ' s';
  $('position').textContent = Math.round(position * 100) + '%';
  $('command').textContent = decodedCommand.toFixed(2);
  $('force').textContent = showForce ? observedForce.toFixed(2) : 'Hidden';
  $('force-feedback').hidden = !showForce;
  if (showForce) {
    const bounds = Math.min(observedForce, BREAK_FORCE);
    $('force-scale').setAttribute('aria-valuenow', bounds.toFixed(3));
    $('force-pointer').style.left = (100 * bounds / BREAK_FORCE) + '%';
    const cue = observedForce < TARGET.min ? 'Close a little'
      : observedForce > TARGET.max ? 'Open slightly'
      : settings?.feedback === 'delayed' ? 'Cue in range · hold' : 'In range · hold';
    $('force-cue').textContent = cue;
    $('force-cue').classList.toggle('in-range', observedForce >= TARGET.min && observedForce <= TARGET.max);
    const held = Math.min(observedHold, HOLD_STEPS) * STEP_SECONDS;
    $('hold-progress').value = held;
    $('hold-time').textContent = held.toFixed(1) + ' / ' + holdSeconds + ' s';
  }
}

function showReady() {
  phase = 'ready';
  const block = mode === 'challenge' ? challenge[stageIndex].block : $('block').value;
  $('object-label').textContent = blockName(block) + ' object';
  object.classList.toggle('stiff', block === 'transfer');
  draw({ position: 0.05, steps: 0, observedForce: 0, decodedCommand: 0, status: 'ready' }, false);
  $('trial-status').textContent = 'Hold the object within the target force band for ' + holdSeconds + ' seconds.';
  updateControls();
}

function readIntent() {
  const held = [...pointers.values()];
  const close = keys.has('ArrowUp') || held.includes(1);
  const open = keys.has('ArrowDown') || held.includes(-1);
  const intent = Number(close) - Number(open) || nudge;
  $('open').dataset.active = String(intent < 0);
  $('close').dataset.active = String(intent > 0);
  nudge = 0;
  return intent;
}

function clearInput() {
  keys.clear();
  pointers.clear();
  nudge = 0;
  readIntent();
}

function appendResult(entry) {
  const row = $('log').insertRow(0);
  const values = [
    blockName(entry.block), entry.seed, feedbackName(entry.feedback),
    resultNames[entry.status], entry.seconds + ' s', entry.peakForce
  ];
  for (const value of values) row.insertCell().textContent = value;
  $('history').hidden = false;
}

function updateComparison() {
  const outcomes = $('comparison-outcomes');
  outcomes.replaceChildren();
  $('comparison').hidden = !challenge.slice(1).some((_, index) => stageResult(index + 1));
  for (let index = 1; index < challenge.length; index++) {
    const entry = stageResult(index);
    const group = document.createElement('div');
    const label = document.createElement('dt');
    label.textContent = feedbackName(challenge[index].feedback);
    const value = document.createElement('dd');
    value.textContent = entry ? resultNames[entry.status] + ' · ' + entry.seconds + ' s' : 'Ready to try';
    group.append(label, value);
    outcomes.append(group);
  }
}

function paintReplay() {
  if (!lastReplay) return;
  const step = $('scrubber').valueAsNumber;
  const [force, cue] = lastReplay.samples[step];
  const delayed = lastReplay.entry.feedback === 'delayed';
  $('sample-readout').textContent = (step * STEP_SECONDS).toFixed(2) +
    ' s · force ' + force.toFixed(3) + (delayed ? ' · delayed cue ' + cue.toFixed(3) : '');
  drawReplay($('force-plot'), lastReplay, step);
}

function pauseReplay() {
  clearInterval(replayTimer);
  replayTimer = null;
  $('play-replay').textContent = 'Play replay';
}

function showReplay() {
  if (!lastReplay) return;
  const entry = lastReplay.entry;
  const details = entry.status === 'success' ? 'The grip stayed in range for ' + holdSeconds + ' seconds.'
    : entry.status === 'broken' ? 'The force crossed the break threshold of ' + BREAK_FORCE.toFixed(2) + '.'
    : Number(entry.timeInRange) > 0 ? 'The grip entered the target band, but never stayed there for ' + holdSeconds + ' seconds.'
    : 'The grip stayed outside the target band throughout the trial.';
  $('debrief').textContent = blockName(entry.block) + ' · ' + feedbackName(entry.feedback) + '. ' + details;
  $('replay').hidden = false;
  $('delayed-legend').hidden = entry.feedback !== 'delayed';
  $('scrubber').max = lastReplay.samples.length - 1;
  $('scrubber').value = $('scrubber').max;
  paintReplay();
}

function finish() {
  clearInterval(timer);
  timer = null;
  clearInput();
  const { status, peakForce, steps, timeInRange } = trial;
  const entry = {
    ...settings, status, finishedAt: Date.now(),
    seconds: (steps * STEP_SECONDS).toFixed(2),
    timeInRange: (timeInRange * STEP_SECONDS).toFixed(2),
    peakForce: peakForce.toFixed(4)
  };
  results.push(entry);
  lastReplay = { entry, samples };
  const trialId = crypto.randomUUID?.() ?? entry.finishedAt + '-' + Math.random();
  store(trialPrefix + trialId, JSON.stringify(entry));
  store(storagePrefix + 'replay', JSON.stringify(lastReplay));
  phase = 'done';
  appendResult(entry);
  showReplay();
  updateComparison();
  $('trial-status').textContent = resultNames[status] + '. Peak force ' + peakForce.toFixed(2) + '. Replay below.';
  updateControls();
}

function tick() {
  trial = stepTrial(trial, readIntent());
  samples.push([trial.force, trial.observedForce]);
  const cue = trial.observedForce;
  observedHold = cue >= TARGET.min && cue <= TARGET.max ? observedHold + 1 : 0;
  draw(trial, settings.feedback !== 'position');
  if (trial.status !== 'running') finish();
}

function begin() {
  phase = 'running';
  $('trial-status').textContent = {
    position: 'Position only. The replay reveals force afterward.',
    force: 'Live force. Ease off once the force enters the band.',
    delayed: 'Force cue delayed by 480 ms. Wait for the cue after a correction.'
  }[settings.feedback];
  updateControls();
  timer = setInterval(tick, STEP_SECONDS * 1000);
}

function start() {
  if (playing() || (mode === 'free' && !$('seed').reportValidity())) return;
  pauseReplay();
  if (mode === 'challenge') {
    const { block, feedback, seed } = challenge[stageIndex];
    settings = { block, feedback, seed, stage: stageIndex };
  } else {
    settings = { block: $('block').value, feedback: $('feedback').value, seed: $('seed').valueAsNumber };
  }
  trial = createTrial({ ...settings, decoder });
  samples = [[trial.force, trial.observedForce]];
  observedHold = 0;
  draw(trial, settings.feedback !== 'position');
  begin();
  if (window.matchMedia('(max-width: 680px)').matches) {
    document.querySelector('.instrument').scrollIntoView({ block: 'start' });
  }
}

function pause() {
  if (phase !== 'running') return;
  clearInterval(timer);
  timer = null;
  clearInput();
  phase = 'paused';
  $('trial-status').textContent = 'Paused. Resume when you are ready.';
  updateControls();
}

function selectStage(index) {
  if (playing()) return;
  stageIndex = index;
  showReady();
}

for (const [index, stage] of challenge.entries()) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  const number = document.createElement('span');
  const label = document.createElement('span');
  const result = document.createElement('span');
  button.type = 'button';
  number.textContent = index + 1;
  number.className = 'stage-number';
  number.setAttribute('aria-hidden', 'true');
  label.textContent = stage.name;
  result.className = 'stage-result';
  button.append(number, label, result);
  button.addEventListener('click', () => selectStage(index));
  item.append(button);
  $('stages').append(item);
  stageButtons.push(button);
}

for (const key of ['challenge', 'free']) {
  $(key + '-mode').addEventListener('click', () => {
    if (mode === key || playing()) return;
    mode = key;
    store(storagePrefix + 'mode', mode);
    showReady();
  });
}
$('next-stage').addEventListener('click', () => {
  selectStage(stageIndex + 1);
  $('start').focus();
});

for (const [id, intent] of [['open', -1], ['close', 1]]) {
  const button = $(id);
  button.addEventListener('pointerdown', event => {
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, intent);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(name, event => pointers.delete(event.pointerId));
  }
  button.addEventListener('click', event => {
    if (event.detail === 0 && phase === 'running') nudge = intent;
  });
}
document.addEventListener('keydown', event => {
  if (phase === 'running' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault();
    keys.add(event.key);
  }
});
document.addEventListener('keyup', event => keys.delete(event.key));
window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
$('pause').addEventListener('click', () => phase === 'paused' ? begin() : pause());
$('start').addEventListener('click', start);
$('block').addEventListener('change', showReady);
$('feedback').addEventListener('change', showReady);

$('scrubber').addEventListener('input', () => {
  pauseReplay();
  paintReplay();
});
$('play-replay').addEventListener('click', () => {
  if (replayTimer !== null) return pauseReplay();
  if ($('scrubber').value === $('scrubber').max) $('scrubber').value = 0;
  paintReplay();
  $('play-replay').textContent = 'Pause replay';
  replayTimer = setInterval(() => {
    $('scrubber').stepUp();
    paintReplay();
    if ($('scrubber').value === $('scrubber').max) pauseReplay();
  }, STEP_SECONDS * 1000);
});
new ResizeObserver(paintReplay).observe($('force-plot'));

$('export').addEventListener('click', () => {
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
for (const entry of results) appendResult(entry);
showReplay();
updateComparison();
showReady();
