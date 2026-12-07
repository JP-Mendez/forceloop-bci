import { BREAK_FORCE, STEP_SECONDS, TARGET } from './simulation.mjs';

export function drawReplay(canvas, replay, selectedStep) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  ctx.font = '12px system-ui, sans-serif';

  const field = getComputedStyle(canvas);
  const color = token => field.getPropertyValue(token).trim();
  const left = 42;
  const right = width - 18;
  const top = 15;
  const bottom = height - 27;
  const steps = replay.samples.length - 1;
  const ceiling = Math.max(0.8, ...replay.samples.map(([force]) => force));
  const x = step => left + step / Math.max(steps, 1) * (right - left);
  const y = force => bottom - force / ceiling * (bottom - top);

  ctx.fillStyle = color('--plot-band');
  ctx.fillRect(left, y(TARGET.max), right - left, y(TARGET.min) - y(TARGET.max));
  ctx.strokeStyle = color('--border');
  for (const force of [0, 0.2, 0.4, 0.6]) {
    ctx.beginPath();
    ctx.moveTo(left, y(force));
    ctx.lineTo(right, y(force));
    ctx.stroke();
    ctx.fillStyle = color('--text-muted');
    ctx.textAlign = 'right';
    ctx.fillText(force.toFixed(1), left - 8, y(force) + 4);
  }

  ctx.strokeStyle = color('--plot-break');
  ctx.setLineDash([2, 4]);
  ctx.beginPath();
  ctx.moveTo(left, y(BREAK_FORCE));
  ctx.lineTo(right, y(BREAK_FORCE));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color('--text-muted');
  ctx.fillText('0.72', left - 8, y(BREAK_FORCE) + 4);

  const ticks = width < 420 ? 2 : 4;
  for (let i = 0; i <= ticks; i++) {
    const step = steps * i / ticks;
    ctx.textAlign = i === 0 ? 'left' : i === ticks ? 'right' : 'center';
    ctx.fillText((step * STEP_SECONDS).toFixed(1) + ' s', x(step), height - 8);
  }

  function trace(column, colorToken, dash) {
    ctx.strokeStyle = color(colorToken);
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    replay.samples.forEach((sample, step) => {
      if (step === 0) ctx.moveTo(x(step), y(sample[column]));
      else ctx.lineTo(x(step), y(sample[column]));
    });
    ctx.stroke();
  }

  if (replay.entry.feedback === 'delayed') trace(1, '--plot-delayed', [4, 3]);
  trace(0, '--accent', []);

  ctx.strokeStyle = color('--text-muted');
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x(selectedStep), top);
  ctx.lineTo(x(selectedStep), bottom);
  ctx.stroke();
  ctx.fillStyle = color('--accent');
  ctx.beginPath();
  ctx.arc(x(selectedStep), y(replay.samples[selectedStep][0]), 4, 0, 2 * Math.PI);
  ctx.fill();
}
