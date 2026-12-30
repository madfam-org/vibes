# Physical instrument studies

Start with [the models](https://vibes-lab.madfam.io/?source=physical).
Choose a playing position to see which resonators make the sound.
A single key can move several strings. Two keys can address the same pitch
through different mechanisms. Vibes keeps those positions distinct.

The collection contains 50 designs selected with a published cross-region
popularity proxy and 12 companion designs. The
[selection method](https://github.com/madfam-org/sound-hyperobjects/tree/main/docs/instruments/selection)
describes the coverage limits and ties. Rank describes the selection
process. It says nothing about physical quality or cultural importance.

## Follow one position

Open [string four, fret two](https://vibes-lab.madfam.io/?port=62#classical-guitar).

1. The nominal string scale is 650 mm. From the actual stop to the saddle,
   the model calculates a vibrating length of about 579.118 mm. Follow
   **View in Yantra4D** to check those parts in the assembly.
2. Press **Play model**. The browser generates a three-second stereo response
   at 48 kHz. The gold marker follows the largest signed excursion by absolute
   value along the selected element. The pressure plot follows the left channel
   of that same render. No permission, media server or recording is required.
3. Use **Slow motion**, then **Freeze**. Move the time slider by one sample with
   an arrow key. The drawing shows relative displacement, pressure or voltage.
   Its vertical scale is magnified for inspection. The instrumental output
   is a digital level in dBFS. It does not predict sound pressure in a room.
4. Change the drive frequency between half and twice the position’s reference,
   or adjust effort. This retunes the synthesis. The assembly keeps its
   original dimensions. For a different geometry-driven stop choose a different
   position. At a fixed time, compare the changing partial levels and traces.
5. Follow an input or output under **Node graph**. Every entry in **Selected
   node** is a real node. **Find vibrating element** returns to the selected
   source. The node stays selected as you change the drive. Compare a driven
   element’s new frequency with the original, or follow a neighboring branch
   to distinguish sympathetic response from an inactive element. The browser
   URL carries the playing position and node. Save the response file to
   retain the drive settings. The graph stores a compact probe for compatibility with the
   frequency catalogue. The full program drives both preview and export.
6. Open **Calibration and evidence**. Where available the two columns compare
   the same published controls with the correction disabled and enabled.
   The comparison remains fixed when you move the controls. The calibration
   slider varies its influence on your own render.
7. Use **Play in Nuit One** for musical performance. The link carries the
   model and zero-based position. Laboratory drive and effort settings stay
   in the lab. Synesthesia is part of the signed-in practice workflow.

## What the numbers mean

The assembly, contact map, source graph and compiler identify the model.
A mesh is evidence of dimensions. It cannot establish how a particular
built instrument sounds. Reference observations help estimate level and
spectral response. No audio samples are embedded or fetched by this player.

In the [independent comparison](https://github.com/madfam-org/sound-hyperobjects/tree/main/docs/instruments/evaluation),
35 of the 50 selected designs have matching held-out examples. Another
eight companion designs have comparisons. Across 478 pairs for the top
50, median spectral error changes from 13.45 to 9.64 dB and median
level-envelope error from 8.15 to 4.64 dB. The median spectral error
increases for xylophone and marimba. Reference coverage and playing range
vary. Some references describe related instruments or components.
A model without independent observations has no score. All the designs
remain unmeasured against their own physical specimens.

## Reuse a study

**Save this study** groups four distinct files.

- **Node graph** carries the published bytes, including the MIT notice.
- **Compiled program** contains the entire network. Its SHA-256 is over the
  uncompressed canonical JSON including the final newline. The same compiler
  output and MIT player modules are used by Nuit One. Pair files by digest.
- **Save response** captures one drive, effort, contact, calibration, time
  index and partial list. It names the source, program and assembly.
- **Save 24-bit WAV** renders anew at 48, 96 or 192 kHz. It stores the
  settings, programme identity and source link in the WAV info chunk.
  A higher output rate changes sampling density. The physical model and
  its audible bandwidth still determine which frequencies are present.

The existing two guitar pluck studies keep their `instrument.sound.v1` bank
and tuning range. A performance program is a separate data type. Recording
comparisons remain available on the [recording studies](listening.md).

## API

`GET /api/v1/instruments` returns the sound commons and compiler commits
and the model directory. For each row `source` identifies the original
graph, `sha256` identifies the compiled program and `assembly` names the
public solid commons commit. `start` is the zero-based preview position.
`observations` counts calibration inputs, separate from `validation.pairs`.

Add `?slug=classical-guitar` for the program, `&view=graph` for the
original graph or `&view=nodes` for its topology. In the program,
`instrument.ports[i].sources` indexes `instrument.systems`. The topology’s
`elements` array maps the same indices to node IDs. It follows compiler
references through the parallel sockets. File order and name prefixes
are immaterial. Graph and program transfers support gzip.

The browser loads the nine required player modules from
`/instruments/player/`. Only the lab serves them. See the
[MIT source](https://github.com/madfam-org/sound-hyperobjects/tree/main/docs/instruments/player)
and the [compiler](https://github.com/madfam-org/hyperobjects-spec/tree/e13c4e7f87bc246eda9b32d32227d8ffb1f41d58/src/hyperobjects_sound).
Release preparation compiles each program once. It keeps per-object
digests and a compact directory in memory. No scientific runtime or
3D engine runs in a request handler.
