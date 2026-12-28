# Vibes

## Platform

Web. Vibes serves the vibration and frequency lab at vibes.madfam.io.

## Users and task

Makers inspect a sound complex on an instrument twin, trace its graph and vary the reference frequency. A maker can also inspect a free excitation in hertz without an instrument. The handoff to a musician is a sound bank. Nuit.one owns the musical session and its audio clock.

## Stack

The browser lab and same-origin API use the existing Python tooling. Python reads the shared graph pack and instrument twin. The browser draws values and connections from that response. No upload, microphone, cookies or third-party requests are required.

## Constraints

A simulation must remain visibly distinct from a measurement. Use the MADFAM site's existing visual system for this lab. Design for keyboard, touch and a narrow screen. Keep an equivalent numeric reading alongside the diagram.

Boundary — [public ecosystem contracts](https://github.com/madfam-org/solarpunk-foundry). No production state.
