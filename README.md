# Vibes

Inspect the vibration of an instrument part or drive a sound graph directly in hertz.
The lab runs at [vibes.madfam.io](https://vibes.madfam.io). Additional services follow
`vibes-<service>.madfam.io` as individual flat hosts. The lab and API share one
origin. Music and playback belong to Nuit One at `nuit.one`.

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

Open [the local lab](http://127.0.0.1:8080/). The development server binds
to loopback. Override `PYTHON`, `COMMONS_DIR`, `TWIN_DIR` or `PORT` to change
the local launch settings. The guitar controls use the classical-650 twin.

To run the frequency lab independently, use
`PYTHONPATH=vendor/spec/src .venv/bin/python server.py --commons projects`.
This mode provides frequency probes and graph downloads. A configured twin that
fails validation still fails readiness.

1. Select a string and fret, then inspect the active nodes. Each wire comes from
   an input in the cartridge's `sound.graph.json`. **Save graph** preserves the
   source graph. Reference tuning and string selection are external inputs.
2. Change the reference frequency. **Export for Nuit.one** builds a bank at that
   tuning for every matching graph and every position on the neck. Open the bank
   in Nuit One's local guitar preview to hear it.
3. Choose **Independent frequency** to try another excitation. At 220 Hz with
   a length of 224 mm, Finger pluck suppresses the even modes. Struck tine has
   no string length and works here independently of the guitar. **Save response**
   exports the individual simulation as JSON.

## Read-only HTTP interface

The server accepts GET and HEAD. Only the operator supplies source paths.
The JSON endpoints use the same Python graph evaluator as `ho-sound`.

| Path | Response |
| --- | --- |
| `/api/v1/complexes` | Source graphs, compiled parameters, geometry provenance and named positions |
| `/api/v1/nodes` | Native graph vocabulary with typed input sockets, outputs and parameter kinds |
| `/api/v1/response?complex=finger-pluck&frequency_hz=220&length_mm=650` | Fundamental, attack and surviving modes with gain and decay |
| `/api/v1/response?complex=reed-tine&frequency_hz=220` | Independent strike response |
| `/api/v1/bank?reference_hz=440` | Downloadable `instrument.sound.v1` JSON, canonically identical to the CLI build |
| `/health` | Process liveness |
| `/ready` | Sound catalog validation and successful compilation when a twin is configured |

Free input accepts 1–20,000 Hz. A string needs a length greater than its pluck
distance and at most 10,000 mm. A4 defaults to 440 Hz and accepts 400–480 Hz.
Invalid queries return 400. Unavailable source data returns 503.

## Check and release

```sh
export PYTHONPATH=vendor/spec/src
.venv/bin/python stage.py
.venv/bin/python -m unittest -q
.venv/bin/python -m graph_census.cli projects --list --gate projects/graph-waiting.json
```

The [release check](stage.py) verifies the public licence notices, the compiled
sound graphs and every guitar position. A release builds from the repository
root with both submodules checked out. The [manual workflow](.github/workflows/build-deploy.yml)
checks the main revision, signs the image and records its digest. The
[Enclii manifest](enclii.yaml) declares a single host. The release can be
verified against the revision returned by `/health`. Check `/ready` and compare
the bank to `ho-sound verify` before accepting the release.

## Licences

[AGPL-3.0-only](LICENSE) covers the platform and [MIT](notices/MIT-docs.txt)
covers the documentation. The MIT graphs, Apache-2.0 reader, geometry and
fonts retain the terms listed in [NOTICE](NOTICE).

Boundary — [public ecosystem contracts](https://github.com/madfam-org/solarpunk-foundry).
This repository contains no credentials or operational records.
