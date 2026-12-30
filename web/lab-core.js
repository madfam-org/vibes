// SPDX-License-Identifier: AGPL-3.0-only
// Lab controls and sample clock shared with the portable physical player.
const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id, el]));
const short = value => Number(value.toFixed(3)).toLocaleString('en-US', {maximumFractionDigits: 3});

function element(type, className, text) {
  const el = document.createElement(type);
  el.className = className;
  el.textContent = text;
  return el;
}

function status(text = '') {
  ui.status.textContent = text;
  ui.status.hidden = !text;
}

function download(name, value) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(value instanceof Blob ? value : new Blob([JSON.stringify(value, null, 2)], {type:'application/json'}));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

let context, active, quietUntil = 0;

function stopPreview() {
  if (active) {
    const {button, original, abort, node, gain} = active;
    active = null;
    abort.abort();
    if (node) {
      node.onended = null;
      const now = context.currentTime;
      quietUntil = now + 0.005;
      gain.gain.setValueAtTime(1, now);
      gain.gain.linearRampToValueAtTime(0, quietUntil);
      node.stop(quietUntil);
    }
    if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed','false');
    button.removeAttribute('aria-busy');
    button.textContent = original;
  }
  ui.audioError.hidden = true;
}

async function playPreview(button, render) {
  const current = active?.button === button;
  stopPreview();
  if (current) return;
  const session = {button, original:button.textContent, abort:new AbortController()};
  const signal = session.abort.signal;
  active = session;
  button.textContent = 'Stop';
  button.setAttribute('aria-pressed','true');
  button.setAttribute('aria-busy','true');
  try {
    context ??= new AudioContext();
    const [,sound] = await Promise.all([context.resume(), render(signal,context.sampleRate)]);
    if (signal.aborted) return;
    const {channels,rate,label} = sound;
    const buffer = context.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
    const node = context.createBufferSource(), gain = context.createGain();
    node.buffer = buffer;
    node.connect(gain).connect(context.destination);
    node.onended = () => {
      if (active === session) {
        session.node = null;
        stopPreview();
      }
    };
    button.removeAttribute('aria-busy');
    const start = Math.max(quietUntil,context.currentTime);
    node.start(start);
    if (button === ui.pPlay) Physical.playing(context,start,signal);
    session.node = node;
    session.gain = gain;
    if (ui.audition?.contains(button)) {
      inspectPreview(channels, rate, label);
    }
  } catch (error) {
    if (signal.aborted) return;
    stopPreview();
    ui.audioError.textContent = error.message || 'Audio unavailable. Check browser playback settings.';
    ui.audioError.hidden = false;
  }
}
