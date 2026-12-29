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

Try [the piccolo](https://vibes-lab.madfam.io/#vsco-piccolo-sustain-g6-9509e21).
Lower **Noise bands** and play **Graph** again. Try the same experiment with
**Attacks** on [a bark](https://vibes-lab.madfam.io/#fsd-bark-100032).
Reset the inputs before comparing the graph with **Original**. Listen for
how quickly the sound starts and how the harmonics change. Then open
**Compare methods** to hear the smaller **Modal probe**. The modal plots
and table describe that base response.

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

We measured the same 1,127 intervals used for calibration. The two
renderers received the graph controls or the old modal response, with
no recording location or samples. Only after both renders finished did
the scoring process read the verified CC0 interval. Each graph was
rendered at its reference frequency with default layer gains.

| Family | Intervals | Modal spectral error | Graph spectral error |
| --- | ---: | ---: | ---: |
| Instruments | 500 | 0.7005 | 0.0221 |
| Nature | 250 | 1.0923 | 0.0469 |
| Animals | 250 | 1.1297 | 0.0361 |
| Voices | 127 | 1.1854 | 0.0468 |
| All | 1,127 | 0.9373 | 0.0335 |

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

Every fitted graph reduced that error. Mean error fell by 96.4%.
The median graph error was 0.0278 and the 95th percentile was 0.0793.
Across the collection, the weighted absolute level difference in 64 mel
bands fell from 12.88 to 0.18 dB.
For the 500 stereo intervals the mean absolute error in interchannel
cosine similarity fell from 0.5183 to 0.0008.

These numbers measure reconstruction at one drive. They cannot establish
perceptual equivalence or predict a different performance. Listen to
[crackling fire](https://vibes-lab.madfam.io/#fsd-fire-147252) for the
largest remaining spectral error (0.1563) and to
[a cymbal crash](https://vibes-lab.madfam.io/#vsco-crash-mf-a-32bdfa9)
for a difficult stereo transient. The 32 hand-authored studies have no
recorded reference and are excluded from these scores.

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
```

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
