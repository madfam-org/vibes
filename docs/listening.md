# Listening to a sound hyperobject

Play a sound from the [collection](https://vibes-lab.madfam.io/) or open its
graph. The list and the graph start with the same native model. Musical
performance and instrument bank playback belong to [Nuit One](https://nuit.one).
Vibes gives short, single previews.

## What you hear

| Control | Input | When you change frequency |
| --- | --- | --- |
| Graph | The fitted graph alone | Speed, pitch and duration change together. |
| Original | The separately credited CC0 interval | Stays at the recorded speed. |
| Modal probe | The graph’s compact fixed-frequency response | Each mode follows the drive, gain and estimated decay. |
| Source mix | The recording and the graph’s modal bands | Speed and pitch change together. Source texture controls the remaining energy. |

### Hear what each layer contributes

Play **Graph** at the reference drive. Move one slider to 0%, leave the
other two at 100% and play again. Choose **Reset inputs** to restore the
published sound. All three experiments work without the comparison pack.

| Study | Slider | Listen for |
| --- | --- | --- |
| [Raindrop 351623](https://vibes-lab.madfam.io/#fsd-raindrop-351623) | Fast detail | The quick change in pitch and tone around the impact. |
| [Fire 125325](https://vibes-lab.madfam.io/#fsd-fire-125325) | Attacks | The short bursts within the crackle. |
| [Purr 262308](https://vibes-lab.madfam.io/#fsd-purr-262308) | Noise bands | The texture above the low pulses. |

Try **Fast detail** and **Attacks** separately on the
[cymbal crash](https://vibes-lab.madfam.io/#vsco-crash-mf-a-32bdfa9).
Compare the initial strike and the decay. Open **Compare methods** to
hear the **Modal probe**. The modal plots and table describe that base
response. For a comparison with the recording, reset the inputs and
choose **Original** when available.

## Independent graph synthesis

The 1,127 fitted graphs use 12 connected nodes. The six-node modal branch
still supplies the resonator and attack. Two oscillator banks describe
sustained tones and fast details. Short bursts capture transients. Seeded
noise across 48 bands supplies texture. A shared level contour preserves
changes in loudness. These meet in the final synthesis node. For stereo,
each oscillator has an amplitude and phase per channel. Noise bands
include left/right coherence. See the [fit](../projects/docs/importer/README.md)
and [control layout](https://github.com/madfam-org/hyperobjects-spec/blob/main/docs/SOUND_COMPLEXES.md).

The [worker](../web/listen-worker.js) passes only nodes, connections, rate,
frequency ratio and layer settings to the [renderer](../web/native.js).
There is no recording decoder in the graph branch. The original signal
is never used as a fallback. Once the selected graph and renderer have
loaded, audition and graph WAV export can run with the network disconnected.

### Take the graph offline

Choose **Save offline player** in a study. The browser adds the
edited graph and current drive to the [player](../web/player.js) locally.
Open the downloaded HTML file in a browser. **Play graph** synthesizes the
sound from its nodes. **Save graph** extracts the independent definition
at its reference frequency. **Open graph** reads another graph
from disk, up to 2 MB. It never uploads the file. The player includes
the same transform, resampling and synthesis code as the lab. The download
contains the readable source, local fonts and notices. Its content policy
blocks network access. A saved player remembers the frequency and vibrating
length of a plucked string. Opening a raw graph uses its own reference or
the lab defaults of 220 Hz for a tine or pluck and 650 mm for a string.

Open **Adjust the sound** to change the drive and, on a fitted graph,
the three layer levels. Each slider starts at 100% of the value in the
file. Saving a second edit keeps the previous trim and applies the new
one to it. **Reset to file settings** restores the drive and levels from the opened file.
**Save WAV** renders the current settings. The [local command](../README.md#hear-the-graph-and-compare-it-with-the-original)
can also put multiple graphs into a single HTML player.

A disabled slider shows why it cannot change the sound. **No events**
means that the graph stores no separate attack bursts. The onset is
still present in the other layers. **At −96 dB** means the saved file
already uses the minimum gain. Open the original graph to restore it.

### Follow a sound into its graph

In **Signal graph**, select one of the five time-varying nodes and open
**Read stored values**. In a downloaded player, open **Inspect stored
layer values** and choose a layer. The cursor works before playback.
Move it with the arrow keys or drag it. When you change layers, the
cursor moves to the closest available frame. The attacks layer skips
times without a stored event.

Both oscillator banks and the attacks show frequency, level and phase.
The noise table gives 48 frequency ranges, their levels and, in stereo,
their left/right coherence. The contour shows sample ranges and target
RMS. A frame time marks its center. Some windows start before the sound
or end after it. Values describe the stored controls at the reference
drive, before applying the sliders. To see how the combined signal
changes, play it and open **Inspect preview frequencies over time** in
the lab.

### Levels and export

Each fitted graph renders at 44,100 Hz. The shared resampler converts to the
device rate. **Save graph WAV** exports the current preview as 24-bit PCM.
The file carries RIFF INFO tags with the graph identity, render settings,
calibration credit and source frame interval. A common monitor gain keeps
channel balance intact after layer changes.
**Save graph** writes the independent controls with any layer trims, bounded
at −96 dB, at the graph's reference frequency. The drive belongs to
**Save response**. A reference is the lowest retained modal peak and can
differ from the perceived pitch. A fitted model approximates one interval.
Its generated noise, shortened transients and quantized controls limit
fidelity. It cannot recover the exact samples or predict every vibration
of an object.

## Optional source comparison

The browser requests media only for **Original**, **Source mix** and
**Save original WAV**. Source mix follows these steps.

1. The browser requests the excerpt on first comparison. It checks the SHA-256
   of the WAV and reads the signed PCM at the source rate, channel by channel.
   The current pack uses 44.1 kHz mono or stereo and 16 or 24 bits per sample.
   It checks the PCM limits and sets aside any substantial steady offset.
2. A worker computes a short-time Fourier transform on each channel with a
   4,096-sample periodic Hann window and a 1,024-sample hop. Overlapping
   zero-padded frames include both ends of the excerpt.
3. Each graph mode defines a soft passband at its reference frequency. Its
   width is the largest of 1.5 bins, 1.2% of the mode frequency, or
   `ln(1000) / (π × T60)` Hz. At a distance of `d` widths from the center,
   the weight is `1 / (1 + d⁴)`. The maximum weight across modes forms a
   single mask. It selects energy near the modeled resonances and avoids
   counting overlapping bands twice.
4. The mask and its complement partition the complex spectrum into two
   signals. Both retain phase. Inverse transforms and weighted overlap-add
   reconstruct the resonance and texture signals. Four overlapping squared
   Hann windows sum to 1.5. The worker corrects for that gain.
5. **Source mix** sums the first signal and the chosen fraction of the second.
   At 100% these contributions and the separate offset reconstruct the
   source samples. This uses information from the recording. It does not
   establish that the reduced modal graph predicts the waveform.

Both Graph and Source mix use the ratio of the drive to the graph’s reference frequency.
A windowed-sinc resampler lowers its cutoff before downsampling. It uses a
Blackman–Harris window and exact fractional positions for common device
rates. Outside ¼× to 4×, use **Modal probe**. A slowed preview exceeding
four seconds retains the strongest 10 ms interval. Accelerating a sound can
remove upper frequencies to avoid aliasing.

## What changes during playback

**Original** bypasses the decomposition and tuning. Both source comparisons use
the same monitoring rules.

- A constant shift away from zero can use up playback headroom. For each
  channel the lab checks that the absolute mean exceeds 10% of the RMS and
  that the means of all eight equal time intervals have the same sign.
  When both conditions hold, it removes the channel mean for listening.
  This leaves the changing part of the waveform intact. Try
  [Fire 135676](https://vibes-lab.madfam.io/#fsd-fire-135676).
- Three or more consecutive samples at the same positive or negative PCM
  limit in a channel trigger a possible clipping note. The number shown is
  the longest run in the excerpt. This is a warning sign. It cannot prove
  distortion or tell us what the peaks originally sounded like. The lab
  leaves those peaks as recorded.

The two source comparisons share a gain derived from the centered source, with a
further reduction if necessary to keep
the peak at or below 0.125 and RMS at or below 0.025. A short taper at
each edge limits clicks. The same gain applies to both channels.
**Save original WAV** skips those monitoring adjustments and preserves every
selected integer sample.

## Original studies

The 32 hand-authored studies have no reference audio. Their renderer adds
a continuous drive to sustained sounds, small shared pitch fluctuations
for breath and bowed tones, brief contact noise for impacts, and delayed
arrivals for droplets and rumbling sounds. The same inputs always produce
the same preview. These are design choices inspired by the excitation.
The lab makes no measurement claim about an actual string, body or voice.

## Read the graph before playing it

Select **Steady tones** in the signal graph and expand **Read stored
values**. The slider steps through overlapping analysis frames. A tone
has one frequency and a level and phase for each channel. Its contribution
also depends on the resonator, neighboring frames, layer edits and level
contour. A stored level in dB describes a model coefficient. It says
nothing about sound pressure at the listener.

Move to **Fast detail** or **Attacks** to compare shorter time scales.
The cursor follows the nearest frame center. Attacks skip empty frames.
Some windows overlap the start or end, so their centers can lie just
outside the interval. **Noise bands** reports frequency ranges and levels
for 48 bands. For stereo, a coefficient from −1 to 1 describes how much
the channels oppose or follow each other. **Dynamics** shows the shared
level and the RMS target after applying the attack ramp.

These values come directly from the graph at its reference drive. The
cursor and layer selection never request media or trigger playback.

## Read the inspector

After a preview, open **Inspect preview frequencies over time**. The
inspector analyzes the rendered buffer before device output. A logarithmic
frequency scale covers 20 Hz through 20 kHz, capped at half the device
sample rate. The darkest purple denotes the strongest energy in this
preview. White covers energy at least 72 dB below it. Compare absolute
levels using the numeric RMS readout.

Tap the plot or move the time slider with the arrow keys. Each position
reports the strongest in-band FFT bin and the level in the corresponding
4,096-sample window. Opposite-phase stereo signals stay visible because
the inspector sums power across channels. The bin center is an estimate
with the displayed frequency spacing. The slider only moves the analysis
cursor.

## Fidelity of the fitted graphs

Open **How close is the graph to the recording?** to see the result for
one [study](https://vibes-lab.madfam.io/#fsd-bark-100032). This reads
[saved measurements](https://vibes-lab.madfam.io/api/v1/fidelity?slug=fsd-bark-100032)
without playing or requesting audio. The report describes the published
graph. Moving a slider changes the preview and leaves this report alone.

We measured the same 1,127 intervals used for calibration. The two
renderers received the graph controls or the old modal response, with
no recording location or samples. Only after both renders finished did
the scoring process read the verified CC0 interval. Each graph was
rendered at its reference frequency with default layer gains.

| Family | Intervals | Modal spectral error | Graph spectral error |
| --- | ---: | ---: | ---: |
| Instruments | 500 | 0.7005 | 0.0160 |
| Nature | 250 | 1.0923 | 0.0250 |
| Animals | 250 | 1.1297 | 0.0218 |
| Voices | 127 | 1.1854 | 0.0236 |
| All | 1,127 | 0.9373 | 0.0202 |

For each method, align the starts and use the reference duration and
channel count. The mono modal response may need duplication, zero padding
or trimming. Native graphs must match both dimensions exactly. Apply the
lab's steady offset correction and edge tapers to the reference. Normalize
each signal to unit energy with one gain for both channels. For each of
three periodic Hann windows (256, 1,024 and 4,096 samples, 75% overlap),
divide the norm of the difference in STFT magnitudes by the norm of the
reference magnitudes. Average the three ratios, then average across
intervals with equal weight. Zero means equal magnitudes. Errors may
exceed one.

We also compare how energy is distributed in time and frequency.

- **Band level error** averages absolute level differences in 64 triangular
  mel bands from 20 Hz to 20 kHz. Weight each frame and band by the
  reference magnitude. Use a floor 60 dB below the largest reference
  magnitude when taking the logarithm.
- **Energy timing** is the area between the cumulative fractions of energy
  in the two signals, expressed in milliseconds. Moving an entire sound
  10 ms later without trimming it gives 10 ms. The CSV also reports the
  absolute difference in the times at which each sound first reaches
  10% of its energy.
- **High frequencies** compare the share of power from 8 to 20 kHz in
  the 4,096-sample analysis, pooled across frames and channels. We use a
  floor of −80 dB relative to total power. A negative delta means the
  graph carries less energy in that range than the recording. A few dB
  can represent a very small difference when both shares are low.
- **Offset** describes how far the recording sits from zero after the
  lab's usual monitoring adjustments. Divide the RMS of its channel
  means by the RMS of all samples. The lab shows a note at 5% or more.
  The CSV also gives a second spectral comparison for every model.
  After alignment, subtract each signal's own channel means, normalize
  again and repeat the three-window calculation. This leaves playback,
  the table and the model selection criteria unchanged.

All 1,127 fitted graphs reduced spectral error relative to the modal
probe. The mean fell by 97.8%. The median graph error was 0.0175
and the 95th percentile was 0.0478. Across the collection, weighted
absolute level differences in the 64 mel bands fell from
12.88 to 0.10 dB. For the 500 stereo intervals, the mean absolute error
in interchannel cosine similarity fell from 0.5183 to 0.0003.

We refitted 913 studies at version 0.2.2. The other 214 keep their
0.2.1 graphs. Across all 1,127 studies, mean spectral error fell from
0.0335 on the first phase-refined release to 0.0202. The median shift in
energy was 0.134 ms. For the 1,040 recordings with an 8–20 kHz power share
of at least −60 dB, the median absolute difference in that share
was 0.31 dB.

Mean removal affects some recordings much more than others. In Fire
147252 the offset is 14.8% of the reference RMS. The graph's spectral
error changes from 0.1546 to 0.0339 in that second comparison.
For the cymbal below the same calculation changes the score from
0.0886 to 0.0882.

These numbers measure reconstruction at one drive. They cannot establish
perceptual equivalence or predict a different performance. Listen to
[crackling fire](https://vibes-lab.madfam.io/#fsd-fire-147252) for the
largest remaining spectral error (0.1546) and to
[a cymbal crash](https://vibes-lab.madfam.io/#vsco-crash-mf-a-32bdfa9)
for a difficult stereo transient. The 32 hand-authored studies have no
recorded reference and are excluded from these scores.

## Compare the renderers without recordings

Use the [render audit](../audit_render.cjs) with a saved graph or several
files. It reads each fitted graph, discards `meta` in memory and feeds only
the program to the browser synthesis code and the Python sound pack. It
needs the [local tools](../README.md#run-locally) and no excerpt pack,
geometry, NumPy or running server.

```sh
export PYTHONPATH=vendor/spec/src PYTHON=.venv/bin/python
node audit_render.cjs projects/fsd-bark-100032/sound.graph.json
# Optional full run. This renders every fitted graph twice and can take hours.
node audit_render.cjs --all > render-check.jsonl
```

The full run also verifies the file hashes against the source lock.
Each row gives the graph digest, channel and frame counts, hashes for the
interleaved 24-bit browser samples and the entire Python WAV, and the
largest difference in 24-bit steps. The hashes cover different byte
sequences. The check compares each browser float with its corresponding
Python sample at 44,100 Hz and fails for a difference of one step or more.
This tests renderer agreement. Measuring similarity to the original needs
the separate comparison below.

The `layers` fields count tone controls across overlapping frames, noise
frames and level targets. To estimate each layer's RMS relative to the
full mix, keep the shared contour and channel balance. Render the steady
tones alone. For each other layer, subtract a mix with just that layer
muted from the complete mix. Use the signals before playback gain,
resampling and fades. A ratio of 0.1 means the layer has one tenth of
the full signal's RMS. Layers can reinforce or cancel each other, so
the ratios need not add up to one. `recombination_rms_error` measures
how closely the four signals add back to the full mix, in the same units.

## Reproduce the checks

From a [local checkout](../README.md#run-locally) with Python and Node.js,
run the short offline suite and then both audits with an
[external media pack](../README.md#optional-reference-audio).

```sh
export PYTHONPATH=vendor/spec/src
PYTHON=.venv/bin/python node --test test_preview.cjs test_spectral.cjs test_native.cjs
.venv/bin/python audit_audio.py "$HOME/vibes-excerpts"
# Only the independent comparison audit needs NumPy.
.venv/bin/python -m pip install numpy==1.26.4
.venv/bin/python audit_native.py "$HOME/vibes-excerpts" > graph-comparison.csv
.venv/bin/python check_fidelity.py docs/fidelity.csv graph-comparison.csv
```

The [published measurements](fidelity.csv) cover every recording-based
study. [Compare two audits](../check_fidelity.py) to check the same
source and excerpt identities, durations, channels and modal baselines.
An unchanged graph must repeat its scores within floating point tolerance.
A recalibrated graph must lower spectral and weighted band error while
preserving or improving the waveform and envelope similarities and, for
stereo, the interchannel error. A collection mean can hide regressions,
so the check runs separately for every study.

[The independent comparison](../audit_native.py) runs the browser DSP in a
[separate Node process](../audit_native.cjs). Its CSV includes the graph,
source and excerpt hashes, the metrics above and cosine similarities for
the waveform and 221-sample energy contour. Use
`--slug fsd-bark-100032` for one study. Full runs check exact coverage.

[The source comparison audit](../audit_audio.py) rechecks pack coverage and file digests and resolves each
native graph. For each recorded study it compares all source mix samples
with the original before gain and fades, at the native rate and default
drive. It counts differences of at least half an integer sample step. It
also counts steady offsets and possible clipping and checks the monitored
A/B pair, the effect of changing texture and both channels of stereo
excerpts. For each hand-authored study it checks
repeatability, duration, level and silent edges at 44.1 and 48 kHz. These
checks cover the digital signal path. Speaker response and individual
listening preferences require separate listening tests.

The audio and its metadata follow the [source notices](../NOTICE).
The MIT grant on a graph covers its native definition. The separate WAV
carries the CC0 source credit, the original frame interval and, where
applicable, the CC BY 4.0 attribution for FSD50K curation.
