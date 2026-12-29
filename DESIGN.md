# Vibes design

Use MADFAM's Garden Block system across both pages. The landing page at
[vibes.madfam.io](https://vibes.madfam.io/) introduces simulated vibration and
gives visitors a clear link to the [lab](https://vibes-lab.madfam.io/).
In the lab, a maker should be able to connect a change in physical length
to a change in the spectrum and identify the node that caused it.

## Type and material

Use Amarante for the wordmark, page title, diagram title and plot titles.
Set controls, help and readings in Figtree with tabular numbers. The local
WOFF2 files carry the [Amarante](notices/amarante-OFL.txt) and
[Figtree](notices/figtree-OFL.txt) font notices.

| Token | Role |
| --- | --- |
| Purple `#58326f` | Header, waveform and quantitative labels |
| Ink `#111` | Text, borders, graph wires and arrowheads |
| Meadow `#dcefd9` | Dotted graph surface |
| Gold `#eebc15` | Selected node and primary export action |
| Lilac `#e9def1` | Output node |
| Forest `#1b5322` | Spectrum bars and range control |

## Lab interaction

The lab opens on a searchable list. Visitors can filter by family, order the
results by name, frequency or mode count and preview a single simulated sound.
Opening a name shows its graph. Keep the filter and search when they return.

Show the simulation status beside the title. Keep the controls left of the
signal graph, then move them above it at 960 px. At 620 px and below, follow
the same edges vertically and stack the plots. Selecting a node shows its
resolved value and its effect on the response. Use real buttons with visible
focus and a pressed state. Provide the numeric mode table alongside the plots.

Disable export while recomputing or on an invalid entry. Preserve the user's
inputs so they can make a correction. Use a bank for the guitar and a single
response for free input. Vibes previews one short simulation at a time, only
on request. Musical playback, practice and transport controls belong to Nuit One.

Boundary — [public ecosystem contracts](https://github.com/madfam-org/solarpunk-foundry).
