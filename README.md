# ForceLoop

ForceLoop is a browser simulator for one question in neuroprosthetics. **Can force feedback help a gripper handle an unfamiliar object, and what happens if the feedback arrives late?**

[Open the simulator](https://jp-mendez.github.io/forceloop-bci/)

## Decode real implant data

The [Implant data lab](https://jp-mendez.github.io/forceloop-bci/implant.html) decodes hand velocity from open intracortical recordings of a macaque reaching task. Follow the recorded and estimated paths side by side, inspect how many spikes a unit fired in the selected window, or limit the fitted decoder to its 16 highest-weight units. The browser runs the frozen ridge model on real binned spike counts.

The lab uses 107 units from DANDI MC_Maze_Small. The model fits 75 complete reaches and is evaluated on 25 separate reaches from the archive's labeled validation split.

| Inputs used at evaluation | Velocity R² | Velocity RMSE |
| --- | ---: | ---: |
| All 107 units | 0.1682 | 0.3364 m/s |
| 16 largest fitted weight vectors | 0.1979 | 0.3304 m/s |
| Training-mean baseline | −0.0004 | 0.3690 m/s |

These results describe offline decoding in one recording dataset from one macaque. The 16-unit comparison evaluates the same trained model with some inputs set to their training means. See [data provenance, attribution, and reproduction](data/README.md).

## Try it

- **Challenge** starts with a guided grip and then keeps the stiffer object and seed fixed through three stages: position only, immediate force, and force delayed by 480 ms. Any completed attempt advances. You can retry a stage and compare your latest result in each condition.
- **Free lab** lets you choose the object, feedback mode, and seed. Hold ↑ to close and ↓ to open, or use the on-screen buttons. Keep the force between 0.44 and 0.56 for 1.2 seconds.
- After a trial, play or scrub the force trace and see when it entered or left the target band. The delayed stage shows the true force and the cue you saw. Trial summaries and the latest replay survive a reload in the same browser, and the trial summaries can be exported as CSV.

For local use, serve the repository with Python and open [localhost:8000](http://localhost:8000):

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

## From intention to movement

The arrow keys supply a signed movement intention. Two synthetic channels encode it with bounded noise. Ridge regression learns a two-channel linear decoder from 121 labeled synthetic examples. The decoded command moves the gripper. Object stiffness converts grip position into force, and the optional force channel closes the feedback loop. The simulator uses dimensionless force and position; the two synthetic channels are a simplified model of what a decoder receives.

| Concept | Where to look |
| --- | --- |
| Linear algebra and regression | [Synthetic encoder and ridge fit](src/simulation.mjs) |
| Discrete control and signal latency | [Trial update and controller](src/simulation.mjs) |
| Simulation and paired analysis | [CSV generator](src/benchmark.mjs) and [Python summary](analysis/paired_summary.py) |

## Reproduce the benchmark

Requires Node.js 20+ and Python 3.10+. The simulator and analysis use the standard libraries.

```sh
node --test
node src/benchmark.mjs 60 1000 > results.csv
python3 analysis/paired_summary.py results.csv
```

The automated controller adjusts its command based on the error between its force estimate and the target. The position-only condition estimates force using the familiar stiffness. The two force conditions read the simulated sensor, with either immediate or delayed observations. Within each block, all conditions use the same 60 seeds. Each seed fixes the object stiffness, the noise sequence, and the starting position. The decoder and controller gain stay fixed.

| Object | Position only | Immediate force | Force delayed by 480 ms |
| --- | ---: | ---: | ---: |
| Familiar | 60/60 | 60/60 | 60/60 |
| Stiffer / transfer | 9/60 | 60/60 | 21/60 |

Each entry is the number of simulated trials that achieved a stable grip. The familiar block shows a timing difference even when success is identical. The median successful trial took 2.48 s with immediate force and 4.28 s with delayed force. These are deterministic outcomes of this model and fixed controller. The controller that assumes familiar stiffness is sensitive to a change in material, and the delayed controller uses the same gain as the immediate one. The browser challenge uses a fixed order and describes individual attempts. The order allows practice to influence later attempts, so the challenge comparison is descriptive.

## Research context

- Flesher et al. (2021) studied the role of artificial touch in controlling a robotic arm. ForceLoop takes its feedback question from this line of work. [Science](https://doi.org/10.1126/science.abd0380)
- Merel et al. (2016) used simulated closed-loop control to study neuroprosthetic decoding. [PLOS Computational Biology](https://doi.org/10.1371/journal.pcbi.1004948)
- Costello's BCI Simulator is another open project for experimenting with closed-loop cursor control. [BCI Simulator](https://github.com/jtcostello/bcisimulator)

Maintained by Juan Pablo Méndez Cárdenas. Initial implementation developed with assistance from OpenAI Codex. [MIT license](LICENSE)
