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

Boundary — [public repository policy](docs/PUBLIC_REPO_BOUNDARY.md).
