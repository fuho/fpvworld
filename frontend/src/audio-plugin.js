// Standardized WAM-2 / VST-style audio plugin descriptor, parameter scaling,
// formatting, and versioned patch serialization shared across Web Audio engines
// (Motor Synth, Wind Synth, and Audio Lab's DAW-style rack).

export const PATCH_SCHEMA = 'fpvsim.vst-patch.v1';

export function clampParam(meta, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return meta.def;
  return Math.max(meta.min, Math.min(meta.max, value));
}

/// Convert a real parameter value into a normalized [0, 1] rotary/automation
/// position, honouring logarithmic taper for frequency and delay controls.
export function normalizeParam(meta, value) {
  const v = clampParam(meta, value);
  const span = meta.max - meta.min;
  if (!(span > 0)) return 0;
  if (meta.curve === 'log' && meta.min > 0 && meta.max > meta.min) {
    return Math.log(v / meta.min) / Math.log(meta.max / meta.min);
  }
  return (v - meta.min) / span;
}

/// Convert a normalized [0, 1] rotary/MIDI position back into physical units.
export function denormalizeParam(meta, norm01) {
  const n = Number.isFinite(norm01) ? Math.max(0, Math.min(1, norm01)) : 0;
  if (meta.curve === 'log' && meta.min > 0 && meta.max > meta.min) {
    return clampParam(meta, meta.min * Math.pow(meta.max / meta.min, n));
  }
  return clampParam(meta, meta.min + n * (meta.max - meta.min));
}

/// Format a parameter value with crisp DAW/VST unit readouts.
export function formatParamValue(meta, value) {
  const v = clampParam(meta, value);
  switch (meta.unit) {
    case 'Hz':
      return v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`;
    case 'ms':
      return `${v.toFixed(1)} ms`;
    case 'm/s':
      return `${v.toFixed(1)} m/s`;
    case '%':
      return `${Math.round(v * 100)}%`;
    case 'Q':
      return `Q ${v.toFixed(2)}`;
    case 'dB':
      return `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`;
    default: {
      const span = meta.max - meta.min;
      return span < 0.2 ? v.toFixed(3) : v.toFixed(2);
    }
  }
}

/// Serialize a plugin's live parameters into a portable VST-style patch object.
export function serializePatch(descriptor, values, name = 'Init') {
  const params = {};
  for (const meta of descriptor.parameters) {
    params[meta.id] = clampParam(meta, values?.[meta.id]);
  }
  return {
    schema: PATCH_SCHEMA,
    pluginId: descriptor.id,
    pluginVersion: descriptor.version,
    name: String(name || 'Untitled').slice(0, 48),
    params,
  };
}

/// Parse & validate a serialized patch against a plugin descriptor.
/// Accepts either full VST patch format or a flat `{ id: number }` map for
/// backwards compatibility with older Audio Lab presets.
export function deserializePatch(raw, descriptor) {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!obj || typeof obj !== 'object') throw new Error('Invalid patch JSON');
  if (obj.pluginId && obj.pluginId !== descriptor.id) {
    throw new Error(`Patch is for ${obj.pluginId}, not ${descriptor.id}`);
  }
  const source = obj.params && typeof obj.params === 'object' ? obj.params : obj;
  const params = {};
  let matched = 0;
  for (const meta of descriptor.parameters) {
    if (typeof source[meta.id] === 'number' && Number.isFinite(source[meta.id])) {
      params[meta.id] = clampParam(meta, source[meta.id]);
      matched++;
    } else {
      params[meta.id] = meta.def;
    }
  }
  if (matched === 0) throw new Error(`No matching parameters for ${descriptor.name}`);
  return { name: String(obj.name || 'Imported').slice(0, 48), params };
}
