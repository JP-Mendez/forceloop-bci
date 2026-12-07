import { fitDecoder, runControllerTrial, STEP_SECONDS } from './simulation.mjs';

const [countArgument = '60', seedArgument = '1000', ...extra] = process.argv.slice(2);
const count = Number(countArgument);
const firstSeed = Number(seedArgument);
if (extra.length || !Number.isSafeInteger(count) || count < 1 || count > 10000 ||
    !Number.isSafeInteger(firstSeed) || firstSeed < 1 || firstSeed + count > 4294967296) {
  console.error('Usage: node src/benchmark.mjs [pairs-per-block: 1-10000] [first-seed]');
  process.exit(1);
}

const decoder = fitDecoder();
console.log('block,seed,feedback,status,seconds,time_in_range,peak_force');
for (const block of ['familiar', 'transfer']) {
  for (let seed = firstSeed; seed < firstSeed + count; seed += 1) {
    for (const feedback of ['position', 'force', 'delayed']) {
      const trial = runControllerTrial({ seed, block, feedback, decoder });
      console.log([
        block, seed, feedback, trial.status,
        (trial.steps * STEP_SECONDS).toFixed(2),
        (trial.timeInRange * STEP_SECONDS).toFixed(2),
        trial.peakForce.toFixed(4)
      ].join(','));
    }
  }
}
