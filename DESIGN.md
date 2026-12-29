---
name: Vibes
description: MADFAM Garden Block for the sound commons and vibration lab.
colors:
  purple: "#58326f"
  ink: "#111"
  meadow: "#dcefd9"
  gold: "#eebc15"
  lilac: "#e9def1"
  forest: "#1b5322"
  white: "#fff"
  gold-hover: "#f7ce40"
  focus: "#1f63ad"
  error: "#75203a"
  row-hover: "#f5f9f3"
  row-divider: "#cdc6d0"
  terms: "#49414e"
  placeholder: "#63596b"
  disabled: "#eee"
  disabled-text: "#595959"
typography:
  wordmark:
    fontFamily: "Amarante, serif"
    fontSize: "34px"
    fontWeight: 400
  display:
    fontFamily: "Amarante, Georgia, serif"
    fontSize: "clamp(52px, 6.5vw, 92px)"
    fontWeight: 400
    lineHeight: 1.01
    letterSpacing: "-0.024em"
  headline:
    fontFamily: "Amarante, Georgia, serif"
    fontSize: "clamp(38px, 4vw, 58px)"
    fontWeight: 400
    lineHeight: 1.14
  title:
    fontFamily: "Amarante, Georgia, serif"
    fontSize: "26px"
    fontWeight: 400
    lineHeight: 1.14
  body:
    fontFamily: "Figtree, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Figtree, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.4
  search:
    fontFamily: "Figtree, sans-serif"
    fontSize: "17px"
    fontWeight: 500
  study:
    fontFamily: "Figtree, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.4
  reading:
    fontFamily: "Figtree, sans-serif"
    fontSize: "15px"
    fontWeight: 600
  help:
    fontFamily: "Figtree, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "8px"
  node: "9px"
  panel: "10px"
spacing:
  control-gap: "10px"
  field-inset: "12px"
  pair-gap: "16px"
  toolbar-gap: "24px"
components:
  header:
    backgroundColor: "{colors.purple}"
    textColor: "{colors.white}"
  button-open:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "14px 20px"
  button-open-hover:
    backgroundColor: "{colors.gold-hover}"
  input-search:
    textColor: "{colors.ink}"
    typography: "{typography.search}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
    width: "100%"
  field:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  family-active:
    textColor: "{colors.purple}"
    typography: "{typography.label}"
    padding: "0 3px 6px"
  button-preview:
    backgroundColor: "{colors.lilac}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "6px 10px"
  button-preview-active:
    backgroundColor: "{colors.gold}"
  button-preview-disabled:
    backgroundColor: "{colors.disabled}"
    textColor: "{colors.disabled-text}"
  graph:
    backgroundColor: "{colors.meadow}"
    rounded: "{rounded.panel}"
  node:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.node}"
    padding: "10px 3px"
  node-output:
    backgroundColor: "{colors.lilac}"
  node-selected:
    backgroundColor: "{colors.gold}"
  button-export:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.panel}"
    padding: "12px 15px"
    width: "100%"
  button-export-hover:
    backgroundColor: "{colors.gold-hover}"
  button-export-disabled:
    backgroundColor: "{colors.lilac}"
  button-reset:
    textColor: "{colors.purple}"
    typography: "{typography.label}"
    padding: "0"
---

# Vibes design

## Overview

Use MADFAM's Garden Block system across both pages. The landing page at
[vibes.madfam.io](https://vibes.madfam.io/) introduces simulated vibration and
gives visitors a clear link to the [lab](https://vibes-lab.madfam.io/).
In the lab, a maker should be able to connect a change in physical length
to a change in the spectrum and identify the node that caused it.

## Colors

| Token | Role |
| --- | --- |
| Purple | Header, waveform, quantitative labels, study links and the active family |
| Ink | Text, borders, graph wires and arrowheads |
| Meadow | Landing introduction, dotted graph surface and the row playing a preview |
| Gold | Selected node, primary export action, lab link and active preview |
| Lilac | Resonator and envelope nodes, idle preview and disabled export |
| Forest | Spectrum bars, range control and hovered study links |
| White | Page, fields, unselected input nodes and text in the purple header |

Keyboard focus uses a blue outline with a 3 px offset. In the header the
outline is gold. Errors use the same dark red in the lab and the preview list.

## Typography

Use Amarante for the wordmark, page title, diagram title and plot titles.
Set controls, help and readings in Figtree with tabular numbers. The local
WOFF2 files carry the [Amarante](notices/amarante-OFL.txt) and
[Figtree](notices/figtree-OFL.txt) font notices.

The landing title uses the display size. At 840 px and below it scales from
43 to 70 px with the viewport. In the lab, the page title uses the headline
size and the graph and plot headings use the title size. At 620 px and below
the wordmark drops to 29 px and lab section titles drop to 23 px.

Study links are bold and their keywords use medium weight. At 740 px and
below those labels use 18 px and 14 px respectively. Keep quantities next to
their units. Use semibold for the values beside the plot titles.

## Layout

The landing content occupies 90% of the viewport up to 1220 px. At 840 px
and below the illustration moves under the introduction and family links
use two columns. Lab content occupies 92% of the viewport up to 1330 px.

Keep the controls left of the signal graph, then move them above it at
960 px. At 620 px and below, follow the same edges vertically and stack
the plots. In the results list, the weights disappear at 960 px. At 740 px
and below the name, preview, family and frequency occupy two rows.

## Components

### Navigation and controls

Use white links on the purple header. Hover turns them gold. The lab link on
the landing page and the primary export button share a 2 px ink border and
lighter gold hover state. Keep reset and secondary actions underlined.
Search and number fields have a minimum height of 46 px. The number field
shows focus around the whole value, including the unit.

### Lab interaction

The lab opens on a searchable list. Variety alternates families and sound
names. Visitors can filter by family or source, order results by name,
frequency or mode count and preview a single simulated sound. Opening a
name shows its graph. Keep the filters and search when they return.
Show recording credits above the graph. Give the dataset its own credit
and licence link when these differ from the recording.
The active family has a purple underline. The preview triangle changes to a
square during playback and the button reads “Stop”.

Show the simulation status beside the title. Selecting a node shows its
resolved value and its effect on the response. Use real buttons with visible
focus and a pressed state. The gold node has a thin ink outline that changes
to a 3 px blue outline on keyboard focus. Provide the numeric mode table
alongside the plots.

Disable export while recomputing or on an invalid entry. Preserve the user's
inputs so they can make a correction. Use a bank for the guitar and a single
response for free input. Vibes previews one short simulation at a time, only
on request. Musical playback, practice and transport controls belong to Nuit One.

Boundary — [public ecosystem contracts](https://github.com/madfam-org/solarpunk-foundry).
