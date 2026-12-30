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

**Preview** plays one graph on request. Browsing loads a compact index.
For a fitted study the browser fetches the selected graph and synthesizes
it locally. It requests neither a recording nor a microphone. The two pluck studies
in the list use 220 Hz and 650 mm. Open a pluck to use the twin
when available. The independent probes start at their own reference
frequencies. The tine starts at 220 Hz.

### Follow a playing position through its graph

Choose [Physical models](https://vibes-lab.madfam.io/?source=physical) or
open [string 4 at fret 2](https://vibes-lab.madfam.io/?port=62#classical-guitar).
Change the drive in hertz or adjust the effort. Play the model, freeze its
motion and step through the rendered pressure waveform with the time slider.
Try [pan flute with a 400 ms air rise](https://vibes-lab.madfam.io/?port=0&air=400#pan-flute).
Choose **Show envelope** to [follow the attack](docs/instruments.md#follow-the-attack)
on any model, then jump to 90% and inspect individual cycles.
Choose **Show spectrum** to [measure the rendered signal](docs/instruments.md#measure-the-rendered-signal).
Follow the strongest peak or hold a frequency as the sound decays.
[Compare your own take](docs/instruments.md#compare-your-own-take) with
that position. The WAV stays in the browser. The comparison also works
inside a saved lab.
Trace the graph edges from a vibrating element to its actuator and assembly.
Try [one reed register](https://vibes-lab.madfam.io/?port=12&register=main#reed-organ)
or [a single saw oscillator](https://vibes-lab.madfam.io/?port=24&mix=0#synthesizer)
before adding the second sound. The [listening guide](docs/instruments.md#isolate-a-reed-register-or-oscillator)
explains which comparisons use these controls.
Under **Save this study**, choose **Save offline lab**. Reopen the downloaded
HTML in a browser to continue at the same position, drive, node and frame.
[Save all 62 models offline](https://vibes-lab.madfam.io/api/v1/instruments?view=collection)
in one file of about 43 MB, or [choose a subset](docs/instruments.md#take-a-collection-offline)
from a local checkout.
See [physical instruments](docs/instruments.md) for download formats,
calibration limits and the same-position links to Yantra4D and Nuit One.
[Follow a theremin sweep](docs/instruments.md#follow-a-moving-hand) from
the antenna model to a playable gesture in Synesthesia.

### Hear the graph and compare it with the original

Open [Piccolo sustain](https://vibes-lab.madfam.io/#vsco-piccolo-sustain-g6-9509e21)
or [Dog bark](https://vibes-lab.madfam.io/#fsd-bark-100032).

- **Graph** synthesizes moving tones, fast changes, short attacks and noise.
  Change **Fast detail**, **Attacks** or **Noise bands**, then play it again.
  Driving frequency changes speed and duration together from ¼× to 4×.
  Previews last up to four seconds.
- Select any of the five time-varying layers in **Signal graph** and open
  **Read stored values**. Move the cursor to inspect frequencies, levels,
  phases, noise bands or the level contour before pressing Play.
- Open **How close is the graph to the recording?** to compare measurements
  for the published graph and its modal probe. The lab can show these
  results with no access to the audio pack.
- **Save graph** keeps the graph, source credits and any layer edits. Frequency
  stays external. **Save response** captures the drive and preview settings.
  **Save graph WAV** renders the adjusted preview at 44.1 kHz, 24-bit.
- **Save offline player** makes one HTML file with the graph, layer edits,
  drive, renderer and credits. Open it in a browser and press **Play graph**.
  **Adjust the sound** changes the drive and layer balance on your device.
  **Inspect stored layer values** lets you step through each layer in time.
  Use **Open graph** to try another graph JSON file at its reference drive.
  The player has no media files, recording decoder or network dependency.
- **Original** plays the separately credited CC0 excerpt at its recorded
  speed. The browser requests recording data only for an explicit comparison
  or original download. This option appears when a verified pack is present.
- **Compare methods** exposes the compact **Modal probe** and, with a pack,
  **Source mix**. Lower **Source texture** to isolate energy near the modal
  peaks. **Save original WAV** preserves the source samples and credits.
- **Inspect preview frequencies over time** shows what you just heard.
  Choose a moment with the time slider or tap the plot. The modal waveform,
  spectrum and numeric table describe the fixed-frequency response.

With the base specification installed, a downloaded fitted graph works
independently of Vibes, a network, a twin or any recording.

```sh
ho-sound audition fsd-bark-100032.graph.json --out bark.wav
```

From a [local checkout](#run-locally), make a portable player for one or
more studies. Supply a cartridge’s `project.json` to retain its catalog name
and version, or pass a graph JSON file directly. Choose a new output file.

```sh
PYTHONPATH=vendor/spec/src .venv/bin/python offline.py --out ../sounds.html \
  projects/fsd-bark-100032/project.json projects/finger-pluck/sound.graph.json
```

The 32 original studies are hand-authored simulations. Their graph parameters
and study tags shape the excitation, including sustained air, contact noise and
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

After recalibration, `--reuse PATH` accepts a previously built pack when
only the graph digests changed. It rechecks every credited interval and
requires the new manifest to match [excerpts.sha256](excerpts.sha256).
Changes to a source, credit, format or sample range require a fresh capture.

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
| `/api/v1/instruments` | Physical models, positions, default index, calibration, public pins and program identifiers |
| `/api/v1/instruments?view=collection` | All 62 physical models in a single offline HTML file. HEAD reports the count and size without reading graph data. |
| `/api/v1/instruments?slug=classical-guitar` | Complete program, including every playing position and vibrating element |
| `/api/v1/instruments?slug=classical-guitar&view=graph` | Published MIT graph, byte for byte, with its notice |
| `/api/v1/instruments?slug=classical-guitar&view=nodes` | Typed wiring and mapping from the compiler's element order to original node IDs |
| `/api/v1/instruments?slug=classical-guitar&view=player` | [Offline guitar lab](https://vibes-lab.madfam.io/api/v1/instruments?slug=classical-guitar&view=player) with all 120 playing positions, source graph and solver |
| `/api/v1/complexes` | Full streamed catalogue with graphs and positions. Prefer the index for browsing. |
| `/api/v1/complexes?view=index` | Compact search index and mode weights without full graphs |
| `/api/v1/complexes?slug=fsd-bark-100032` | One complete graph, upstream rights and analysis settings |
| `/api/v1/fidelity?slug=fsd-bark-100032` | [Measured errors and reference identities](https://vibes-lab.madfam.io/api/v1/fidelity?slug=fsd-bark-100032) at the published drive and layer levels. Returns 404 for an unmeasured or locally changed graph. |
| `/api/v1/player` | [Offline HTML player](https://vibes-lab.madfam.io/api/v1/player) for Vibes graph files. The lab inserts your selected graph locally when you choose **Save offline player**. |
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
PYTHON=.venv/bin/python node --test test_preview.cjs test_spectral.cjs test_native.cjs test_physical.cjs
```

To [compare both renderers](docs/listening.md#compare-the-renderers-without-recordings)
on a fitted graph, including a graph edited in the player, run

```sh
PYTHONPATH=vendor/spec/src PYTHON=.venv/bin/python node audit_render.cjs projects/fsd-bark-100032/sound.graph.json
```

The [release check](stage.py) verifies the public licence notices, the compiled
sound graphs and every guitar position. The image prepares the full catalogue
once and verifies an instrument-only input directory against the complete bank.
The service checks the snapshot revision and graph spans before loading the
compact index. A detail request reads one graph and verifies its digest. Bulk
reads stream the same canonical JSON in bounded chunks. The production
image uses two preloaded Gunicorn workers with three request threads each.
This lets workers report their health and serve the lab during a slow
catalogue download. The [stream check](check_stream.py) pauses a local
download beyond the test worker's timeout, requests the compact index
on another connection, then verifies the complete response length.

For a standalone image with no recording downloads or media pack, build the
graph target from a recursive checkout.

~~~sh
docker build --target graph --build-arg VIBES_REVISION="$(git rev-parse HEAD)" -t vibes-graph .
docker run --rm -p 127.0.0.1:8080:8080 vibes-graph
~~~

The default public image adds the optional comparisons. It verifies the locked
graph digests, coverage, per-file hashes and credits against the prepared
catalogue before publication. Both variants keep a single indexed copy of the
fitted graphs and the small instrument inputs needed for retuning.
For a graph update, the release workflow can reuse the pinned comparison
layer with networking disabled during verification. Choose `fetch` when
rebuilding the comparison pack from the original locked sources.

A release builds from the repository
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
