# Listening to a sound hyperobject

A [study](https://vibes-lab.madfam.io/#fsd-bark-100032) has a native graph
and a resolved frequency response. A recorded study also has a credited
excerpt and a source-assisted model. The lab plays one short preview on
request. Pairing with a guitar twin and export to Nuit.one use only the
original graph contract.

## What the three buttons mean

| Control | Input | When you change frequency |
| --- | --- | --- |
| Model | A graph and the corresponding excerpt | Speed and pitch change together. The texture control sets how much of the residual spectrum to include. |
| Original | Only the original excerpt | Stays at the recorded speed, including when the probe changes. |
| Graph only | The graph response and authored study parameters | Each mode follows the drive, its own gain and decay, and the graph’s preview settings. |

Try [the piccolo](https://vibes-lab.madfam.io/#vsco-piccolo-sustain-g6-9509e21)
at its initial frequency. Compare **Model** at 100% with **Original**. Next
move **Texture** to 0%. Listen for the effect of removing breath and other
energy outside the mode bands. **Graph only** gives the independent
approximation. The two graph plots and mode table describe that base
response before preview modulation.

A reference frequency is the lowest retained peak in the graph. For noisy
sounds, it may have little relation to perceived pitch. The starting pitch
of the recording stays intact even if the estimated fundamental is imperfect.

## How the model works

1. The browser requests the excerpt on first listen. It checks the SHA-256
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
5. **Model** sums the first signal and the chosen fraction of the second.
   At 100% these contributions and the separate offset reconstruct the
   source samples. This uses information from the recording. It does not
   establish that the reduced modal graph predicts the waveform.

The model uses the ratio of the drive to the graph’s reference frequency.
A windowed-sinc resampler lowers its cutoff before downsampling. It uses a
Blackman–Harris window and exact fractional positions for common device
rates. Outside ¼× to 4×, use **Graph only**. A slowed preview exceeding
four seconds retains the strongest 10 ms interval. Accelerating a sound can
remove upper frequencies to avoid aliasing.

## What changes during playback

**Original** bypasses the decomposition and tuning. Both auditions use
the same monitoring rules (`centered-v1` in the saved response).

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

Both auditions share a gain derived from the centered source, with a
further reduction if necessary to keep
the peak at or below 0.125 and RMS at or below 0.025. A short taper at
each edge limits clicks. The same gain applies to both channels.
**Save WAV** skips those monitoring adjustments and preserves every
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

## Reproduce the checks

From a [local checkout](../README.md#run-locally) with Python and Node.js,
run the short offline suite and then the full audit with an
[external media pack](../README.md#optional-reference-audio).

```sh
export PYTHONPATH=vendor/spec/src
node --test test_preview.cjs test_spectral.cjs
.venv/bin/python audit_audio.py "$HOME/vibes-excerpts"
```

The full audit rechecks pack coverage and file digests and resolves each
native graph. For each recorded study it compares all reconstructed samples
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
