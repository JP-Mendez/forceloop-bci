import { evaluateDataset, integrateVelocity } from './implant-model.mjs';

const $ = id => document.getElementById(id);
const canvas = $('reach-plot');
const frame = $('reach-frame');
const modes = {
  all: 'Each recorded unit contributes through its fitted weights.',
  top: 'Keeps the 16 largest weight vectors. Other counts take their training means.',
  baseline: 'Uses the average velocity from training for every window.'
};
let dataset;
let evaluations;
let timer = null;

function stopPlayback() {
  clearInterval(timer);
  timer = null;
  $('play-reach').textContent = 'Play reach';
}

function drawReach(actual, decoded, point, limit) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(pixelRatio, pixelRatio);
  ctx.font = '12px system-ui, sans-serif';
  const colors = getComputedStyle(canvas);
  const scale = Math.min(width - 44, height - 40) / (2 * limit);
  const toPixel = ([x, y]) => [width / 2 + x * scale, height / 2 - y * scale];
  const [centerX, centerY] = toPixel([0, 0]);

  ctx.strokeStyle = colors.getPropertyValue('--border');
  ctx.beginPath();
  ctx.moveTo(12, centerY);
  ctx.lineTo(width - 12, centerY);
  ctx.moveTo(centerX, 12);
  ctx.lineTo(centerX, height - 12);
  ctx.stroke();
  ctx.fillStyle = colors.getPropertyValue('--text-muted');
  ctx.fillText('x', width - 13, centerY - 7);
  ctx.fillText('y', centerX + 7, 17);
  const scaleLength = width < 400 ? 0.025 : 0.05;
  ctx.strokeStyle = colors.getPropertyValue('--text-muted');
  ctx.beginPath();
  ctx.moveTo(17, height - 25);
  ctx.lineTo(17 + scaleLength * scale, height - 25);
  ctx.stroke();
  ctx.fillText((100 * scaleLength) + ' cm', 17, height - 9);

  function trace(points, token, dash) {
    const color = colors.getPropertyValue(token).trim();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    function path(end) {
      ctx.beginPath();
      ctx.moveTo(...toPixel(points[0]));
      for (let index = 1; index <= end; index++) ctx.lineTo(...toPixel(points[index]));
      ctx.stroke();
    }
    ctx.globalAlpha = 0.25;
    path(points.length - 1);
    ctx.globalAlpha = 1;
    path(point);
    ctx.beginPath();
    ctx.arc(...toPixel(points[point]), 4, 0, 2 * Math.PI);
    ctx.fill();
  }
  trace(actual, '--accent', []);
  trace(decoded, '--plot-delayed', [5, 4]);
}

function renderFrame() {
  if (!dataset) return;
  const index = Number($('trial-select').value);
  const mode = $('decoder-inputs').value;
  const evaluated = evaluations[mode];
  const reach = evaluated.trials[index];
  const step = frame.valueAsNumber;
  const actual = reach.velocity[step];
  const prediction = reach.prediction[step];
  const unit = Number($('unit-select').value);
  const time = Math.round((step + 1) * dataset.binSeconds * 1000);
  $('frame-time').textContent = time + ' ms since movement onset';
  $('actual-velocity').textContent = actual.map(value => value.toFixed(3)).join(', ') + ' m/s';
  $('decoded-velocity').textContent = prediction.map(value => value.toFixed(3)).join(', ') + ' m/s';
  $('frame-error').textContent = Math.hypot(actual[0] - prediction[0], actual[1] - prediction[1]).toFixed(3) + ' m/s';
  const modeled = mode === 'all' || (mode === 'top' && dataset.model.topUnits.includes(unit));
  const spikeCount = reach.counts[step][unit];
  $('unit-reading').textContent = spikeCount + (spikeCount === 1 ? ' spike' : ' spikes') +
    ' in this bin · ' + (modeled ? 'included in the estimate' : 'at training mean in the estimate');
  canvas.setAttribute('aria-label', 'Reach ' + reach.id + ' at ' + time + ' milliseconds. Recorded velocity ' +
    $('actual-velocity').textContent + '. Decoded velocity ' + $('decoded-velocity').textContent + '.');
  drawReach(reach.recordedPath, reach.decodedPath, step + 1, reach.limit);
}

function renderScores() {
  const mode = $('decoder-inputs').value;
  const scores = evaluations[mode];
  const baseline = evaluations.baseline;
  $('decoder-input-note').textContent = modes[mode];
  $('heldout-r2').textContent = scores.r2.toFixed(4);
  $('heldout-error').textContent = scores.rmse.toFixed(3) + ' m/s';
  $('reach-score').textContent = 'Training-mean baseline RMSE: ' + baseline.rmse.toFixed(3) + ' m/s.';
}

function addOption(select, value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  select.append(option);
}

function init(artifact) {
  dataset = artifact;
  evaluations = Object.fromEntries(Object.keys(modes).map(mode => [mode, evaluateDataset(dataset, mode)]));
  dataset.trials.forEach(({ id, velocity }, index) => {
    addOption($('trial-select'), index, 'Reach ' + id);
    const recordedPath = integrateVelocity(velocity, dataset.binSeconds);
    const reaches = Object.values(evaluations).map(evaluation => evaluation.trials[index]);
    const limits = recordedPath.flat().map(Math.abs);
    for (const reach of reaches) {
      reach.recordedPath = recordedPath;
      reach.decodedPath = integrateVelocity(reach.prediction, dataset.binSeconds);
      limits.push(...reach.decodedPath.flat().map(Math.abs));
    }
    const limit = Math.max(0.05, ...limits) * 1.08;
    for (const reach of reaches) reach.limit = limit;
  });
  dataset.unitIds.forEach((id, index) => addOption($('unit-select'), index, 'Unit ' + id));
  $('unit-select').value = dataset.model.topUnits[0];
  $('data-summary').textContent = [
    'MC_Maze_Small', 'macaque motor and premotor cortex',
    dataset.unitIds.length + ' units', dataset.trainingIds.length + ' training reaches',
    dataset.trials.length + ' held-out reaches'
  ].join(' · ');
  frame.max = dataset.windowCount - 1;
  frame.value = frame.max;
  $('load-status').hidden = true;
  $('implant-lab').hidden = false;
  renderScores();
  renderFrame();
}

async function loadDataset() {
  try {
    const response = await fetch(new URL('../data/mc-maze-small.json', import.meta.url));
    if (!response.ok) throw new Error('Data request returned HTTP ' + response.status);
    init(await response.json());
  } catch (error) {
    console.error('Implant data could not be loaded.', error);
    $('load-status').textContent = 'The recording excerpt could not load. Refresh to try again.';
  }
}

$('play-reach').addEventListener('click', () => {
  if (timer !== null) return stopPlayback();
  if (frame.value === frame.max) frame.value = 0;
  renderFrame();
  $('play-reach').textContent = 'Pause reach';
  timer = setInterval(() => {
    frame.stepUp();
    renderFrame();
    if (frame.value === frame.max) stopPlayback();
  }, dataset.binSeconds * 1000 * 3);
});
frame.addEventListener('input', () => {
  stopPlayback();
  renderFrame();
});
$('trial-select').addEventListener('change', () => {
  stopPlayback();
  frame.value = frame.max;
  renderFrame();
});
$('decoder-inputs').addEventListener('change', () => {
  renderScores();
  renderFrame();
});
$('unit-select').addEventListener('change', renderFrame);
new ResizeObserver(renderFrame).observe(canvas);
loadDataset();
