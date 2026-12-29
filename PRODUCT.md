# Vibes

## Platform

Web. [Vibes](https://vibes.madfam.io/) introduces the sound commons. The
[vibration lab](https://vibes-lab.madfam.io/) is the workspace for simulation
and export. Its read-only API shares the lab origin.

## Users and task

Visitors use the landing page to understand what a sound graph does and open
the lab. Visitors browse instruments, nature, human voices and animals. They
can preview one simulated signal and follow it to the original graph.
Makers inspect a sound complex on an instrument twin, trace its graph
and vary the reference frequency. They can also inspect a free excitation in
hertz without an instrument. The handoff to a musician is a sound bank.
[Nuit One](https://nuit.one/) owns musical playback, practice and the audio clock.

## Stack

One Enclii service serves `web/landing.html` and `web/index.html` by hostname.
Python reads the shared graph pack and instrument twin. The lab draws values
and connections from the API response. No upload, microphone, cookies or
third-party requests are required.

## Constraints

A simulation must remain visibly distinct from a measurement. Use MADFAM's
visual system on both pages. Design for keyboard, touch and a narrow screen.
Keep an equivalent numeric reading alongside the lab diagram.

Boundary — [public ecosystem contracts](https://github.com/madfam-org/solarpunk-foundry). No production state.
