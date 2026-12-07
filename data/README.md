# Implant data excerpt

Source: Churchland, Mark; Kaufman, Matthew (2022). *MC_Maze_Small: macaque primary motor and dorsal premotor cortex spiking activity during delayed reaching*, version 0.220113.0408. DANDI Archive. [Dataset record](https://dandiarchive.org/dandiset/000140/0.220113.0408) · [DOI](https://doi.org/10.48324/dandi.000140/0.220113.0408).

The derived excerpt in this directory uses the source dataset's [Creative Commons Attribution 4.0 license](https://creativecommons.org/licenses/by/4.0/). The project's MIT license applies to its code. The excerpt stores spike counts per 50 ms window for the 107 held-in units, mean hand velocity in m/s, a fitted linear decoder, and the source identifiers for the displayed reaches. It uses existing sorted spike events; no raw voltage is included. Hand velocity was derived from separately tracked hand positions by the dataset authors. ForceLoop applies the NWB unit conversion and bins those velocity samples alongside the spikes.

## Reproduce the excerpt

The exact labeled asset is `sub-Jenkins/sub-Jenkins_ses-small_desc-train_behavior+ecephys.nwb` (29,207,528 bytes). The preparation script checks its SHA-256. Run the following with Python 3.11 or later:

```sh
curl -fL 'https://api.dandiarchive.org/api/assets/7821971e-c6a4-4568-8773-1bfa205c13f8/download/' -o mc-maze-small.nwb
python3 -m pip install numpy==2.3.5 h5py==3.16.0
python3 analysis/prepare_implant.py mc-maze-small.nwb
node --test
```

Reaches use the archive's labeled split: 75 `train` for fitting and 25 `val` for evaluation. The separate archive test asset is outside this demo. Within each reach the script takes the first 800 ms after the annotated movement onset, with 16 nonoverlapping windows of 50 ms. Windows from a reach never cross the train/evaluation split. Using annotated movement onset makes this an offline study of the movement, with a known start time. The browser paths integrate the resulting velocity vectors from a shared origin.

Training means, standard deviations, and velocity intercept come from the 75 training reaches. Each standardized spike count is multiplied by its fitted two-axis weight, then the weighted terms are summed with the intercept. The ridge penalty is fixed at 20. The 16-unit option keeps the 16 largest fitted two-axis weight vectors by Euclidean norm and replaces omitted counts with their training means. “Training-mean baseline” predicts the training mean velocity every time.

For any condition, the browser recomputes the predictions from the supplied counts and weights. Velocity RMSE is `sqrt(mean((vx − vx_pred)^2 + (vy − vy_pred)^2))`; R² uses the held-out mean for each axis in its denominator. RMSE gives more weight to large errors than mean Euclidean error, which is also included in the artifact for inspection.
