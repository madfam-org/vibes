# Vibes in MADFAM

One Enclii service, `vibes`, serves two public hosts.

- [vibes.madfam.io](https://vibes.madfam.io/) serves the landing page from
  [web/landing.html](web/landing.html).
- [vibes-lab.madfam.io](https://vibes-lab.madfam.io/) serves the working lab
  from [web/index.html](web/index.html) and its same-origin read-only API.

Each future service uses a flat host of the form `vibes-<service>.madfam.io`.

[Sound hyperobjects](https://github.com/madfam-org/sound-hyperobjects) supplies
the MIT graphs through the pinned `projects/` submodule. Vibes renders these
graphs independently in the browser. The [offline player](https://vibes-lab.madfam.io/api/v1/player)
uses the same synthesis code. Original CC0 intervals are separately credited,
optional comparisons. Recordings stay outside both repositories.
The [measurement table](docs/fidelity.csv) links graph, source and
excerpt digests. The lab serves a score only for a matching graph.

The [shared specification](https://github.com/madfam-org/hyperobjects-spec)
pairs compatible graphs with named targets on the guitar twin. The two pluck
graphs compile into the same instrument bank. Musical performance and
practice belong to [Nuit One](https://nuit.one).

## One playing position across services

For the [physical collection](docs/instruments.md), the instrument slug
and zero-based position identify the same contact in three places.

- [Vibes Lab](https://vibes-lab.madfam.io/?port=62#classical-guitar) shows
  the excitation, graph, relative motion and digital pressure trace.
- [Yantra4D](https://app.yantra4d.com/projects?instrument=classical-guitar&port=62)
  traces the fourth string to the second fret. Its downloadable pack carries
  geometry, editable source, a parts list and provenance.
- [Nuit One](https://nuit.one/practice/synesthesia?instrument=classical-guitar&port=62)
  lets the player strike the string, freeze a gesture and inspect a cycle.

The [program index](https://vibes-lab.madfam.io/api/v1/instruments)
publishes the graph release, compiler, solid revision and graph and
program digests. All three consumers pin these identities. Vibes and Nuit
also pin the player revision separately, so a change in articulation can
preserve exact geometry links and the original graph. The geometry
is unmeasured. A held-out comparison describes the published model's
response to recorded examples, with no claim about a particular specimen.

Boundary — [public repository policy](docs/PUBLIC_REPO_BOUNDARY.md).
