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
   URL carries the position, node and supported drive controls.
   Save the response file to
   retain the drive settings. The graph stores a compact probe for compatibility with the
   frequency catalogue. The full program drives both preview and export.
6. Open **Calibration and evidence**. Where available the two columns compare
   the same published controls with the correction disabled and enabled.
   The comparison remains fixed when you move the controls. The calibration
   slider varies its influence on your own render.
7. Use **Play in Nuit One** for musical performance. The link carries the
   model, zero-based position and the controls below. Local files stay
   on the device. Synesthesia is part of signed-in practice.

## Follow a strike across the three views

Open [mandolin at position 7](https://vibes-lab.madfam.io/?port=7&contact=67&stroke=reverse&effort=37&hardness=24#mandolin).
The triangle marks the point where the pick excites the string. The
gold dot tracks the largest displacement. With the pick moving from the
last string to the first at a modelled 1 m/s, the second string starts
2.963 ms later. Change the fret or the contact point and check the
distance in Yantra4D. Select **Together** for simultaneous excitation.
Single strings have no crossing delay. The timing applies to mandolin,
oud, lute, bağlama, charango and qanun.

A drumhead uses a radius from its centre. A shell uses distance along
its profile. The bell grip can limit the applied coordinate, and the two
tabla heads have distinct natural radii. **Reset point** restores the
model's point for each position. **Sul tasto** and **Fingernail** use
fixed points at 52% and 88% of the exposed string respectively.
**Use default hardness** restores the model or technique preset.

The lab, practice room and assembly viewer use the same bounded query
fields. Place them before the instrument fragment on the web and after
it in a saved lab. The apps ignore ambiguous or unsupported settings.

| Field | Values |
|---|---|
| `effort` | 1–100 percent on every model |
| `fit` | 0–100 percent on calibrated designs |
| `hardness` | 0–100 percent on mechanical designs |
| `contact` | 2–98 percent where contact is adjustable |
| `technique` | `short`, `mute`, `pizzicato`, `tasto` or `nail` where offered |
| `stroke` | `forward` or `reverse` on plucked courses |
| `shift` | Relative tuning within ±1,200 cents, up to six decimal places |

Effort, hardness, contact and calibration use whole percentages. The
existing air, register, signal, mix and antenna controls work alongside
them. A clean electric guitar signal uses the natural pluck. The controls
specify a gesture. A new performance can have its own duration and
excitation noise.

Trumpet offers both **Short** and **With mute**. The latter selects the
recorded mute technique in the response model. A change of position follows
the new source in the graph and keeps the tuning offset.

## Compare two playing strengths

Open [electric guitar A3](https://vibes-lab.madfam.io/?port=48&effort=30#electric-guitar).
Play it on the **Direct pickup**, then choose **Clean amp** and play again.
Try both at **60%**. The effort buttons recall the two relative strengths
in the fit. Values between them interpolate the response. You can still
drive the string outside that interval. Set **Calibration** to zero and
the two signal paths sound identical at the same effort. The clean path
estimates the response of a processed signal from paired source files.
It cannot predict the behaviour of an individual amplifier.

The [bassoon](https://vibes-lab.madfam.io/?effort=28#bassoon),
[harmonica](https://vibes-lab.madfam.io/?effort=27#harmonica) and
[saxophone](https://vibes-lab.madfam.io/?effort=54#saxophone) also have two
reference strengths. These are relative settings. They do not represent
force or breath pressure in physical units.

The **Calibration and evidence** section shows the results for the selected
guitar path at that position. Instrument totals include both paths.
Changing effort leaves the published tests at their original settings.
The saved lab, response and stereo WAV use your current controls.

## Follow a moving hand

[Open a one-second theremin sweep](https://vibes-lab.madfam.io/?port=33&effort=68&to=45&sweep=1000#theremin).
Choose **Start position** and **End position** to set the antenna gaps,
then set **Sweep duration** with the slider or type the exact number of
milliseconds. A fixed position remains available. Reverse the two positions
to move away from the antenna.

Move **Time** to 500 ms on the linked example. **Pitch antenna** shows
104.32 mm and 605.46 Hz. The hand moves through half of the distance at
that instant. Frequency follows the modeled capacitance and the mixer.
The six harmonics follow the changing beat frequency, phase and gain. The
spectrum measures a window of sound, so a long window can span more than
one pitch. The probe and partials report the drive at the selected time.
Retuning scales both pitches while keeping the distances unchanged.

Use **Play in Nuit One** to play and freeze the movement in Synesthesia.
The two Yantra4D links open the start and end positions. The response
includes the path under `settings.sweep` and the selected instant under
`hand`. For each moving partial, `gain` gives the modeled amplitude at this
instant, with the gate and mixer applied. `peak` preserves the underlying
mode’s reference gain. The portable model carries the same path and works
offline.

Under **Save this study**, **Save hand path CSV** exports the native
control points, including the start and arrival. The columns record the
two position indices, time, hand clearance, fraction of distance traveled,
frequency, period and accumulated drive cycles before mixer phase offsets.
The player integrates frequency between adjacent points. The CSV rounds
frequency, distance and cycles to seven decimal places and gives the
period corresponding to the printed frequency. The same full-precision
path drives every wave sample rate. Keep the response alongside the CSV for
the graph, program and player revisions.

A sweep link uses distinct zero-based positions `port` and `to` (0–60),
an integer `sweep` duration (100–2,400 ms) and optional `shift` in cents
(−1,200 to +1,200, up to six decimal places). For example, add
`&shift=-31.766654` before `#theremin` to start the example at 432 Hz.
An invalid path falls back to a fixed position.

## Isolate a reed register or oscillator

Open the [reed organ](https://vibes-lab.madfam.io/?port=12&effort=68&register=main#reed-organ).
In **Reed register**, switch from **Main only** to **Main and low**. The
same key now also drives a reed an octave below the main reed. The selected
frequency stays fixed. The strongest spectral peak can move down an octave.
The published comparison for this instrument uses both registers.

On the [synthesizer](https://vibes-lab.madfam.io/?port=24&effort=68&mix=0#synthesizer),
start with **Saw**. Listen again with **Pulse**, then **Both**. The slider
sets the pulse share from 0 to 100 percent. **Both** restores equal shares.
Results for the two endpoints and equal mix are available under
**Calibration and evidence**. Other settings use the equal mix as a marked
reference. The lab does not interpolate measurements.

**Play in Nuit One** carries the position, effort and oscillator mix or
reed register into practice. **View in Yantra4D** follows the geometry
of the selected position.

## Compare your own take

Pick the playing position **before** listening. For a guitar comparison,
choose [E3 on the fourth string at the second fret](https://vibes-lab.madfam.io/?port=62#classical-guitar).
Start with a single clean pluck. Keep the microphone, distance, tuning and
playing technique fixed across repeats.

1. Open **Compare your own take**. Use **Choose WAV** to select one isolated
   sound. Include a little quiet time before it. Start playing within the first
   second and leave at least 820 ms after the onset. Use mono or stereo WAV,
   integer PCM at 16, 24 or 32 bits or 32-bit float, from 24 to 192 kHz.
   Files can last 0.9–30 seconds and contain up to 40 MiB.
2. **Hear take** and **Hear model** play the first 820 ms from each detected
   onset. The listening copies have matched RMS levels, a peak limit and a
   short edge taper. Neither the measurements nor the solver use that gain.
   Follow the solid purple and dashed green lines. Each shows 5 ms RMS
   relative to its own maximum. The rise time marks the centre of the first
   block to reach 90% of that maximum.
3. Compare the strongest peaks over the first 320 ms. Check the playing
   position if they differ. A harmonic, a drone or a body resonance can
   dominate even when the string or air column is in tune.
4. Vary the drive, effort or calibration to hear the same take against a
   different response. **Remove take** clears it. Changing instrument or
   playing position also clears it. The model never learns from the file.

**Save comparison** writes a separate JSON report. It includes the model
identity, controls, analysis settings, relative level traces, errors,
source format and a file fingerprint when Web Crypto is available.
The file name and audio stay out of the report, ordinary exports and
offline lab. The browser reads the WAV in this tab without an upload,
microphone or persistent audio store. A saved lab can repeat the
comparison offline when you choose the WAV again.

### What the readings mean

The [recording kit](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench)
uses the same comparison grid. The lab compares the stereo mean of the
current three-second **preview** with the isolated take. The take uses
its first 11 seconds at most. A strong side signal relative to the stereo
mean selects the left channel and raises a warning. The analysis converts
to 48 kHz, applies a 16 Hz high pass, then locates a rise in 3 ms power.
It rejects silence, clipping and insufficient time after onset.

- **Band error** compares the shape of 46 overlapping frequency bands
  from 32.7 Hz to 19.34 kHz. Each frame is normalised before the difference
  in dB is calculated.
- **Level error** compares how the two sounds rise and fade. It uses all
  15 windows centred from 1.5 to 740 ms after onset. Levels are relative
  to each signal's highest window, with a floor of −60 dB.
- **Overlap** is the mean dot product of the normalised amplitude vectors.
  A value close to one means similar spectral balance. Band error and
  overlap use only windows where the recording is above −35 dB.

Both errors are root mean square differences. A single take reflects the
player, instrument, room and signal chain. Use the kit to record setup
details and compare planned repeats. A personal report leaves the public
calibration evidence and the unmeasured design status unchanged.

## Measure the rendered signal

Open [xylophone G5](https://vibes-lab.madfam.io/?port=26#xylophone).
Choose **Show spectrum** below **Partial levels**. Scrub the time slider to
watch the mallet contact give way to the ringing bar. Switch back with
**Show partials** to see the individual components supplied by the model.

On [tabla](https://vibes-lab.madfam.io/?port=2&effort=68#tabla), move
**Time** from 5 to 100 ms to follow the pitch bend after the strike.
The partial plot follows each oscillator at the selected instant.
**Save response** includes this frequency in `instant_hz` and the amplitude
in `gain`. The original `hz` field still identifies the reference mode or,
on a theremin sweep, the moving harmonic. A spectrum covers a time window
and its strongest peak can differ from the instantaneous partial.

- The marker follows the strongest local maximum from 20 Hz to 20 kHz.
  Choose **Hold peak** to track its level as the sound changes. Select
  **Follow peak** to resume the search at each frame.
  A harmonic, a second string or the noise of an impact can dominate.
  This peak alone cannot identify the fundamental.
- **Use drive** copies the current drive frequency to the probe. Select
  another point on the logarithmic axis or type its frequency in hertz.
  The gold marker stays at that frequency while time, effort and drive change.
  Clear the field to follow the peak again.
- A **32 ms** window follows fast changes. **96 ms** is the default.
  **320 ms** helps separate nearby frequencies and resolves more cycles of
  a bass note. The readout shows the interval in milliseconds. At a boundary
  the complete window shifts into the three-second render.
- **Save spectrum CSV** exports every bin from DC through 24 kHz, including
  frequencies outside the plotted range. **Save response** includes the
  current frame, window, peak and probe when this view is active. **Save
  offline lab** retains the selection and recomputes it from the graph.

The input is the rendered left channel at 48 kHz, before playback gain and
WAV quantisation. Changing the WAV export rate leaves this preview unchanged.
The meter subtracts the window mean, applies a [symmetric Hann window](https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.windows.hann.html)
and uses the next power of two at least twice the window length. We divide
the magnitudes by the sum of the window weights and double the interior
positive bins. A full-scale sinusoid centred on an isolated bin reads about
0 dBFS. A zero amplitude has a blank logarithmic level in CSV.

The chart covers −120 to 0 dBFS and retains the maximum bin in each horizontal
pixel. For a local peak above the floor, we use [quadratic interpolation](https://www.dsprelated.com/freebooks/sasp/Quadratic_Interpolation_Spectral_Peaks.html)
of three log magnitudes to estimate its frequency. The probe evaluates the
windowed samples at the requested frequency directly. Zero padding increases
the density of the grid. The time span still limits how well it separates
frequencies. Levels describe this digital simulation. A physical specimen
and a calibrated microphone are needed for room measurements.

## Follow the attack

Open [pan flute G4](https://vibes-lab.madfam.io/?port=0&air=400#pan-flute)
or [reed organ C4](https://vibes-lab.madfam.io/?port=12&air=1400#reed-organ).
**Air rise** changes the time it takes to supply full pressure on 19 wind
and free-reed models. Use the slider for 0–2,000 ms in 10 ms steps. Zero
gives the original attack. The bellows fill exponentially. Other air
gestures follow a half cosine. A shared link starts the inspector at the
end of the rise or 50 ms, whichever comes later. A saved study retains the
exact cursor. During adjustments, the cursor stays still for comparisons.
Listen at the same effort and position.

**Show envelope** works on all 62 instruments. It uses successive 5 ms RMS
windows of the rendered left channel, from the start of the three-second
simulation. Each curve scales to its own maximum. Use the numeric dBFS RMS
reading to compare levels. The button labelled **90% at …** goes to the
centre sample of the first window to reach 90% of that maximum. **Show
cycles** keeps that instant. Change the time by one sample using the arrow
keys on **Time**. No recording is required.

The [exploratory comparison](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench/observations)
covers the oud, celesta, pan flute and reed organ. It uses separate, fixed
conditions. It analyses the stereo mean or one channel after onset detection
and looks for a peak over at most 1.4 seconds. The lab view follows your own
settings and the rendered left channel. Its time can differ from that report.
The pan flute and reed organ examples informed the choice of rise times.
Level errors fell on those recordings while some spectral measures worsened.
No new fitting or independent accuracy claim follows from this exercise.

The [note study](https://github.com/madfam-org/sound-hyperobjects/tree/816d12ee3a386fe73da7c501c1a325f87c3e358a/docs/instruments/bench/notes)
adds 38 comparisons across the bağlama, mandolin and synthesizer. The
mandolin examples come from eight short attacks in one file and use a
210 ms window for level and spectrum. The other two instruments use
740 ms. Rise time uses a separate peak search over 320 ms for the mandolin
and 1,400 ms for the other instruments. Each source lists its rise window
in `rise_window_ms`. The synthesizer
references use a saw patch. The three oscillator settings reuse those
same four recordings. The study lists nine unmatched attempts and two
clipped inputs. Each matched position links to the source, credits and
licence. These exploratory results stay separate from the held-out set.

To compare a physical specimen, [plan a private recording session](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench)
using the exact zero-based port. Save takes locally, outside the checkout.
Vibes requires no microphone for simulated playback.

## What the numbers mean

The assembly, contact map, source graph and compiler identify the model.
A mesh is evidence of dimensions. It cannot establish how a particular
built instrument sounds. Reference observations help estimate level and
spectral response. No audio samples are embedded or fetched by this player.

In the [reference player replay](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/evaluation),
35 of the 50 selected designs and eight companions have matching
examples. Across 478 pairs for the top 50, median spectral error
changes from 13.45 to 9.16 dB and median level error from 8.15 to
4.60 dB with calibration. The xylophone still has higher median
spectral error with calibration. Reference coverage and playing range
vary. Some references describe related instruments or components.

The [current tone and decay replay](https://github.com/madfam-org/sound-hyperobjects/tree/745773b98c104442ad3ba4cceadb35fe78280aaa/docs/instruments/bench/balance)
uses the same positions and the same first 740 ms of each reference.
The adjustment applies to 360 of the 478 ranked comparisons. Across
all 478 the median spectral error falls from 9.16 to 8.73 dB, the
median level error falls from 4.60 to 4.32 dB and median spectral
overlap rises from 0.844 to 0.856. Spectral error falls on 306 pairs,
rises on 54 and stays the same on 118. Of the 35 ranked instruments
with matched pairs, 21 have lower median spectral error and 13 are
unchanged. The recorder's median rises by 0.04 dB. Median level
error rises on six instruments. The other 15 ranked
instruments have no result in this replay.

These are regression checks. The earlier observations helped identify
an octave discrepancy on a viola pluck. After separating the power
estimates for partials and diffuse sound, the player passed the pitch
check for all 47 additional profiles across 28 instruments. This includes
38 profiles on 23 ranked instruments. The adjustment follows the
calibration control.
At zero the player uses the physical response alone. At full calibration,
the strength still depends on the model's confidence for this gesture.

The xylophone, marimba, vibraphone and glockenspiel reuse 24 cases
that helped identify an issue in the mallet decay. Vibes marks these
as rechecks. In a separate [development study](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench/mallets),
the team removed every strike of a pitch before fitting the remaining
pitches. The resulting player lowered band error on 97 of 109 matched
strikes. This study helped choose the correction. It cannot establish
how the change carries over to new recordings.

A [separate test](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench/strikes) compared the published decay
settings on 146 additional CC0 strikes. Of 121 matched attacks, 88 had
lower spectral error with the revision. All 12 bamboo marimba attacks
had higher error. The 740 ms comparison covers 112 strikes, including
three long enough from that marimba. The two windows overlap.

[Grouped comparisons](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench/transfer) cover 44 models.
The fit leaves out a sounding pitch or identified take group, including
other microphones on that take where labels identify them. Of 2,392
cases, 2,193 have an exact position. The reduced fit lowers spectral
error on 2,054 of those relative to the model alone.

The [two-effort study](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench/transfer/effort)
compares four revised models with the previous release. Of 281 matched
development cases, 197 had lower spectral error, 32 higher and 52 the
same. For the 80 reserved comparisons those counts were 55, nine and
16. The direct and clean guitar paths were omitted together at each
pitch. The four reserved guitar regressions were all on firmer clean
notes. The earlier adjustment to noise after the attack applies to nine
pitched models. That adjustment lowered spectral error on 583 of 600
development cases and on 138 of 142 [previously tested cases](https://github.com/madfam-org/sound-hyperobjects/tree/92bd6e3c8fde603daa2d3503355d00079f51c599/docs/instruments/bench/transfer/residual).
The latter are rechecks. Median level error rose from 4.202 to 4.203 dB
in that group.

Under **Calibration and evidence**, choose a position with comparisons.
The main controls, URL, graph and links to Nuit One and Yantra4D follow
that position. The measurements came from fixed test gestures. Changing
the controls cannot change a published result. Use the private take tool
for a comparison with a new recording.

Of the 3,575 available positions, 767 have at least one comparison across
51 designs. For the top 50, that covers 614 of 2,716 positions
on 41 designs. A position without a matched comparison has no score.
All designs remain unmeasured against their own physical specimens.

## Reuse a study

The player and the links to Studio and Nuit follow each change. When you
move through positions quickly, pause briefly before copying the address.
Switching instruments keeps the last position and gesture available with
the browser’s Back button.

Open **Save this study** to choose what to keep.

- **Save offline lab** makes an HTML file with the model, its graph and all
  playing positions. It opens at the same drive frequency, effort, calibration,
  air rise, reed register, oscillator mix, time sample, signal view, element,
  node and export rate.
  Open the file in a current browser with JavaScript and gzip decompression
  enabled. Use **Play model** to listen. No recording or local server is needed.
  Resetting the gesture or choosing **Find vibrating element** overrides the
  saved settings in the current address. Reloading that address keeps those
  choices. Opening the original file again starts with the saved gesture.

- **Node graph** carries the published bytes, including the MIT notice.
- **Compiled program** contains the entire network. Its SHA-256 is over the
  uncompressed canonical JSON including the final newline. The same compiler
  output and MIT player modules are used by Nuit One. Pair files by digest.
- **Save response** captures one drive, effort, contact, calibration, time
  index and partial list. It names the source, program, player and assembly.
  Compare `settings.contact` with `applied_contact` to see when a grip or
  technique changes the point. The latter is a fraction, or null for a
  drive without an adjustable point. `fit_tag` identifies the response,
  `fit_amount` gives its effective weight and `balanced` says whether the
  additional tone and decay adjustment ran. With no fit the three values
  are null, zero and false. The WAV metadata carries the same fields.
  Air-driven gestures include any nonzero rise in `settings.airRiseMs`.
  On the reed organ, `settings.register` is false for main reeds alone.
  For the synthesizer, `settings.oscillatorMix` is the pulse fraction from
  0 to 1. A zero value preserves the saw-only setting.
- **Save 24-bit WAV** renders anew at 48, 96 or 192 kHz. It stores the
  settings, programme identity and source link in the WAV info chunk.
  A higher output rate changes sampling density. The physical model and
  its audible bandwidth still determine which frequencies are present.
  The [export-rate study](https://github.com/madfam-org/sound-hyperobjects/tree/816d12ee3a386fe73da7c501c1a325f87c3e358a/docs/instruments/bench/rates)
  compares the same gesture at all three rates on 207 selected positions.
  The player gives the noise process a fixed 48 kHz time base so that
  changing the export rate preserves the excitation. The higher-rate
  oscillators still run at the requested rate.

The existing two guitar pluck studies keep their `instrument.sound.v1` bank
and tuning range. A performance program is a separate data type. Recording
comparisons remain available on the [recording studies](listening.md).

## Take a collection offline

In [Physical models](https://vibes-lab.madfam.io/?source=physical),
clear any search and choose **Save all 62 models offline**. This
[download](https://vibes-lab.madfam.io/api/v1/instruments?view=collection)
contains every position, graph and program in the physical collection.

From a [local checkout](../README.md#run-locally), choose instrument slugs
in display order. The first opens at its reference position. Switch models
with **Physical model**. Only the selected instrument is unpacked.

```sh
export PYTHONPATH=vendor/spec/src
.venv/bin/python portable.py classical-guitar qanun tabla --out ../trio.html
.venv/bin/python portable.py --top-50 --out ../fifty.html
.venv/bin/python portable.py --all --out ../collection.html
```

Each command writes a new file and refuses to overwrite an existing one.
The full collection includes twelve companion instruments. Use
**Open in Vibes Lab** to return to the same playing position online.
External links to the design, source notes and Nuit One also need a connection.

Each HTML file carries the MIT graphs, the solver and the Vibes source and
notices. The same thirteen modules run inside the file. The packager resolves
their fixed imports for local playback. The browser checks each compressed
object and the uncompressed program with SHA-256 when Web Crypto is available.
Keep the release hashes separately to verify a file from another computer.

## API

`GET /api/v1/instruments` returns the sound commons and compiler commits
and the model directory. For each row `source` identifies the original
graph, `sha256` identifies the compiled program and `assembly` names the
public solid commons commit. `start` is the zero-based preview position.
`observations` counts calibration inputs, separate from `validation.pairs`.
Where `validation.replay` is true, the first results informed further
work on the player. The optional `development` summary counts different
recordings, with one pitch omitted at a time. `comparison` covers the
separate exploratory sources. The build checks the nine reference
modules against their historical report hashes. A `balance` entry also
checks the gesture layer, its profile table and both comparison files.
It reports the applicable articulations and how many comparisons
improved, stayed equal or worsened in the new replay. In
`evidence.positions`, `reserved` keeps the earlier fitted result and
`balanced` identifies the corresponding replay at the same position.
These measurements use the fixed test gestures and do not follow edits
to the controls.

The theremin's `moving_range` reports pitch coverage of six CC0 sound
effects by realtheremin. The [source ledger and method](https://github.com/madfam-org/sound-hyperobjects/tree/745773b98c104442ad3ba4cceadb35fe78280aaa/docs/instruments/bench/aerial)
describe 28 spans. Of 4,995 estimates, 4,703 fall in the modeled range,
170 below and 122 above. In 1,175 windows the estimate differs from the
dominant peak by over 50 cents. Treat these counts as descriptive. The
recordings have no measured hand distances and supply neither calibration
targets nor a reference score at any fixed position.

`evidence.positions` maps zero-based position numbers to measurements
from each available study. Each entry contains a count and the medians
`bands_db`, `level_db` and `overlap` for the tested response. Keep these
sets distinct. `reserved` uses the earlier complete fit, `balanced` the
current response on the same positions where a model has a new fit, `omitted` the
reduced development fit and `exploratory` the additional instrument
study. `strikes` and `longer` refer to the revised decay through 210 and
740 ms respectively. A strike can appear in both. An absent key means
no measurement. `evidence.omission` and `evidence.strikes` summarise
the whole model. The build verifies the CSV digests, compiled program
and graph before binding the evidence.

Use `evidence.techniques[tag].positions` to compare one articulation of a
note when a report contains multiple techniques. Electric guitar uses
`evidence.signals` for its two paths. The panel follows the technique of
the selected gesture, including the natural event of each drum, tabla or
tambourine position. At trumpet position 6 the reserved trials used a
mute. They do not establish the error of the open trumpet at that pitch.
The instrument totals continue to pool the original observations.

Add `?slug=classical-guitar` for the program, `&view=graph` for the
original graph, `&view=nodes` for its topology or `&view=player` for the
offline HTML at the reference position. The download carries the program's
digest in `X-Vibes-Program` and solver revision in `X-Vibes-Player`.
The web interface verifies both before adding the controls locally.
The index separates `revision` (graph release, shared with the geometry packs)
from `player_revision` (the compatible solver and experimental notes).

Use `?view=collection` alone to request all physical models in one
file. HEAD returns `X-Vibes-Models` and `X-Vibes-Bytes` without reading
the compressed objects. A GET streams one object at a time.

In the program, `instrument.ports[i].sources` indexes `instrument.systems`. The topology’s
`elements` array maps the same indices to node IDs. It follows compiler
references through the parallel sockets. File order and name prefixes
are immaterial. Graph and program transfers support gzip.

The browser loads nine reference modules from `/instruments/player/`
and four gesture modules from `/instruments/playing/`. Only the lab
serves them. See the [reference player](https://github.com/madfam-org/sound-hyperobjects/tree/main/docs/instruments/player),
the [gesture player](https://github.com/madfam-org/sound-hyperobjects/tree/main/docs/instruments/playing)
and the [compiler](https://github.com/madfam-org/hyperobjects-spec/tree/e13c4e7f87bc246eda9b32d32227d8ffb1f41d58/src/hyperobjects_sound).
Release preparation compiles each program once. It keeps per-object
digests and a compact directory in memory. No scientific runtime or
3D engine runs in a request handler.
