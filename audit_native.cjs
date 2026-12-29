// SPDX-License-Identifier: AGPL-3.0-only
// Separate process for synthesis. Input is one program per line, with no
// recording descriptor, filesystem path or provenance. Return planar floats.
const {createInterface} = require('node:readline');
const {endianness} = require('node:os');
const {once} = require('node:events');
const native = require('./web/native.js');
const {previewSamples} = require('./web/preview.js');
const {level} = require('./web/spectral.js');

async function send(channels) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(channels.length,0);
  header.writeUInt32LE(channels[0].length,4);
  process.stdout.write(header);
  for (const channel of channels) {
    const bytes = Buffer.from(channel.buffer, channel.byteOffset, channel.byteLength);
    if (endianness() !== 'LE') bytes.swap32();
    if (!process.stdout.write(bytes)) await once(process.stdout,'drain');
  }
}

(async () => {
  for await (const line of createInterface({input:process.stdin, crlfDelay:Infinity})) {
    const {graph, modal, study} = JSON.parse(line);
    const model = native.render(native.prepare(graph), 44100);
    const probe = previewSamples(modal, study, 44100);
    const gain = level([probe]);
    for (let i = 0; i < probe.length; i++) probe[i] *= gain;
    await send(model);
    await send([probe]);
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
