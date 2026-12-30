# Vibes

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Discovery and analysis carry equal weight.

- Visitors start with a sound they recognize or want to discover. They browse
  instruments, nature, human voices and animals, compare short previews and
  follow any sound to the graph that produced it.
- Makers can start with a specific model. They trace its nodes, change a
  frequency or vibrating length and inspect which parts of the sound change.

## Product Purpose

Vibes lets people explore what gives a sound its character. Visitors should
be able to trace a sound to its source and explain a difference they hear or
see. Makers should be able to reproduce a response and reuse the graph, the
result or a compatible instrument bank.

## Positioning

A sound hyperobject is a versioned model of a vibration. Its native node
graph describes how an excitation produces a spectrum and how the sound
decays. The [sound commons](https://github.com/madfam-org/sound-hyperobjects)
supplies the graphs. The [shared specification](https://github.com/madfam-org/hyperobjects-spec)
lets Vibes evaluate them independently or pair a compatible graph with named
targets on a [geometry twin](vendor/README.md) from `solid-hyperobjects`.

**Vibes** lets people vary frequencies and check a vibration model with a
short preview on request. **[Nuit One](https://nuit.one/)** handles musical
playback, timing, performance and practice. A musician can open a tuned
instrument bank from Vibes in Nuit One's local guitar preview.

## Operating Context

One Enclii service serves two hosts.
[vibes.madfam.io](https://vibes.madfam.io/) introduces the commons.
[vibes-lab.madfam.io](https://vibes-lab.madfam.io/) hosts the lab and its
same-origin, read-only Python API. Additional services follow the
[`vibes-<service>.madfam.io` convention](ECOSYSTEM.md).

Search by English or Spanish name, creator or tag. Filter by family or
source. Open a study directly or return to the filtered collection to
compare another. Drive a graph in hertz, or choose a string, fret and
reference tuning on the guitar twin. The lab works without an upload,
microphone, cookies or third-party requests.

## Capabilities and Constraints

| Action | What travels with the download |
| --- | --- |
| Inspect a position | A physical instrument program, mapped to actual graph nodes. Open its geometry in Yantra4D or play the same position in Nuit One. |
| Save a physical study | The original graph, compiled program, settings and partials, or a stereo 24-bit WAV at 48, 96 or 192 kHz. |
| Compare your own take | A separate report with the physical model, settings, a WAV fingerprint when available and onset-aligned readings. Audio and file names stay out of the download. |
| Save graph | The reusable node definition, layer edits, MIT notice and any source provenance. Tuning and fret choices stay external. |
| Save response | One simulated result at the chosen inputs and its preview settings. Recorded studies include attribution. Independent probes stay out of instrument banks. |
| Save graph WAV | An independent 24-bit render at 44.1 kHz with settings, graph identity and calibration credits. |
| Save offline player | A browser file with the selected graph, its edited layers, drive and renderer. Open a local graph, vary the drive and layers, then save a new graph or WAV. |
| Save original WAV | A recording’s selected frames at their native sample rate, bit depth and channel count. Source and dataset credits travel in the file. |
| Export for Nuit.one | An `instrument.sound.v1` bank covering every compatible graph and every playable position on the configured twin at the chosen tuning. |

Recording-based studies estimate spectral peaks and decay from an excerpt.
Their reference is the lowest retained peak, which may differ from the
physical fundamental. The browser renders one preview at a time. The
graph plots and mode table show the base response. The preview inspector
shows the actual rendered signal over time. A maker can also inspect stored
values directly in a layer, before playing a sound. Changing layers keeps
the cursor as close as possible to the same instant.

Visitors can check how closely a fitted graph matches its source. The
lab shows measured errors for the published controls only. It checks the
identity of the graph before showing the results. An unavailable report
or recording must never prevent a graph from playing.

Every preview starts with the independent graph. The fitted graphs join
moving tones, short attacks, a seeded noise field and a level contour to
the original modal branch. Visitors can adjust these layers before saving.
The recording is requested only when someone explicitly chooses Original,
Source mix or Save original WAV. The [listening method](docs/listening.md)
explains how to compare the simulation, modal probe and source.

## Brand Commitments

Use MADFAM's Garden Block identity across Vibes. Pair a familiar sound
name with the physical quantity a person can change.

## Evidence on Hand

- The [physical models](https://vibes-lab.madfam.io/?source=physical)
  add 62 instrument designs and 3,575 positions to the original 1,159
  studies. Each graph performs independently. Geometry, source and
  calibration are separate kinds of evidence. The models are unmeasured.
- The [expanded collection](https://github.com/madfam-org/sound-hyperobjects/tree/15957ea47402ed96f815e6eb84549ed273a3b9de)
  contains 1,159 graphs. There are 32 hand-authored studies, 500 derived
  from VSCO 2 CE and 627 from Freesound via FSD50K. Each source recording
  is CC0. FSD50K curation retains [separate CC BY 4.0 credit](NOTICE).
- The [measurement table](docs/fidelity.csv) pairs the graph and reference
  digests with level, timing, spectral and stereo comparisons.
- Compare the [three vowels](https://vibes-lab.madfam.io/?q=vowel) at 154 Hz
  to hear how changing the balance of harmonics changes the sound.
- In [Finger pluck](https://vibes-lab.madfam.io/#finger-pluck), choose
  **Independent frequency**. At 220 Hz, change the length from 650 to 224 mm.
  The pluck now falls at the midpoint and the even harmonics disappear.
  Switch back to the guitar twin to export the classical-650 bank. It covers
  Finger pluck and Bridge pluck at 120 positions each.

## Product Principles

1. Keep a direct path from every preview to its graph and back to discovery.
2. Make each change traceable from an input through a node to a numeric result.
3. Label simulations and estimates honestly. Preserve the source, method and
   separate licences of recordings, datasets, graphs and geometry.
4. Pair sound and geometry only when their roles match. Leave the musical
   clock and performance controls to Nuit.one.

## Accessibility & Inclusion

Support keyboard and touch on narrow and wide screens. Listening is optional.
Keep frequency, gain and decay available as numbers alongside the plots so
people can compare studies without relying on sound or color.

Boundary — [public ecosystem contracts](https://github.com/madfam-org/solarpunk-foundry). No production state.
