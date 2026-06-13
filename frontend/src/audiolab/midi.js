// Web MIDI input for the audio lab, tuned for the Akai MPK Mini (mk3) but
// remappable to anything via MIDI-learn. Knob CCs bind to knob SLOTS (0-7),
// not params, so hardware knobs follow the active bank. Pad notes bind to
// action ids. Mapping persists in localStorage.

const DEFAULT_STORAGE_KEY = 'fpvsim.audiolab.midi';

// MPK Mini mk3 factory program: knobs K1-K8 = CC 70..77, pad bank A = notes
// 36..43 (ch 10), keys elsewhere. Wrong out of the box? Use learn.
export const DEFAULT_MAP = {
  knobs: { 70: 0, 71: 1, 72: 2, 73: 3, 74: 4, 75: 5, 76: 6, 77: 7 },
  pads: {
    36: 'playpause', 37: 'restart', 38: 'recallA', 39: 'recallB',
    40: 'storeA', 41: 'storeB', 42: 'bank', 43: 'reset',
    44: 'refToggle', // pad bank B, pad 1
  },
};

export const PAD_ACTIONS = [
  { id: 'playpause', label: 'Play / Pause' },
  { id: 'restart', label: 'Restart' },
  { id: 'recallA', label: 'Recall A' },
  { id: 'recallB', label: 'Recall B' },
  { id: 'storeA', label: 'Store A' },
  { id: 'storeB', label: 'Store B' },
  { id: 'bank', label: 'Bank A/B' },
  { id: 'reset', label: 'Reset params' },
  { id: 'refToggle', label: 'Ref / Synth' },
];

export class MidiInput {
  /**
   * handlers: onKnob(slot, value01), onPad(actionId), onNoteOn(note, vel01),
   * onNoteOff(note), onBend(-1..1), onActivity(text), onStatus(text, ok),
   * onMapChanged().
   */
  constructor(handlers, { storageKey = DEFAULT_STORAGE_KEY, defaultMap = DEFAULT_MAP } = {}) {
    this.h = handlers;
    // Separate localStorage key per lab (audio vs filter) so their MIDI maps
    // don't collide; `defaultMap` lets a lab seed its own pad action ids.
    this.storageKey = storageKey;
    this.defaultMap = defaultMap;
    this.map = this.loadMap();
    this.learning = null; // {kind: 'knob'|'pad', slot|action}
    this.inputs = [];
  }

  loadMap() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
      if (saved && saved.knobs && saved.pads) return saved;
    } catch { /* fall through to defaults */ }
    return JSON.parse(JSON.stringify(this.defaultMap));
  }

  saveMap() {
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.map)); } catch { /* quota */ }
    this.h.onMapChanged?.();
  }

  /// CC bound to a knob slot (for display), or null.
  ccForSlot(slot) {
    for (const [cc, s] of Object.entries(this.map.knobs)) {
      if (s === slot) return Number(cc);
    }
    return null;
  }

  noteForAction(actionId) {
    for (const [note, a] of Object.entries(this.map.pads)) {
      if (a === actionId) return Number(note);
    }
    return null;
  }

  /// Arm learn; the next CC (knob) or note-on (pad) binds the control.
  learnKnob(slot) { this.learning = { kind: 'knob', slot }; }
  learnPad(actionId) { this.learning = { kind: 'pad', actionId }; }
  cancelLearn() { this.learning = null; }

  async connect() {
    if (!navigator.requestMIDIAccess) {
      this.h.onStatus?.('MIDI: unsupported browser', false);
      return;
    }
    try {
      const access = await navigator.requestMIDIAccess();
      const attach = () => {
        this.inputs = [...access.inputs.values()];
        for (const input of this.inputs) input.onmidimessage = (e) => this.onMessage(e);
        const names = this.inputs.map((i) => i.name).join(', ');
        this.h.onStatus?.(this.inputs.length ? `MIDI: ${names}` : 'MIDI: no device', this.inputs.length > 0);
      };
      access.onstatechange = attach;
      attach();
    } catch (err) {
      this.h.onStatus?.(`MIDI: ${err.message}`, false);
    }
  }

  onMessage(e) {
    const [status, d1, d2] = e.data;
    const type = status & 0xf0;

    if (type === 0xb0) { // control change
      this.h.onActivity?.(`midi: CC ${d1} = ${d2}`);
      if (this.learning?.kind === 'knob') {
        for (const cc of Object.keys(this.map.knobs)) {
          if (this.map.knobs[cc] === this.learning.slot) delete this.map.knobs[cc];
        }
        this.map.knobs[d1] = this.learning.slot;
        this.learning = null;
        this.saveMap();
        return;
      }
      const slot = this.map.knobs[d1];
      if (slot !== undefined) this.h.onKnob?.(slot, d2 / 127);
      else if (d1 === 1) this.h.onActivity?.(`midi: mod wheel ${d2} (unassigned)`);
      return;
    }

    if (type === 0x90 && d2 > 0) { // note on
      this.h.onActivity?.(`midi: note ${d1} vel ${d2}`);
      if (this.learning?.kind === 'pad') {
        for (const n of Object.keys(this.map.pads)) {
          if (this.map.pads[n] === this.learning.actionId) delete this.map.pads[n];
        }
        this.map.pads[d1] = this.learning.actionId;
        this.learning = null;
        this.saveMap();
        return;
      }
      const action = this.map.pads[d1];
      if (action) this.h.onPad?.(action);
      else this.h.onNoteOn?.(d1, d2 / 127);
      return;
    }

    if (type === 0x80 || (type === 0x90 && d2 === 0)) { // note off
      if (!this.map.pads[d1]) this.h.onNoteOff?.(d1);
      return;
    }

    if (type === 0xe0) { // pitch bend (MPK joystick X)
      const bend = ((d2 << 7) | d1) / 8192 - 1; // -1..1
      this.h.onBend?.(bend);
    }
  }
}
