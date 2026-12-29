# Vibes

[Vibes](https://vibes.madfam.io/) introduces the sound commons. Open the
[vibration lab](https://vibes-lab.madfam.io/) to inspect a simulated instrument
part or drive a sound graph directly in hertz. The lab shares its origin with
the read-only API. Take a sound bank to [Nuit One](https://nuit.one/) for
musical playback and practice.

## Find and preview a sound

Choose [instruments](https://vibes-lab.madfam.io/?family=instruments),
[nature](https://vibes-lab.madfam.io/?family=nature),
[human voices](https://vibes-lab.madfam.io/?family=voices) or
[animals](https://vibes-lab.madfam.io/?family=animals). Search by an English or
Spanish name, creator or tag. Filter by source to compare
[VSCO 2 CE](https://vibes-lab.madfam.io/?source=vsco),
[Freesound via FSD50K](https://vibes-lab.madfam.io/?source=fsd) or
[hand-authored studies](https://vibes-lab.madfam.io/?source=original).
Try “water” or “vowel”. Sort by frequency to compare
the three vowels at 154 Hz. Open a name to see its graph, change its inputs
or download the source with its MIT notice.

**Preview** renders one short sound locally, on request. For studies based on
recordings, the hosted lab uses the credited CC0 excerpt to preserve changes
in timbre, pitch, timing, dynamics and stereo position. It never requests
microphone access. The list shows relative mode
weights before applying a pluck. Its two guitar previews use 220 Hz and
650 mm. Opening a guitar graph selects the configured twin when available.
Other studies use their own starting frequency or 220 Hz for the tine.

### Compare a model and its source

Open [Piccolo sustain](https://vibes-lab.madfam.io/#vsco-piccolo-sustain-g6-9509e21)
or [Dog bark](https://vibes-lab.madfam.io/#fsd-bark-100032).

- **Model** separates time-varying energy around the graph's peaks from the
  rest of the recording. At the starting frequency and 100% texture the two
  parts reconstruct the original. Turn **Texture** down to isolate the
  resonances. Changing frequency changes speed and duration together, from
  ¼× to 4×. The lab limits a preview to four seconds.
- **Original** keeps the recorded pitch and timing. **Save WAV** downloads
  the exact selected PCM with credits. Both listening paths remove substantial
  steady offsets, adjust gain, taper the edges and convert to the device rate.
  After listening, look below the file format for any notes about offset
  removal or possible clipping in the source.
- **Graph only** synthesizes the compact modal approximation independently
  of the recording. This also works without installing a media pack.
- **Inspect preview frequencies over time** displays the last audition.
  Select a moment with the time slider or tap the plot. The graph waveform,
  spectrum and numeric table always describe the base response.

The 32 original studies are simulations. Their graph parameters and study
tags shape the excitation, including sustained air, contact noise and
repeated impacts. They have no source recording. See the
[rendering methods and verification steps](docs/listening.md).

## Run locally

Clone the public repository with its pinned inputs. The `projects/` submodule
supplies the MIT graphs and `vendor/spec` supplies the shared Python reader.
The [guitar twin](vendor/README.md) comes with its notices. Use Python 3.12.

```sh
git clone --recurse-submodules https://github.com/madfam-org/vibes.git
cd vibes
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
./start-local.command
```

One process serves both pages. The hostname selects the page at `/`.

| Page | Local preview | Public host | Source |
| --- | --- | --- | --- |
| Lab and API | [127.0.0.1:8080](http://127.0.0.1:8080/) | [vibes-lab.madfam.io](https://vibes-lab.madfam.io/) | [web/index.html](web/index.html) |
| Landing page | [localhost:8080](http://localhost:8080/) | [vibes.madfam.io](https://vibes.madfam.io/) | [web/landing.html](web/landing.html) |

The development server binds to loopback. Override `PYTHON`, `COMMONS_DIR`,
`TWIN_DIR` or `PORT` to change the local launch settings. The guitar controls
use the classical-650 twin.

To run the frequency lab independently, use
`PYTHONPATH=vendor/spec/src .venv/bin/python server.py --commons projects`.
This mode provides frequency probes and graph downloads. A configured twin that
fails validation still fails readiness.

### Optional reference audio

The graph lab works offline. For original recordings, build the same external
pack as the release image. This opt-in command needs `curl`, network access
and a new directory outside any repository.

```sh
.venv/bin/python capture.py "$HOME/vibes-excerpts" --fetch
VIBES_EXCERPTS="$HOME/vibes-excerpts" ./start-local.command
```

For a local verified source cache use `--cache PATH` in place of `--fetch`.
The cache must contain `metadata.zip` from FSD50K and the individual locked
files as `fsd/<slug>.wav` or `vsco/<slug>.wav`.

The builder checks the [source lock](projects/docs/sources.jsonl), individual
CC0 evidence, graph and file digests, channels, sample rate and frame bounds.
It copies just the original PCM interval marked by each graph and replaces
container tags with credits. The [manifest digest](excerpts.sha256) pins the
complete set. The signed image contains a separate media layer. Runtime
needs no external requests, write access or credentials. Only the lab host
serves this layer. Audio stays outside Git and outside instrument banks.

### Inspect a study

1. Open **Finger pluck**. Select a string and fret, then inspect the active nodes. Each wire comes from
   an input in the cartridge's `sound.graph.json`. **Save graph** preserves the
   source graph. Reference tuning and string selection are external inputs.
2. Change the reference frequency. **Export for Nuit.one** builds a bank at that
   tuning for every matching graph and every position on the neck. Open the bank
   in Nuit One's local guitar preview to hear it.
3. Choose **Independent frequency** to try another excitation. At 220 Hz with
   a length of 224 mm, Finger pluck suppresses the even modes. Struck tine has
   no string length and works here independently of the guitar. **Save response**
   exports the individual simulation and model settings as JSON. The graph,
   response and instrument bank remain separate. Free probes never enter a twin bank.

### Local visual editing

Run `./start-local.command --live` instead of the normal launcher, then use
`/impeccable live` in this checkout. If port 8080 is busy, set `PORT` to a
free port and use that port in both URLs. Open the [landing page](http://localhost:8080/)
or the [lab](http://127.0.0.1:8080/), select an element and describe the
change. Reload an already open page after starting Live.

The [picker configuration](.impeccable/live/config.json) covers both pages.
Only the opt-in loopback adapter allows a tagged page to load the helper
from its local port, connect to it and use inline styles. Exit Live from
the picker to remove the temporary tags, then reload. Check the HTML diff
before committing. The default launcher and production image omit the adapter.

## Read-only HTTP interface

Use the lab origin, `https://vibes-lab.madfam.io` or `http://127.0.0.1:8080`,
for the paths below. The server accepts GET and HEAD. Only the operator
supplies source paths. The JSON endpoints use the same Python graph evaluator
as `ho-sound`.

| Path | Response |
| --- | --- |
| `/api/v1/complexes` | Source graphs, compiled parameters, geometry provenance and named positions |
| `/api/v1/complexes?view=index` | Compact search index and mode weights without full graphs |
| `/api/v1/complexes?slug=fsd-bark-100032` | One complete graph, upstream rights and analysis settings |
| `/api/v1/excerpts?slug=fsd-bark-100032` | Source, creator, licence, graph and PCM digests, half-open frame interval, bit depth, channels, rate and the WAV path |
| `/api/v1/excerpts/<sha256>.wav` | Original PCM excerpt with embedded credit and a link to its descriptor. Immutable, addressed by the digest of the credited WAV. |
| `/api/v1/nodes` | Native graph vocabulary with typed input sockets, outputs and parameter kinds |
| `/api/v1/response?complex=finger-pluck&frequency_hz=220&length_mm=650` | Fundamental, attack and surviving modes with gain and decay |
| `/api/v1/response?complex=reed-tine&frequency_hz=220` | Independent strike response |
| `/api/v1/response?complex=rain-on-glass&frequency_hz=1150` | Independent probe response |
| `/api/v1/bank?reference_hz=440` | Downloadable `instrument.sound.v1` JSON, canonically identical to the CLI build |
| `/health` | Process liveness |
| `/ready` | Sound catalog validation and successful compilation when a twin is configured |

Free input accepts 1–20,000 Hz. A string needs a length greater than its pluck
distance and at most 10,000 mm. A4 defaults to 440 Hz and accepts 400–480 Hz.
Invalid queries return 400. Unavailable source data returns 503.
The catalogue's `X-Vibes-Excerpts` header reports the number of hosted
recordings. The excerpt API returns 404 for hand-authored models and
installations without the pack.

## Check and release

```sh
export PYTHONPATH=vendor/spec/src
.venv/bin/python stage.py
.venv/bin/python -m unittest -q
.venv/bin/python -m graph_census.cli projects --list --gate projects/graph-waiting.json
node --test test_preview.cjs test_spectral.cjs
```

The [release check](stage.py) verifies the public licence notices, the compiled
sound graphs and every guitar position. The image prepares the full catalogue
once and verifies an instrument-only input directory against the complete bank.
The service checks the snapshot revision before loading it. A release builds from the repository
root with both submodules checked out. The [manual workflow](.github/workflows/build-deploy.yml)
checks the main revision, signs the image and records its digest. The
[Enclii manifest](enclii.yaml) assigns both hosts to the same `vibes` service.
Additional services use individual flat hosts of the form `vibes-<service>.madfam.io`.
Check that the landing page opens the lab on its own host. Verify the revision
returned by `/health`, check `/ready` and compare the lab's bank to
`ho-sound verify` before accepting the release.

## Licences

[AGPL-3.0-only](LICENSE) covers the platform and [MIT](notices/MIT-docs.txt)
covers the documentation. The MIT graphs, Apache-2.0 reader, geometry and
fonts retain the terms listed in [NOTICE](NOTICE).
The [sound commons notice](https://github.com/madfam-org/sound-hyperobjects/blob/main/NOTICE.md)
documents the CC0 source files and the separate CC BY 4.0 FSD50K attribution.

Boundary — [public ecosystem contracts](https://github.com/madfam-org/solarpunk-foundry).
This repository contains no credentials or operational records.
