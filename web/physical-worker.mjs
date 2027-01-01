// SPDX-License-Identifier: AGPL-3.0-only
// Use the exact same complete, offline-capable solver as the instrument player.
import {prepareGesture} from '/instruments/playing/gesture.mjs';
import {Renderer, wav} from '/instruments/player/audio.mjs';

self.onmessage = ({data}) => {
  try {
    const {program, port, settings, file, early} = data;
    const renderer = new Renderer(prepareGesture(program,port,settings));
    // Publish the actual opening samples while the rest of the decay renders.
    // A single continuous renderer preserves phase, filters and seeded noise.
    let channels;
    if (early && !file) {
      // Include both edges of the longest (100 ms) trace centred at 50 ms.
      const prefix = renderer.read(Math.round(0.10*settings.rate)+2);
      self.postMessage({prefix:prefix[0]});
      const rest = renderer.read(renderer.remaining);
      channels = rest.map((tail,i) => {
        const ch = new Float32Array(tail.length+prefix[i].length);
        ch.set(prefix[i]);
        ch.set(tail,prefix[i].length);
        return ch;
      });
    } else channels = renderer.read(renderer.remaining);
    if (file) {
      const pcm = wav(channels,settings.rate);
      self.postMessage({pcm},[pcm.buffer]);
    } else {
      let peak = 0;
      for (const samples of channels) for (const value of samples) peak = Math.max(peak,Math.abs(value));
      if (!Number.isFinite(peak)) throw Error('Invalid output.');
      self.postMessage({channels,peak},channels.map(ch => ch.buffer));
    }
  } catch (error) {
    self.postMessage({error:error.message || 'Could not solve this position.'});
  }
};
