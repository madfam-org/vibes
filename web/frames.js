// SPDX-License-Identifier: AGPL-3.0-only
// Explore stored layer values before playback. The cursor stays at the closest
// available time when switching layers, including gaps between transient events.
'use strict';
const inspectLayer = (() => {
  let lastGraph, lastNode, position = 0;
  const cell = (element, label) => {
    const item = document.createElement(element);
    if (Array.isArray(label)) {
      item.append(label[0],cell('span',label[1]));
    } else item.textContent = label;
    if (element === 'th') item.scope = 'col';
    return item;
  };
  const number = value => value === null ? 'Silent' : String(Number(value.toFixed(2)));
  const db = value => value === null ? 'Silent' : number(value)+'\u00a0dB';
  const tone = value => value.db === null ? 'Silent' : [db(value.db),Number(value.degrees.toFixed(1))+'°'];

  return (ui, graph, node, name) => {
    if (lastGraph === graph && lastNode === node) return;
    if (lastGraph !== graph) {
      position = .1;
      ui.layerData.open = false;
    }
    lastGraph = graph;
    lastNode = node;
    const layer = ['sinusoids','transients','noise_bands','contour'].includes(node.type)
      ? NativeSound.readLayer(graph,node.id) : null;
    ui.layerData.hidden = !layer?.count;
    if (ui.layerData.hidden) {
      ui.layerData.open = false;
      ui.frameCursor.oninput = ui.allValues.onclick = null;
      ui.frameValues.replaceChildren();
      return;
    }

    const {key, channels, count, center, nearest, at} = layer;
    const noise = key === 'texture', dynamics = key === 'motion';
    const event = key === 'attacks';
    const labels = channels === 2 ? ['Left','Right'] : ['Mono'];
    const columns = dynamics ? ['Samples','Level','Target RMS']
      : noise ? ['Band (Hz)',...labels.map(ch => ch+' (dB)'),...(channels === 2 ? ['Coherence'] : [])]
      : ['Frequency',...labels.map(ch => ch+' level · phase')];
    ui.frameTable.dataset.kind = key;
    ui.layerHeading.textContent = name+' · Read stored values';
    ui.frameLabel.textContent = event ? 'Attack time' : 'Frame center';
    ui.frameCursor.max = count-1;
    ui.frameCursor.value = nearest(position);
    ui.frameCursor.disabled = count === 1;
    ui.frameHelp.textContent = dynamics
      ? 'The stored level and the attack ramp set one RMS target for the frame. Sample ranges exclude the end.'
      : noise
        ? 'Band levels shape the seeded noise at the reference drive.'+
          (channels === 2 ? ' Coherence runs from −1 for opposite motion to +1 for matching motion.' : '')
        : 'Oscillator values at the reference drive, before dynamics or layer edits.'+
          (key === 'steady' ? ' The resonator also shapes these levels.' : '');
    const head = document.createElement('tr');
    head.append(...columns.map(label => cell('th',label)));
    ui.frameColumns.replaceChildren(head);
    let expanded = false;

    function display() {
      const frame = ui.frameCursor.valueAsNumber;
      const values = at(frame);
      const time = (1000*center(frame)).toFixed(2)+' ms';
      const detail = [time,(frame+1).toLocaleString('en-US')+' of '+count.toLocaleString('en-US')].join(' · ');
      ui.framePosition.textContent = detail;
      ui.frameCursor.setAttribute('aria-valuetext',detail);
      ui.frameValues.replaceChildren();
      if (!values.length) {
        const tr = document.createElement('tr');
        const empty = cell('td','No oscillators in this frame.');
        empty.colSpan = columns.length;
        tr.append(empty);
        ui.frameValues.append(tr);
      }
      for (const row of values.slice(0,expanded ? values.length : 5)) {
        const cells = dynamics
          ? [row.start+'–'+row.end, db(row.db),Number(row.rms.toPrecision(4)).toString()]
          : noise
            ? [Math.round(row.low)+'–'+Math.round(row.high),...row.db.map(number),
              ...(channels === 2 ? [row.coherence.toFixed(2)] : [])]
            : [row.hz+' Hz',...row.controls.map(tone)];
        const line = document.createElement('tr');
        line.append(...cells.map(value => cell('td',value)));
        ui.frameValues.append(line);
      }
      ui.allValues.hidden = values.length <= 5;
      ui.allValues.textContent = expanded ? 'Show first five' : 'Show all '+values.length+(noise?' bands':' oscillators');
      ui.allValues.setAttribute('aria-expanded',String(expanded));
    }
    ui.frameCursor.oninput = () => {
      position = center(ui.frameCursor.valueAsNumber);
      display();
    };
    ui.allValues.onclick = () => {
      expanded = !expanded;
      display();
    };
    display();
  };
})();

// A portable file uses a compact selector in place of the lab's node diagram.
function connectLayerPicker(ui, graph) {
  const end = graph.nodes.find(node => node.id === graph.outputs.voice);
  const choice = ui.layerChoice;
  choice.value = 'steady';
  const attacks = graph.nodes.find(node => node.type === 'transients');
  choice.querySelector('[value="attacks"]').disabled = !attacks?.params.events.length;
  choice.onchange = () => {
    const node = graph.nodes.find(n => n.id === end.inputs[choice.value]);
    inspectLayer(ui,graph,node ?? end,choice.selectedOptions[0].textContent);
    ui.layerHeading.textContent = 'Inspect stored layer values';
  };
  choice.onchange();
}
