use living_world_phase0::{
    atlas_live, r1_materials, r2_biosphere, r3_evolution, r4_transport, r5a_earthworks,
    r6_morphology, r7_grammars, r8_realization, scale_bridge,
};
use std::env;
use std::fmt::Write as FmtWrite;
use std::fs;
use std::path::Path;

fn b64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = if chunk.len() > 1 { chunk[1] as usize } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as usize } else { 0 };
        out.push(TABLE[b0 >> 2] as char);
        out.push(TABLE[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((b1 & 0x0f) << 2) | (b2 >> 6)] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[b2 & 0x3f] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn emit_workbench(out_path: &str) {
    let (nodes, _) = r3_evolution::load_atlas_macro_nodes();
    let base_cfg = r3_evolution::EvolutionConfig::default();
    let scenarios: Vec<(&str, r3_evolution::EvolutionConfig)> = vec![
        ("Baseline", base_cfg),
        (
            "Resource Scarce (0.25x)",
            r3_evolution::EvolutionConfig {
                resource_mult: 0.25,
                ..base_cfg
            },
        ),
        (
            "High Trade Openness (0.85)",
            r3_evolution::EvolutionConfig {
                initial_traits: [0.50, 0.85, 0.50, 0.60],
                drift_rate: 0.002,
                ..base_cfg
            },
        ),
        (
            "Low Stewardship Boom-Bust (0.20)",
            r3_evolution::EvolutionConfig {
                initial_traits: [0.60, 0.55, 0.20, 0.55],
                drift_rate: 0.002,
                ..base_cfg
            },
        ),
        (
            "High Shocks (1.30)",
            r3_evolution::EvolutionConfig {
                shock_amp: 1.30,
                ..base_cfg
            },
        ),
    ];

    // Sort canonically by node.id to match simulate_millennia ordering.
    let mut sorted_nodes = nodes.clone();
    sorted_nodes.sort_by_key(|n| n.id);

    let mut json = String::with_capacity(2_300_000);
    json.push_str("{\"nodeCount\":");
    let _ = write!(json, "{},\"nodes\":[", sorted_nodes.len());
    let qu8 = |v: f64| libm::floor(v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
    for (i, n) in sorted_nodes.iter().enumerate() {
        if i > 0 {
            json.push(',');
        }
        let _ = write!(
            json,
            "[{},{:.2},{:.2},{:.0},{},{},{},{},{},{},{}]",
            n.id,
            n.lat_deg,
            n.lon_deg,
            n.z_m,
            n.rock_id,
            qu8(n.coastal_access),
            qu8(n.iron),
            qu8(n.copper),
            qu8(n.tin),
            qu8(n.pbzn),
            qu8(n.ash_raw / 0.25)
        );
    }
    json.push_str("],\"scenarios\":[");

    for (si, (name, cfg)) in scenarios.iter().enumerate() {
        if si > 0 {
            json.push(',');
        }
        let sim = r3_evolution::simulate_millennia_with_history(
            nodes.clone(),
            6,
            620.0,
            cfg,
            true,
        );
        let _ = write!(
            json,
            "{{\"name\":\"{}\",\"blake3\":\"{}\",\"elapsedMs\":{:.2},\"overland\":{},\"maritime\":{},\"coastal\":{},\"polities\":{},\"borders\":{},\"corridors\":[",
            name, sim.blake3_hex, sim.elapsed_ms, sim.overland_edges, sim.maritime_edges, sim.coastal_nodes, sim.active_polities, sim.border_edge_count
        );
        for (ci, c) in sim.top_corridors.iter().enumerate() {
            if ci > 0 {
                json.push(',');
            }
            let _ = write!(json, "[{},{},{},{:.1}]", c.a, c.b, c.kind as u8, c.flow);
        }
        json.push_str("],\"series\":[");
        for (fi, s) in sim.snapshots.iter().enumerate() {
            if fi > 0 {
                json.push(',');
            }
            let _ = write!(
                json,
                "[{:.0},{:.0},{:.1},{},{:.4},{:.1},{:.1}]",
                s.year,
                s.global_pop,
                s.mean_t_furnace_c,
                s.ruin_sites,
                s.trait_std_mean,
                s.overland_active_flow,
                s.maritime_active_flow
            );
        }
        json.push_str("],\"frames\":[");
        let log_pop_den = libm::log1p(1200.0);
        for (fi, s) in sim.snapshots.iter().enumerate() {
            if fi > 0 {
                json.push(',');
            }
            let mut packed = Vec::with_capacity(s.pop.len() * 9);
            for idx in 0..s.pop.len() {
                let p_q = libm::floor(
                    (libm::log1p((s.pop[idx] as f64).max(0.0)) / log_pop_den).clamp(0.0, 1.0)
                        * 255.0
                        + 0.5,
                ) as u8;
                let t_q = libm::floor(
                    (((s.t_furnace_c[idx] as f64) - 250.0) / 1650.0).clamp(0.0, 1.0) * 255.0 + 0.5,
                ) as u8;
                packed.push(p_q);
                packed.push(t_q);
                packed.push(s.ruin[idx]);
                packed.push(s.innov[idx]);
                packed.push(s.trade[idx]);
                packed.push(s.steward[idx]);
                packed.push(s.timber[idx]);
                packed.push(s.ore[idx]);
                packed.push((s.polity[idx] % 256) as u8);
            }
            json.push('"');
            json.push_str(&b64_encode(&packed));
            json.push('"');
        }
        json.push_str("]}");
    }
    json.push_str("],\"planets\":[");
    let presets = [
        r3_evolution::PlanetPreset::DesertZeroOcean,
        r3_evolution::PlanetPreset::SuperEarth25g,
        r3_evolution::PlanetPreset::Archipelago80Pct,
        r3_evolution::PlanetPreset::LowMetalVolcanic,
    ];
    for (pi, preset) in presets.iter().enumerate() {
        if pi > 0 { json.push(','); }
        let pnodes = r3_evolution::generate_planet_nodes(*preset, 800, 1000 + pi as u64 * 79);
        let pcfg = r3_evolution::EvolutionConfig {
            gravity_g: preset.gravity_g(),
            epochs: 220,
            ..r3_evolution::EvolutionConfig::default()
        };
        let psim = r3_evolution::simulate_millennia(pnodes, 6, 780.0, &pcfg);
        let _ = write!(
            json,
            "{{\"name\":\"{}\",\"gravity\":{:.1},\"polities\":{},\"borders\":{},\"ruins\":{},\"maritime\":{},\"overland\":{},\"pop\":{:.0},\"blake3\":\"{}\",\"pts\":[",
            preset.name(), preset.gravity_g(), psim.active_polities, psim.border_edge_count,
            psim.ruin_count, psim.maritime_edges, psim.overland_edges, psim.final_global_pop,
            &psim.blake3_hex[..16]
        );
        let log_den = libm::log1p(1200.0);
        for (ni, nd) in psim.nodes.iter().enumerate() {
            if ni > 0 { json.push(','); }
            let pq = libm::floor((libm::log1p(nd.pop.max(0.0)) / log_den).clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
            let tf = r3_evolution::furnace_temp_c(nd.cap[1]);
            let tq = libm::floor(((tf - 250.0) / 1650.0).clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
            let rq = libm::floor(nd.ruin.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
            let _ = write!(json, "[{:.1},{:.1},{},{},{},{},{}]", nd.lat_deg, nd.lon_deg, nd.rock_id, pq, tq, rq, nd.polity_id % 256);
        }
        json.push_str("]}");
    }
    json.push_str("]}");

    let html = build_workbench_html(&json);
    let path = Path::new(out_path);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(path, &html).expect("failed to write workbench HTML");
    println!(
        "Emitted Living World Atlas Evolution Workbench: {} ({} bytes, {:.2} MiB)",
        out_path,
        html.len(),
        html.len() as f64 / (1024.0 * 1024.0)
    );
}

fn build_workbench_html(data_json: &str) -> String {
    let template = r##"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Living World — Coupled Atlas 10,000-Year Evolution Workbench</title>
<style>
  :root {
    --bg: #0b0f17;
    --panel: #131926;
    --border: #253047;
    --text: #e2e8f0;
    --muted: #8b9bb4;
    --accent: #38bdf8;
    --amber: #f59e0b;
    --good: #34d399;
    --bad: #f87171;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: var(--bg); color: var(--text);
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    font-size: 13px; line-height: 1.4; display: flex; flex-direction: column; min-height: 100vh;
  }
  header {
    padding: 10px 16px; border-bottom: 1px solid var(--border); background: var(--panel);
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  }
  header h1 { font-size: 15px; font-weight: 600; letter-spacing: 0.01em; }
  header .sub { color: var(--muted); font-size: 11px; }
  .hash { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--accent); }
  .layout { display: grid; grid-template-columns: 1fr 310px; gap: 12px; padding: 12px; flex: 1; }
  @media (max-width: 980px) { .layout { grid-template-columns: 1fr; } }
  .card {
    background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px;
  }
  .controls {
    display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 10px;
  }
  label.ctrl { display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: var(--muted); }
  select, button, input[type="range"] {
    background: #0d1320; color: var(--text); border: 1px solid var(--border);
    border-radius: 5px; padding: 5px 8px; font-size: 12px;
  }
  button { cursor: pointer; padding: 5px 12px; font-weight: 600; }
  button:hover { border-color: var(--accent); }
  .checks { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; font-size: 12px; color: var(--text); }
  .checks label { display: flex; align-items: center; gap: 4px; cursor: pointer; }
  canvas#globe {
    width: 100%; height: auto; aspect-ratio: 2 / 1; display: block;
    background: #070b12; border: 1px solid var(--border); border-radius: 6px; cursor: crosshair;
  }
  .scrubber {
    display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: center; margin-top: 10px;
  }
  .legend {
    display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 11px; color: var(--muted);
  }
  .legend-bar { flex: 1; height: 9px; border-radius: 4px; border: 1px solid var(--border); }
  .side { display: flex; flex-direction: column; gap: 10px; }
  .kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .kpi { background: #0d1320; border: 1px solid var(--border); border-radius: 5px; padding: 6px 8px; }
  .kpi .lbl { font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi .val { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; margin-top: 2px; }
  .inspector-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; font-size: 11.5px; }
  .inspector-grid .k { color: var(--muted); }
  .inspector-grid .v { text-align: right; font-variant-numeric: tabular-nums; font-family: ui-monospace, monospace; }
  .spark-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .spark-wrap { background: #0d1320; border: 1px solid var(--border); border-radius: 5px; padding: 5px; }
  .spark-title { font-size: 10px; color: var(--muted); display: flex; justify-content: space-between; margin-bottom: 3px; }
  canvas.spark { width: 100%; height: 54px; display: block; }
  .note { color: var(--muted); font-size: 11px; padding: 0 16px 12px; }
</style>
</head>
<body>
<header>
  <div>
    <h1>Living World — Coupled Atlas 10,000-Year Evolution Workbench</h1>
    <div class="sub">Real WorldBuilder V7 (<code>1154a9f</code>) · 2,007 spherical land nodes · Coupled R1 folded-strata ores + R4 anisotropic/maritime lanes + R3 evolution</div>
  </div>
  <div class="hash" id="blakeBadge">BLAKE3: —</div>
</header>

<div class="layout">
  <div class="card">
    <div class="controls">
      <label class="ctrl">Planet
        <select id="planetSel"><option value="-1">Atlas (Live V7)</option></select>
      </label>
      <label class="ctrl">Scenario
        <select id="scenarioSel"></select>
      </label>
      <label class="ctrl">Map Layer
        <select id="layerSel">
          <option value="pop">Population (log scale)</option>
          <option value="polity">Polities &amp; Borders</option>
          <option value="temp">Furnace Temp (°C)</option>
          <option value="ruin">Palimpsest Ruins</option>
          <option value="trade">Evolved Trade Openness</option>
          <option value="steward">Evolved Stewardship</option>
          <option value="innov">Evolved Innovation</option>
          <option value="timber">Timber Stock</option>
          <option value="ore">Ore Remaining</option>
          <option value="rock">R1 Geology (Folded Rock)</option>
        </select>
      </label>
      <div class="checks">
        <label><input type="checkbox" id="diffChk"> Diff vs. Baseline</label>
        <label><input type="checkbox" id="ovChk" checked> Overland Corridors</label>
        <label><input type="checkbox" id="marChk" checked> Maritime Sea Lanes</label>
        <label><input type="checkbox" id="oreChk"> R1 Ore Markers</label>
      </div>
    </div>

    <canvas id="globe" width="1200" height="600"></canvas>

    <div class="scrubber">
      <button id="playBtn">▶ Play</button>
      <input type="range" id="yearRange" min="0" max="20" step="1" value="20">
      <div style="min-width:86px;text-align:right;font-variant-numeric:tabular-nums;font-weight:600" id="yearLbl">10,000 yr</div>
    </div>

    <div class="legend">
      <span id="legMin">0</span>
      <div class="legend-bar" id="legBar"></div>
      <span id="legMax">1</span>
    </div>
  </div>

  <div class="side">
    <div class="card">
      <div class="kpis">
        <div class="kpi"><div class="lbl">Global Pop</div><div class="val" id="kpiPop">—</div></div>
        <div class="kpi"><div class="lbl">Mean T_furnace</div><div class="val" id="kpiTemp">—</div></div>
        <div class="kpi"><div class="lbl">Ruin Sites</div><div class="val" id="kpiRuin">—</div></div>
        <div class="kpi"><div class="lbl">Trait Std σ</div><div class="val" id="kpiStd">—</div></div>
      </div>
      <div style="margin-top:6px;font-size:11px;color:var(--muted)" id="kpiMeta">—</div>
    </div>

    <div class="card">
      <div style="font-size:11px;font-weight:600;color:var(--accent);margin-bottom:6px">Time Series (0 → 10,000 yr)</div>
      <div class="spark-grid">
        <div class="spark-wrap"><div class="spark-title"><span>Global Pop</span><span id="spPopV"></span></div><canvas class="spark" id="spPop" width="140" height="54"></canvas></div>
        <div class="spark-wrap"><div class="spark-title"><span>T_furnace °C</span><span id="spTempV"></span></div><canvas class="spark" id="spTemp" width="140" height="54"></canvas></div>
        <div class="spark-wrap"><div class="spark-title"><span>Ruin Sites</span><span id="spRuinV"></span></div><canvas class="spark" id="spRuin" width="140" height="54"></canvas></div>
        <div class="spark-wrap"><div class="spark-title"><span>Trait σ</span><span id="spStdV"></span></div><canvas class="spark" id="spStd" width="140" height="54"></canvas></div>
      </div>
    </div>

    <div class="card" style="flex:1">
      <div style="font-size:11px;font-weight:600;color:var(--accent);margin-bottom:6px">Node Inspector (hover map)</div>
      <div id="insp" class="inspector-grid">
        <span class="k">Status</span><span class="v">Move cursor over land</span>
      </div>
    </div>
  </div>
</div>

<div class="note">
  Generated offline from pure-Rust <code>living-world-phase0</code> (<code>libm</code>, <code>blake3</code>, zero <code>HashMap</code>). Note: <code>R5a/R6/R8</code> remain at <code>C2</code> and <code>R7</code> at <code>C2+</code> per <code>LW-023</code>; this workbench inspects the coupled <code>R1+R4+R3</code> planetary evolution core.
</div>

<script id="wb-data" type="application/json">__WB_DATA__</script>
<script>
(() => {
  const DATA = JSON.parse(document.getElementById('wb-data').textContent);
  const ROCK_NAMES = ['Granite', 'Basalt', 'Sandstone', 'Limestone', 'Shale', 'Metamorphic'];
  const ROCK_COLORS = ['#94a3b8', '#475569', '#eab308', '#38bdf8', '#78716c', '#a78bfa'];
  const LOG_POP_DEN = Math.log1p(1200.0);

  function decodeB64(str) {
    const bin = atob(str);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  DATA.scenarios.forEach(sc => { sc.decoded = sc.frames.map(decodeB64); });

  const planetSel = document.getElementById('planetSel');
  (DATA.planets || []).forEach((pl, i) => {
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = `${pl.name} (${pl.gravity}g)`;
    planetSel.appendChild(opt);
  });
  const scenarioSel = document.getElementById('scenarioSel');
  DATA.scenarios.forEach((sc, i) => {
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = sc.name;
    scenarioSel.appendChild(opt);
  });

  const layerSel = document.getElementById('layerSel');
  const diffChk = document.getElementById('diffChk');
  const ovChk = document.getElementById('ovChk');
  const marChk = document.getElementById('marChk');
  const oreChk = document.getElementById('oreChk');
  const yearRange = document.getElementById('yearRange');
  const yearLbl = document.getElementById('yearLbl');
  const playBtn = document.getElementById('playBtn');
  const canvas = document.getElementById('globe');
  const ctx = canvas.getContext('2d');

  yearRange.max = DATA.scenarios[0].frames.length - 1;
  let playing = false, timer = null, hovered = -1;

  function proj(lat, lon) {
    const x = ((lon + 180) / 360) * canvas.width;
    const y = ((90 - lat) / 180) * canvas.height;
    return [x, y];
  }
  const nodeXY = DATA.nodes.map(n => proj(n[1], n[2]));

  function lerpColor(stops, t) {
    t = Math.max(0, Math.min(1, t));
    const idx = t * (stops.length - 1);
    const i0 = Math.floor(idx), i1 = Math.min(stops.length - 1, i0 + 1);
    const f = idx - i0;
    const a = stops[i0], b = stops[i1];
    return `rgb(${Math.round(a[0]+(b[0]-a[0])*f)},${Math.round(a[1]+(b[1]-a[1])*f)},${Math.round(a[2]+(b[2]-a[2])*f)})`;
  }

  const VIRIDIS = [[68,1,84],[59,82,139],[33,145,140],[94,201,98],[253,231,37]];
  const INFERNO = [[20,11,52],[132,32,107],[229,92,48],[247,211,64],[252,255,164]];
  const RUINCOL = [[34,48,68],[160,92,50],[239,68,68],[253,224,71]];
  const DIV_BR  = [[59,130,246],[30,41,59],[239,68,68]];

  function polityColor(pid) {
    if (!pid) return '#475569';
    const hue = (pid * 137.508) % 360;
    return `hsl(${hue.toFixed(0)}, 68%, 56%)`;
  }
  function readVal(buf, i, layer) {
    const o = i * 9;
    if (layer === 'pop') return buf[o] / 255;
    if (layer === 'temp') return buf[o+1] / 255;
    if (layer === 'ruin') return buf[o+2] / 255;
    if (layer === 'innov') return buf[o+3] / 255;
    if (layer === 'trade') return buf[o+4] / 255;
    if (layer === 'steward') return buf[o+5] / 255;
    if (layer === 'timber') return buf[o+6] / 255;
    if (layer === 'ore') return buf[o+7] / 255;
    if (layer === 'polity') return buf[o+8] / 255;
    return DATA.nodes[i][4] / 5;
  }

  function decodePop(q) { return Math.expm1((q / 255) * LOG_POP_DEN); }
  function decodeTemp(q) { return 250 + (q / 255) * 1650; }

  function updateLegend(layer, isDiff) {
    const bar = document.getElementById('legBar');
    const mn = document.getElementById('legMin');
    const mx = document.getElementById('legMax');
    if (isDiff && layer !== 'rock') {
      bar.style.background = 'linear-gradient(90deg, #3b82f6, #1e293b, #ef4444)';
      mn.textContent = layer === 'temp' ? '-650 °C' : '-Δ';
      mx.textContent = layer === 'temp' ? '+650 °C' : '+Δ';
    } else if (layer === 'rock') {
      bar.style.background = 'linear-gradient(90deg, #94a3b8 0% 16%, #475569 16% 33%, #eab308 33% 50%, #38bdf8 50% 66%, #78716c 66% 83%, #a78bfa 83% 100%)';
      mn.textContent = 'Granite · Basalt · Sandstone';
      mx.textContent = 'Limestone · Shale · Metamorphic';
    } else if (layer === 'temp') {
      bar.style.background = 'linear-gradient(90deg, #140b34, #84206b, #e55c30, #f7d340, #fcffa4)';
      mn.textContent = '250 °C'; mx.textContent = '1,900 °C';
    } else if (layer === 'ruin') {
      bar.style.background = 'linear-gradient(90deg, #223044, #a05c32, #ef4444, #fde047)';
      mn.textContent = '0.0 (Intact)'; mx.textContent = '1.0 (Ruined)';
    } else if (layer === 'pop') {
      bar.style.background = 'linear-gradient(90deg, #440154, #3b528b, #21918c, #5ec962, #fde725)';
      mn.textContent = '0 /km²'; mx.textContent = '1,200 /km² (log)';
    } else {
      bar.style.background = 'linear-gradient(90deg, #440154, #3b528b, #21918c, #5ec962, #fde725)';
      mn.textContent = '0.0'; mx.textContent = '1.0';
    }
  }

  function drawSpark(id, series, colIdx, frameIdx, color, fmt) {
    const c = document.getElementById(id);
    const g = c.getContext('2d');
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    const vals = series.map(r => r[colIdx]);
    const mn = Math.min(...vals), mx = Math.max(...vals);
    const span = Math.max(1e-6, mx - mn);
    g.strokeStyle = color; g.lineWidth = 1.6; g.beginPath();
    vals.forEach((v, i) => {
      const x = (i / Math.max(1, vals.length - 1)) * (w - 6) + 3;
      const y = h - 4 - ((v - mn) / span) * (h - 10);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    });
    g.stroke();
    const px = (frameIdx / Math.max(1, vals.length - 1)) * (w - 6) + 3;
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(px, 2); g.lineTo(px, h - 2); g.stroke();
    document.getElementById(id + 'V').textContent = fmt(vals[frameIdx]);
  }

  function render() {
    const pi = parseInt(planetSel.value, 10);
    const layer = layerSel.value;
    if (pi >= 0 && DATA.planets && DATA.planets[pi]) {
      const pl = DATA.planets[pi];
      document.getElementById('blakeBadge').textContent = `${pl.name} · BLAKE3: ${pl.blake3}…`;
      document.getElementById('kpiPop').textContent = Math.round(pl.pop).toLocaleString();
      document.getElementById('kpiTemp').textContent = `${pl.gravity.toFixed(1)} g`;
      document.getElementById('kpiRuin').textContent = pl.ruins;
      document.getElementById('kpiStd').textContent = `${pl.polities} pol`;
      document.getElementById('kpiMeta').textContent = `Edges: ${pl.overland} overland / ${pl.maritime} maritime · Borders: ${pl.borders}`;
      ctx.fillStyle = '#070b12';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (const p of pl.pts) {
        const [x, y] = proj(p[0], p[1]);
        let col;
        if (layer === 'rock') col = ROCK_COLORS[p[2]] || '#94a3b8';
        else if (layer === 'polity') col = polityColor(p[6]);
        else if (layer === 'temp') col = lerpColor(INFERNO, p[4] / 255);
        else if (layer === 'ruin') col = lerpColor(RUINCOL, p[5] / 255);
        else col = lerpColor(VIRIDIS, p[3] / 255);
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(x, y, 4.0, 0, Math.PI * 2); ctx.fill();
      }
      return;
    }
    const si = parseInt(scenarioSel.value, 10);
    const fi = parseInt(yearRange.value, 10);
    const isDiff = diffChk.checked && si !== 0 && layer !== 'rock' && layer !== 'polity';
    const sc = DATA.scenarios[si];
    const base = DATA.scenarios[0];
    const buf = sc.decoded[fi];
    const baseBuf = base.decoded[fi];

    updateLegend(layer, isDiff);
    const sr = sc.series[fi];
    yearLbl.textContent = `${Math.round(sr[0]).toLocaleString()} yr`;
    document.getElementById('blakeBadge').textContent = `BLAKE3: ${sc.blake3}`;
    document.getElementById('kpiPop').textContent = Math.round(sr[1]).toLocaleString();
    document.getElementById('kpiTemp').textContent = `${sr[2].toFixed(1)} °C`;
    document.getElementById('kpiRuin').textContent = sr[3];
    document.getElementById('kpiStd').textContent = sr[4].toFixed(4);
    document.getElementById('kpiMeta').textContent =
      `Runtime: ${sc.elapsedMs.toFixed(1)} ms · Coast: ${sc.coastal} · Polities: ${sc.polities} (${sc.borders} borders) · Edges: ${sc.overland} ov / ${sc.maritime} mar`;

    drawSpark('spPop', sc.series, 1, fi, '#34d399', v => Math.round(v).toLocaleString());
    drawSpark('spTemp', sc.series, 2, fi, '#f59e0b', v => `${v.toFixed(0)}°`);
    drawSpark('spRuin', sc.series, 3, fi, '#f87171', v => `${v}`);
    drawSpark('spStd', sc.series, 4, fi, '#38bdf8', v => v.toFixed(3));

    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle graticule
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) {
      const [x] = proj(0, lon);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const [, y] = proj(lat, 0);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    }

    // Corridors (skip wrap-around across antimeridian)
    if (ovChk.checked || marChk.checked) {
      const maxFlow = sc.corridors.length ? sc.corridors[0][3] : 1;
      for (const [a, b, kind, flow] of sc.corridors) {
        if (kind === 0 && !ovChk.checked) continue;
        if (kind === 1 && !marChk.checked) continue;
        const [x0, y0] = nodeXY[a], [x1, y1] = nodeXY[b];
        if (Math.abs(x1 - x0) > canvas.width * 0.5) continue;
        const w = 0.7 + 2.2 * Math.sqrt(flow / Math.max(1, maxFlow));
        ctx.lineWidth = w;
        ctx.strokeStyle = kind === 1 ? 'rgba(56,189,248,0.48)' : 'rgba(245,158,11,0.42)';
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
    }

    // Nodes
    const nodes = DATA.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const [x, y] = nodeXY[i];
      let col;
      if (layer === 'rock') {
        col = ROCK_COLORS[nodes[i][4]] || '#94a3b8';
      } else if (layer === 'polity') {
        col = polityColor(buf[i * 9 + 8]);
      } else if (isDiff) {
        const d = readVal(buf, i, layer) - readVal(baseBuf, i, layer);
        col = lerpColor(DIV_BR, 0.5 + d * 1.4);
      } else {
        const v = readVal(buf, i, layer);
        if (layer === 'temp') col = lerpColor(INFERNO, v);
        else if (layer === 'ruin') col = lerpColor(RUINCOL, v);
        else col = lerpColor(VIRIDIS, v);
      }
      const r = layer === 'pop' && !isDiff ? (2.2 + 3.2 * (buf[i*9] / 255)) : 3.2;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Optional R1 Ore Markers
    if (oreChk.checked) {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const [x, y] = nodeXY[i];
        if (n[6] > 140) { ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.4; ctx.strokeRect(x-3, y-3, 6, 6); }
        else if (n[7] > 110) { ctx.strokeStyle = '#f97316'; ctx.lineWidth = 1.4; ctx.strokeRect(x-3, y-3, 6, 6); }
        else if (n[8] > 110) { ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.4; ctx.strokeRect(x-3, y-3, 6, 6); }
        else if (n[9] > 110) { ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 1.4; ctx.strokeRect(x-3, y-3, 6, 6); }
      }
    }

    if (hovered >= 0) {
      const [hx, hy] = nodeXY[hovered];
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hx, hy, 7, 0, Math.PI * 2); ctx.stroke();
      updateInspector(hovered, buf, baseBuf, isDiff);
    }
  }

  function updateInspector(i, buf, baseBuf, isDiff) {
    const n = DATA.nodes[i], o = i * 9;
    const pop = decodePop(buf[o]), temp = decodeTemp(buf[o+1]);
    const ruin = (buf[o+2]/255).toFixed(2), innov = (buf[o+3]/255).toFixed(2);
    const trade = (buf[o+4]/255).toFixed(2), stew = (buf[o+5]/255).toFixed(2);
    const timber = (buf[o+6]/255).toFixed(2), ore = (buf[o+7]/255).toFixed(2);
    const dt = isDiff ? ` (Δ ${(temp - decodeTemp(baseBuf[o+1])).toFixed(0)}°C)` : '';
    document.getElementById('insp').innerHTML = `
      <span class="k">Node ID</span><span class="v">${n[0]}</span>
      <span class="k">Lat / Lon</span><span class="v">${n[1]}°, ${n[2]}°</span>
      <span class="k">Elevation</span><span class="v">${n[3]} m</span>
      <span class="k">Folded Rock</span><span class="v">${ROCK_NAMES[n[4]]} (${n[4]})</span>
      <span class="k">Coastal</span><span class="v">${(n[5]/255).toFixed(2)}</span>
      <span class="k">R1 Fe/Cu/Sn/Pb</span><span class="v">${(n[6]/255).toFixed(2)}/${(n[7]/255).toFixed(2)}/${(n[8]/255).toFixed(2)}/${(n[9]/255).toFixed(2)}</span>
      <span class="k">Pop</span><span class="v">${pop.toFixed(1)} /km²</span>
      <span class="k">T_furnace</span><span class="v">${temp.toFixed(0)} °C${dt}</span>
      <span class="k">Ruin Index</span><span class="v">${ruin}</span>
      <span class="k">Innov / Trade</span><span class="v">${innov} / ${trade}</span>
      <span class="k">Steward</span><span class="v">${stew}</span>
      <span class="k">Timber / Ore</span><span class="v">${timber} / ${ore}</span>
    `;
  }

  canvas.addEventListener('mousemove', e => {
    const rect = canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (canvas.width / rect.width);
    const my = (e.clientY - rect.top) * (canvas.height / rect.height);
    let best = -1, bestD2 = 144;
    for (let i = 0; i < nodeXY.length; i++) {
      const dx = nodeXY[i][0] - mx, dy = nodeXY[i][1] - my;
      const d2 = dx*dx + dy*dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    if (best !== hovered) { hovered = best; render(); }
  });

  playBtn.addEventListener('click', () => {
    playing = !playing;
    playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
    if (playing) {
      timer = setInterval(() => {
        let v = parseInt(yearRange.value, 10) + 1;
        if (v > parseInt(yearRange.max, 10)) v = 0;
        yearRange.value = v;
        render();
      }, 260);
    } else if (timer) {
      clearInterval(timer); timer = null;
    }
  });

  [planetSel, scenarioSel, layerSel, diffChk, ovChk, marChk, oreChk, yearRange].forEach(el => {
    el.addEventListener('input', render);
    el.addEventListener('change', render);
  });

  render();
})();
</script>
</body>
</html>
"##;
    template.replace("__WB_DATA__", data_json)
}

fn emit_r5a_viewer(out_path: &str) {
    let vis = r5a_earthworks::build_r5a_visual_data();
    let mut j = String::with_capacity(280_000);
    let _ = write!(
        j,
        "{{\"w\":{},\"h\":{},\"cellM\":{:.3},\"bridge\":[{},{}],\"blake3\":\"{}\",\"vStats\":{{\"cutM3\":{:.0},\"fillM3\":{:.0},\"cutCells\":{},\"fillCells\":{},\"wetFill\":{:.3},\"gBefore\":{:.4},\"gAfter\":{:.4},\"massErr\":{:.2e}}},\"shale\":{{\"cutM3\":{:.0},\"cutCells\":{}}},\"meta\":{{\"cutM3\":{:.0},\"cutCells\":{}}},\"zBefore\":[",
        vis.w,
        vis.h,
        vis.cell_m,
        vis.bridge_x_range.0,
        vis.bridge_x_range.1,
        vis.r5a_blake3,
        vis.valley_stats.cut_volume_m3,
        vis.valley_stats.fill_volume_m3,
        vis.valley_stats.cut_cells,
        vis.valley_stats.fill_cells,
        vis.valley_stats.wet_channel_fill_m3,
        vis.valley_max_g_before,
        vis.valley_max_g_after,
        vis.valley_stats.mass_err,
        vis.shale_stats.cut_volume_m3,
        vis.shale_stats.cut_cells,
        vis.meta_stats.cut_volume_m3,
        vis.meta_stats.cut_cells
    );
    for (i, v) in vis.z_before.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", v);
    }
    j.push_str("],\"dz\":[");
    for (i, (a, b)) in vis.z_after.iter().zip(vis.z_before.iter()).enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", a - b);
    }
    j.push_str("],\"water\":[");
    for (i, v) in vis.water_depth.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", v);
    }
    j.push_str("],\"rock\":[");
    for (i, v) in vis.rock_id.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{}", v);
    }
    j.push_str("],\"origProf\":[");
    for (i, v) in vis.orig_profile.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", v);
    }
    j.push_str("],\"gradProf\":[");
    for (i, v) in vis.graded_profile.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", v);
    }
    j.push_str("],\"batOrig\":[");
    for (i, v) in vis.batter_orig.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", v);
    }
    j.push_str("],\"batShale\":[");
    for (i, v) in vis.batter_shale.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", v);
    }
    j.push_str("],\"batMeta\":[");
    for (i, v) in vis.batter_meta.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", v);
    }
    let _ = write!(
        j,
        "],\"sbLegs\":{},\"sbLen\":{:.1},\"sbMaxG\":{:.4},\"sbMinR\":{:.1},\"sbPts\":[",
        vis.switchback.legs, vis.switchback.total_length_m, vis.switchback.max_grade, vis.switchback.min_turn_radius_m
    );
    for (i, p) in vis.switchback.polyline.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "[{:.1},{:.1},{:.2}]", p[0], p[1], p[2]);
    }
    j.push_str("]}");

    let html = r##"<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>R5a — 2D Earthworks, Rock Batters &amp; Switchbacks Viewer</title>
<style>
  :root{--bg:#0b0f17;--panel:#131926;--border:#253047;--text:#e2e8f0;--muted:#8b9bb4;--accent:#38bdf8;--amber:#f59e0b;--red:#ef4444;--blue:#3b82f6;--green:#34d399}
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:var(--bg);color:var(--text);font-family:ui-sans-serif,system-ui,sans-serif;font-size:12.5px}
  header{padding:10px 16px;background:var(--panel);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
  h1{font-size:15px;font-weight:600}.sub{font-size:11px;color:var(--muted)}.hash{font-family:ui-monospace,monospace;font-size:11px;color:var(--accent)}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px}
  @media(max-width:960px){.grid{grid-template-columns:1fr}}
  .card{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:10px}
  .title{font-size:12px;font-weight:600;color:var(--accent);margin-bottom:6px;display:flex;justify-content:space-between}
  .meta{font-size:11px;color:var(--muted);margin-top:6px;font-family:ui-monospace,monospace}
  canvas{width:100%;height:auto;display:block;background:#070b12;border:1px solid var(--border);border-radius:5px}
</style></head><body>
<header>
  <div><h1>Track R5a — 2D Navigability Earthworks, Rock-Angle Batters &amp; Switchbacks</h1>
  <div class="sub">Live WorldBuilder V7 (<code>1154a9f</code>) <code>atlas_river_local.bin</code> (64×64 @ 15.625 m) · Exact <code>AnthroMassLedger</code></div></div>
  <div class="hash" id="hb">BLAKE3: —</div>
</header>
<div class="grid">
  <div class="card">
    <div class="title"><span>1. Live Atlas Valley — 2D Cut/Fill Heatmap &amp; Bridge</span><span style="color:var(--muted)">Red=Cut · Blue=Fill · Cyan=River</span></div>
    <canvas id="cMap" width="520" height="520"></canvas>
    <div class="meta" id="mMap">—</div>
  </div>
  <div class="card">
    <div class="title"><span>2. Longitudinal Crossing Profile (y = 36)</span><span style="color:var(--muted)">Dashed=Orig · Amber=Graded 8% · Cyan=Bridge</span></div>
    <canvas id="cProf" width="520" height="250"></canvas>
    <div class="meta" id="mProf">—</div>
    <div class="title" style="margin-top:10px"><span>3. Lithology Side-Slope Batters (14 m Cut)</span><span style="color:var(--muted)">Red=Shale 30° · Purple=Meta 41°</span></div>
    <canvas id="cBat" width="520" height="220"></canvas>
    <div class="meta" id="mBat">—</div>
  </div>
  <div class="card" style="grid-column:1 / -1">
    <div class="title"><span>4. 28% Escarpment Hairpin Switchback Plan (56 m rise / 200 m horiz, g_max = 8%)</span><span id="sbMeta" style="color:var(--amber)">—</span></div>
    <canvas id="cSw" width="1060" height="290"></canvas>
  </div>
</div>
<script id="r5a-data" type="application/json">__R5A_DATA__</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById('r5a-data').textContent);
  document.getElementById('hb').textContent = `BLAKE3: ${D.blake3}`;
  document.getElementById('mMap').textContent =
    `Cut: ${D.vStats.cutM3.toLocaleString()} m³ (${D.vStats.cutCells} cells) | Fill: ${D.vStats.fillM3.toLocaleString()} m³ (${D.vStats.fillCells} cells) | Wet fill: ${D.vStats.wetFill} m³ | Err: ${D.vStats.massErr}`;
  document.getElementById('mProf').textContent =
    `Max grade: ${(D.vStats.gBefore*100).toFixed(1)}% -> ${(D.vStats.gAfter*100).toFixed(1)}% | Bridge cols x=[${D.bridge[0]}..${D.bridge[1]}]`;
  document.getElementById('mBat').textContent =
    `Shale(30°): ${D.shale.cutM3.toLocaleString()} m³ (${D.shale.cutCells} cells) vs Metamorphic(41°): ${D.meta.cutM3.toLocaleString()} m³ (${D.meta.cutCells} cells)`;
  document.getElementById('sbMeta').textContent =
    `${D.sbLegs} legs | Len=${D.sbLen.toFixed(0)} m | maxG=${(D.sbMaxG*100).toFixed(2)}% | minR=${D.sbMinR.toFixed(1)} m`;

  // 1. Live Atlas Valley Map
  const cm = document.getElementById('cMap'), gm = cm.getContext('2d');
  const cw = cm.width / D.w, ch = cm.height / D.h;
  const zMin = Math.min(...D.zBefore), zMax = Math.max(...D.zBefore);
  for (let y = 0; y < D.h; y++) {
    for (let x = 0; x < D.w; x++) {
      const i = y * D.w + x;
      const z = D.zBefore[i];
      const dz = D.dz[i];
      if (D.water[i] > 0.05) {
        gm.fillStyle = '#0ea5e9';
      } else {
        const dx = (D.zBefore[y*D.w + Math.min(D.w-1,x+1)] - D.zBefore[y*D.w + Math.max(0,x-1)]) / (2*D.cellM);
        const dy = (D.zBefore[Math.min(D.h-1,y+1)*D.w + x] - D.zBefore[Math.max(0,y-1)*D.w + x]) / (2*D.cellM);
        const shade = Math.max(0.2, Math.min(1, 0.72 - 1.4*(dx + dy)));
        const t = (z - zMin) / Math.max(1, zMax - zMin);
        const base = Math.round((45 + 145 * t) * shade);
        gm.fillStyle = `rgb(${base},${base+8},${base+2})`;
        gm.fillRect(x*cw, y*ch, cw+0.5, ch+0.5);
        if (dz < -0.15) {
          const a = Math.min(0.88, Math.abs(dz) / 8.0 + 0.18);
          gm.fillStyle = `rgba(239,68,68,${a.toFixed(2)})`;
        } else if (dz > 0.15) {
          const a = Math.min(0.88, Math.abs(dz) / 8.0 + 0.18);
          gm.fillStyle = `rgba(59,130,246,${a.toFixed(2)})`;
        } else { continue; }
      }
      gm.fillRect(x*cw, y*ch, cw+0.5, ch+0.5);
    }
  }
  // Draw centerline + bridge span
  const pyLine = (36 + 0.5) * ch;
  gm.strokeStyle = '#f59e0b'; gm.lineWidth = 2.5;
  gm.beginPath(); gm.moveTo(4.5*cw, pyLine); gm.lineTo(D.bridge[0]*cw, pyLine); gm.stroke();
  gm.beginPath(); gm.moveTo((D.bridge[1]+1)*cw, pyLine); gm.lineTo(60.5*cw, pyLine); gm.stroke();
  gm.strokeStyle = '#67e8f9'; gm.lineWidth = 4;
  gm.beginPath(); gm.moveTo(D.bridge[0]*cw, pyLine); gm.lineTo((D.bridge[1]+1)*cw, pyLine); gm.stroke();

  // 2. Longitudinal Profile
  const cp = document.getElementById('cProf'), gp = cp.getContext('2d');
  const pMin = Math.min(...D.origProf, ...D.gradProf) - 4;
  const pMax = Math.max(...D.origProf, ...D.gradProf) + 4;
  const px = i => 38 + (i / (D.origProf.length - 1)) * (cp.width - 52);
  const py = z => cp.height - 24 - ((z - pMin) / (pMax - pMin)) * (cp.height - 38);
  gp.strokeStyle = 'rgba(148,163,184,0.2)'; gp.strokeRect(38, 14, cp.width-52, cp.height-38);
  gp.setLineDash([4,4]); gp.strokeStyle = '#94a3b8'; gp.lineWidth = 1.6; gp.beginPath();
  D.origProf.forEach((z,i) => i ? gp.lineTo(px(i),py(z)) : gp.moveTo(px(i),py(z))); gp.stroke();
  gp.setLineDash([]); gp.strokeStyle = '#f59e0b'; gp.lineWidth = 2.2; gp.beginPath();
  D.gradProf.forEach((z,i) => i ? gp.lineTo(px(i),py(z)) : gp.moveTo(px(i),py(z))); gp.stroke();
  const bi0 = D.bridge[0]-4, bi1 = D.bridge[1]-4;
  gp.strokeStyle = '#67e8f9'; gp.lineWidth = 3.5; gp.beginPath();
  gp.moveTo(px(bi0), py(D.gradProf[bi0])); gp.lineTo(px(bi1), py(D.gradProf[bi1])); gp.stroke();
  gp.fillStyle = '#8b9bb4'; gp.font = '10px ui-monospace';
  gp.fillText(`${pMax.toFixed(0)}m`, 4, 22); gp.fillText(`${pMin.toFixed(0)}m`, 4, cp.height-24);

  // 3. Lithology Batter Cross-Section
  const cb = document.getElementById('cBat'), gb = cb.getContext('2d');
  const bMin = 98, bMax = 123;
  const bx = i => 36 + (i / (D.batOrig.length - 1)) * (cb.width - 50);
  const by = z => cb.height - 20 - ((z - bMin) / (bMax - bMin)) * (cb.height - 32);
  gb.strokeStyle = 'rgba(148,163,184,0.2)'; gb.strokeRect(36, 12, cb.width-50, cb.height-32);
  const drawSlice = (arr, col, dash) => {
    gb.setLineDash(dash ? [4,3] : []); gb.strokeStyle = col; gb.lineWidth = 2; gb.beginPath();
    arr.forEach((z,i) => i ? gb.lineTo(bx(i),by(z)) : gb.moveTo(bx(i),by(z))); gb.stroke();
  };
  drawSlice(D.batOrig, '#94a3b8', true);
  drawSlice(D.batShale, '#ef4444', false);
  drawSlice(D.batMeta, '#a78bfa', false);
  gb.setLineDash([]); gb.fillStyle = '#8b9bb4'; gb.font = '10px ui-monospace';
  gb.fillText('123m', 4, 20); gb.fillText('98m', 8, cb.height-20);

  // 4. Switchbacks Plan View
  const cs = document.getElementById('cSw'), gs = cs.getContext('2d');
  const xs = D.sbPts.map(p => p[0]), ys = D.sbPts.map(p => p[1]);
  const x0 = Math.min(...xs)-16, x1 = Math.max(...xs)+16;
  const y0 = Math.min(...ys)-16, y1 = Math.max(...ys)+16;
  const sx = x => 36 + ((x - x0) / (x1 - x0)) * (cs.width - 72);
  const sy = y => cs.height - 24 - ((y - y0) / (y1 - y0)) * (cs.height - 46);
  // Subtle elevation bands along x
  for (let gx = 0; gx <= 200; gx += 25) {
    gs.strokeStyle = 'rgba(148,163,184,0.14)'; gs.beginPath(); gs.moveTo(sx(gx), 14); gs.lineTo(sx(gx), cs.height-20); gs.stroke();
    gs.fillStyle = '#64748b'; gs.font = '10px ui-monospace'; gs.fillText(`${(100 + gx*0.28).toFixed(0)}m`, sx(gx)-12, cs.height-6);
  }
  gs.lineWidth = 3.2;
  for (let i = 1; i < D.sbPts.length; i++) {
    const t = (D.sbPts[i][2] - 100) / 56;
    gs.strokeStyle = `rgb(${Math.round(56+199*t)},${Math.round(189-80*t)},${Math.round(248-200*t)})`;
    gs.beginPath(); gs.moveTo(sx(D.sbPts[i-1][0]), sy(D.sbPts[i-1][1])); gs.lineTo(sx(D.sbPts[i][0]), sy(D.sbPts[i][1])); gs.stroke();
  }
  gs.fillStyle = '#34d399'; gs.beginPath(); gs.arc(sx(0), sy(0), 5, 0, Math.PI*2); gs.fill();
  gs.fillStyle = '#ef4444'; gs.beginPath(); gs.arc(sx(200), sy(0), 5, 0, Math.PI*2); gs.fill();
})();
</script></body></html>"##.replace("__R5A_DATA__", &j);
    let path = Path::new(out_path);
    if let Some(p) = path.parent() { let _ = fs::create_dir_all(p); }
    fs::write(path, &html).expect("write r5a viewer");
    println!("Emitted R5a Earthworks Viewer: {} ({} bytes, {:.2} MiB)", out_path, html.len(), html.len() as f64 / (1024.0 * 1024.0));
}

fn emit_r6_viewer(out_path: &str) {
    let vis = r6_morphology::build_r6_visual_data();
    let mut j = String::with_capacity(420_000);
    let write_morph = |buf: &mut String, name: &str, m: &r6_morphology::CityMorphology| {
        let _ = write!(
            buf,
            "{{\"name\":\"{}\",\"verts\":[",
            name
        );
        for (i, v) in m.network.verts.iter().enumerate() {
            if i > 0 { buf.push(','); }
            let _ = write!(buf, "[{:.1},{:.1}]", v[0], v[1]);
        }
        buf.push_str("],\"edges\":[");
        for (i, e) in m.network.edges.iter().enumerate() {
            if i > 0 { buf.push(','); }
            let _ = write!(buf, "[{},{},{},{}]", e.a, e.b, e.major as u8, e.bridge as u8);
        }
        buf.push_str("],\"blocks\":[");
        for (i, b) in m.blocks.iter().enumerate() {
            if i > 0 { buf.push(','); }
            buf.push('[');
            for (k, p) in b.iter().enumerate() {
                if k > 0 { buf.push(','); }
                let _ = write!(buf, "[{:.1},{:.1}]", p[0], p[1]);
            }
            buf.push(']');
        }
        buf.push_str("],\"lots\":[");
        for (i, pp) in m.parcels.iter().enumerate() {
            if i > 0 { buf.push(','); }
            let _ = write!(
                buf,
                "{{\"id\":\"{}\",\"z\":{},\"f\":{},\"s\":{},\"fd\":{},\"hd\":{},\"el\":{:.1},\"sl\":{:.3},\"rk\":{},\"tb\":{:.1},\"p\":[",
                pp.rec.id, pp.rec.zone, pp.ir.floors, pp.ir.system, pp.ir.foundation,
                pp.rec.heading_deg, pp.elev_m, pp.slope, pp.rock_id, pp.table_m
            );
            for (k, pt) in pp.poly.iter().enumerate() {
                if k > 0 { buf.push(','); }
                let _ = write!(buf, "[{:.1},{:.1}]", pt[0], pt[1]);
            }
            buf.push_str("]}");
        }
        let _ = write!(
            buf,
            "],\"std\":{:.1},\"alignErr\":{:.2},\"overlaps\":{}}}",
            m.heading_std_deg, m.azimuth_align_err_deg, m.overlap_count
        );
    };

    let _ = write!(
        j,
        "{{\"w\":{},\"h\":{},\"cellM\":{:.3},\"anchor\":[{:.1},{:.1}],\"elev\":[",
        vis.win.w, vis.win.h, vis.win.cell_m, vis.anchor_m.0, vis.anchor_m.1
    );
    for (i, s) in vis.win.samples.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.1}", s.height);
    }
    j.push_str("],\"water\":[");
    for (i, s) in vis.win.samples.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", s.v[3]);
    }
    j.push_str("],\"rural\":[");
    for (i, r) in vis.rural.grid.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{}", *r as u8);
    }
    j.push_str("],\"modes\":[");
    write_morph(&mut j, "Organized Grid (c_org=0.90)", &vis.organized);
    j.push(',');
    write_morph(&mut j, "Organic (c_org=0.20)", &vis.organic);
    j.push_str("]}");

    let html = r##"<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>R6 — Live Atlas RK2 Street &amp; OBB Settlement Viewer</title>
<style>
  :root{--bg:#0b0f17;--panel:#131926;--border:#253047;--text:#e2e8f0;--muted:#8b9bb4;--accent:#38bdf8}
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:var(--bg);color:var(--text);font-family:ui-sans-serif,system-ui,sans-serif;font-size:12.5px}
  header{padding:10px 16px;background:var(--panel);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
  h1{font-size:15px;font-weight:600}.sub{font-size:11px;color:var(--muted)}
  .layout{display:grid;grid-template-columns:1fr 290px;gap:12px;padding:12px}
  @media(max-width:960px){.layout{grid-template-columns:1fr}}
  .card{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:10px}
  .ctrls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:8px}
  select{background:#0d1320;color:var(--text);border:1px solid var(--border);border-radius:5px;padding:4px 8px;font-size:12px}
  label.ck{display:flex;gap:4px;align-items:center;cursor:pointer;font-size:12px}
  canvas{width:100%;max-width:760px;height:auto;aspect-ratio:1/1;display:block;background:#070b12;border:1px solid var(--border);border-radius:6px;margin:0 auto;cursor:crosshair}
  .kv{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;font-size:11.5px;margin-top:6px}
  .kv .k{color:var(--muted)}.kv .v{text-align:right;font-family:ui-monospace,monospace}
</style></head><body>
<header>
  <div><h1>Track R6 — Real RK2 Streamlines, Blocks &amp; OBB Parcels on Live Atlas Terrain</h1>
  <div class="sub">WorldBuilder V7 (<code>1154a9f</code>) <code>atlas_river_local.bin</code> (1 km × 1 km) · Half-edge face extraction + Sutherland–Hodgman OBB subdivision</div></div>
</header>
<div class="layout">
  <div class="card">
    <div class="ctrls">
      <select id="modeSel"><option value="0">Organized Grid (c_org=0.90)</option><option value="1">Organic (c_org=0.20)</option></select>
      <select id="colSel">
        <option value="zone">Color: Zone</option>
        <option value="sys">Color: R7 Structural System</option>
        <option value="fd">Color: R7 Foundation</option>
        <option value="floors">Color: Floors</option>
      </select>
      <label class="ck"><input type="checkbox" id="ruralChk" checked> Rural Moist-Bank</label>
      <label class="ck"><input type="checkbox" id="seamChk" checked> x=0 Tile Seam</label>
      <label class="ck"><input type="checkbox" id="blkChk"> Block Outlines</label>
    </div>
    <canvas id="cv" width="760" height="760"></canvas>
  </div>
  <div class="card">
    <div style="font-weight:600;color:var(--accent);font-size:12px">City Morphology Stats</div>
    <div class="kv" id="stats"></div>
    <div style="font-weight:600;color:var(--accent);font-size:12px;margin-top:14px">Hovered Parcel / R7 IR</div>
    <div class="kv" id="insp"><span class="k">Status</span><span class="v">Hover a lot</span></div>
    <div style="font-size:11px;color:var(--muted);margin-top:14px;line-height:1.5">
      <div><strong>Amber thick:</strong> Major RK2 arterials</div>
      <div><strong>White thin:</strong> Minor RK2 streets</div>
      <div><strong>Cyan thick:</strong> River bridges</div>
      <div><strong>Dashed magenta:</strong> Canonical x=0 tile seam</div>
      <div style="margin-top:6px">Note: <code>R7</code> grammar remains <code>C2+</code> (IR selector only).</div>
    </div>
  </div>
</div>
<script id="r6-data" type="application/json">__R6_DATA__</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById('r6-data').textContent);
  const ZONES = ['Civic Core', 'Dense Res.', 'Workshop/Ind.', 'Suburban'];
  const ZCOL = ['#f59e0b', '#38bdf8', '#f87171', '#34d399'];
  const SYS = ['EarthThatch','Timber','DryStone','Mortared','FiredBrick','HydrConc','SteelGlass'];
  const SCOL = ['#b45309','#22c55e','#94a3b8','#cbd5e1','#ef4444','#38bdf8','#a78bfa'];
  const FD = ['ShallowSpread','SteppedRetaining','Pilings'];
  const FCOL = ['#34d399','#f59e0b','#38bdf8'];
  const ROCK = ['Granite','Basalt','Sandstone','Limestone','Shale','Metamorphic'];

  const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
  const worldSpan = D.w * D.cellM;
  const toScreen = (lx, ly) => [((lx + D.anchor[0]) / worldSpan) * cv.width, ((ly + D.anchor[1]) / worldSpan) * cv.height];
  const fromScreen = (sx, sy) => [(sx / cv.width) * worldSpan - D.anchor[0], (sy / cv.height) * worldSpan - D.anchor[1]];

  const modeSel = document.getElementById('modeSel');
  const colSel = document.getElementById('colSel');
  const ruralChk = document.getElementById('ruralChk');
  const seamChk = document.getElementById('seamChk');
  const blkChk = document.getElementById('blkChk');
  let hoveredLot = -1;

  function pointInPoly(px, py, poly) {
    let ins = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)) ins = !ins;
    }
    return ins;
  }

  function render() {
    const m = D.modes[parseInt(modeSel.value, 10)];
    const cmode = colSel.value;
    const cw = cv.width / D.w, ch = cv.height / D.h;
    const eMin = Math.min(...D.elev), eMax = Math.max(...D.elev);

    for (let y = 0; y < D.h; y++) {
      for (let x = 0; x < D.w; x++) {
        const i = y * D.w + x;
        if (D.water[i] > 0.05) {
          ctx.fillStyle = '#0284c7';
        } else {
          const dx = (D.elev[y*D.w + Math.min(D.w-1,x+1)] - D.elev[y*D.w + Math.max(0,x-1)]) / (2*D.cellM);
          const dy = (D.elev[Math.min(D.h-1,y+1)*D.w + x] - D.elev[Math.max(0,y-1)*D.w + x]) / (2*D.cellM);
          const shade = Math.max(0.28, Math.min(1, 0.72 - 1.3*(dx + dy)));
          const t = (D.elev[i] - eMin) / Math.max(1, eMax - eMin);
          let r = (36 + 75*t)*shade, g = (44 + 80*t)*shade, b = (40 + 70*t)*shade;
          if (ruralChk.checked) {
            const ru = D.rural[i];
            if (ru === 1) { r += 18; g += 36; }
            else if (ru === 2) { r += 38; g += 26; }
            else if (ru === 3) { r = 250; g = 204; b = 21; }
          }
          ctx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
        }
        ctx.fillRect(x*cw, y*ch, cw+0.5, ch+0.5);
      }
    }

    if (blkChk.checked) {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1;
      for (const blk of m.blocks) {
        ctx.beginPath();
        blk.forEach((p, idx) => { const [sx, sy] = toScreen(p[0], p[1]); idx ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
        ctx.closePath(); ctx.stroke();
      }
    }

    // Parcels
    for (let i = 0; i < m.lots.length; i++) {
      const lot = m.lots[i];
      let fill = ZCOL[lot.z];
      if (cmode === 'sys') fill = SCOL[lot.s] || '#94a3b8';
      else if (cmode === 'fd') fill = FCOL[lot.fd] || '#34d399';
      else if (cmode === 'floors') {
        const f = Math.min(1, lot.f / 20);
        fill = `rgb(${Math.round(60+195*f)},${Math.round(130+90*(1-f))},${Math.round(220-160*f)})`;
      }
      ctx.fillStyle = fill;
      ctx.globalAlpha = i === hoveredLot ? 1.0 : 0.80;
      ctx.beginPath();
      lot.p.forEach((p, idx) => { const [sx, sy] = toScreen(p[0], p[1]); idx ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1.0;
      ctx.strokeStyle = i === hoveredLot ? '#ffffff' : 'rgba(15,23,42,0.75)';
      ctx.lineWidth = i === hoveredLot ? 2 : 0.7;
      ctx.stroke();
    }

    // RK2 Streets
    for (const [a, b, major, bridge] of m.edges) {
      const [x0, y0] = toScreen(m.verts[a][0], m.verts[a][1]);
      const [x1, y1] = toScreen(m.verts[b][0], m.verts[b][1]);
      ctx.strokeStyle = bridge ? '#67e8f9' : (major ? '#fbbf24' : 'rgba(226,232,240,0.65)');
      ctx.lineWidth = bridge ? 3.5 : (major ? 2.2 : 1.0);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }

    // City Core anchor + x=0 tile seam
    const [ax, ay] = toScreen(0, 0);
    if (seamChk.checked) {
      ctx.setLineDash([6,4]); ctx.strokeStyle = '#e879f9'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(ax, 0); ctx.lineTo(ax, cv.height); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ax, ay, 4, 0, Math.PI*2); ctx.fill();

    const foundations = new Set(m.lots.map(l => l.fd)).size;
    document.getElementById('stats').innerHTML = `
      <span class="k">Street Verts</span><span class="v">${m.verts.length}</span>
      <span class="k">Street Edges</span><span class="v">${m.edges.length}</span>
      <span class="k">Closed Blocks</span><span class="v">${m.blocks.length}</span>
      <span class="k">OBB Parcels</span><span class="v">${m.lots.length}</span>
      <span class="k">Heading Std</span><span class="v">${m.std.toFixed(1)}°</span>
      <span class="k">Azimuth Err</span><span class="v">${m.alignErr.toFixed(2)}°</span>
      <span class="k">Overlaps</span><span class="v">${m.overlaps}</span>
      <span class="k">R7 Found. Kinds</span><span class="v">${foundations}</span>
    `;
  }

  cv.addEventListener('mousemove', e => {
    const rect = cv.getBoundingClientRect();
    const sx = (e.clientX - rect.left) * (cv.width / rect.width);
    const sy = (e.clientY - rect.top) * (cv.height / rect.height);
    const [wx, wy] = fromScreen(sx, sy);
    const m = D.modes[parseInt(modeSel.value, 10)];
    let found = -1;
    for (let i = 0; i < m.lots.length; i++) {
      if (pointInPoly(wx, wy, m.lots[i].p)) { found = i; break; }
    }
    if (found !== hoveredLot) {
      hoveredLot = found;
      if (found >= 0) {
        const l = m.lots[found];
        document.getElementById('insp').innerHTML = `
          <span class="k">Zone</span><span class="v">${ZONES[l.z]}</span>
          <span class="k">Heading</span><span class="v">${l.hd}°</span>
          <span class="k">Elev / Slope</span><span class="v">${l.el}m / ${(l.sl*100).toFixed(1)}%</span>
          <span class="k">Rock / Table</span><span class="v">${ROCK[l.rk]} / ${l.tb}m</span>
          <span class="k">R7 System</span><span class="v">${SYS[l.s]}</span>
          <span class="k">Foundation</span><span class="v">${FD[l.fd]}</span>
          <span class="k">Floors</span><span class="v">${l.f}</span>
        `;
      }
      render();
    }
  });

  [modeSel, colSel, ruralChk, seamChk, blkChk].forEach(el => el.addEventListener('change', render));
  render();
})();
</script></body></html>"##.replace("__R6_DATA__", &j);
    let path = Path::new(out_path);
    if let Some(p) = path.parent() { let _ = fs::create_dir_all(p); }
    fs::write(path, &html).expect("write r6 viewer");
    println!("Emitted R6 Morphology Viewer: {} ({} bytes, {:.2} MiB)", out_path, html.len(), html.len() as f64 / (1024.0 * 1024.0));
}

fn emit_mapdoc(out_path: &str) {
    let uv = scale_bridge::run_unified_atlas_valley();
    let ex = r8_realization::export_unified_valley_mapdoc_and_colliders(&uv);
    let path = Path::new(out_path);
    if let Some(p) = path.parent() {
        let _ = fs::create_dir_all(p);
    }
    fs::write(path, &ex.mapdoc_json).expect("write mapdoc v2 json");
    println!(
        "Emitted Unified MapDoc v2 JSON: {} ({} bytes, {}x{}, {} bldgs + bridge + pier, BLAKE3={})",
        out_path,
        ex.mapdoc_json.len(),
        uv.win.w,
        uv.win.h,
        uv.morphology.parcels.len(),
        ex.mapdoc_blake3
    );
}

fn emit_colliders(out_path: &str) {
    let uv = scale_bridge::run_unified_atlas_valley();
    let ex = r8_realization::export_unified_valley_mapdoc_and_colliders(&uv);
    let path = Path::new(out_path);
    if let Some(p) = path.parent() {
        let _ = fs::create_dir_all(p);
    }
    fs::write(path, &ex.colliders_json).expect("write colliders json");
    println!(
        "Emitted FPV ColliderShape JSON: {} ({} bytes, {} shapes, tunnel={})",
        out_path,
        ex.colliders_json.len(),
        ex.colliders_count,
        ex.tunnel_collider_present
    );
}

fn emit_r8_viewer_v2(out_path: &str) {
    let uv = scale_bridge::run_unified_atlas_valley();
    let ex = r8_realization::export_unified_valley_mapdoc_and_colliders(&uv);
    let w = uv.win.w;
    let h = uv.win.h;
    let cell_m = uv.win.cell_m;
    let half_x = 0.5 * (w - 1) as f64 * cell_m;
    let half_z = 0.5 * (h - 1) as f64 * cell_m;
    let (ox, oy) = uv.anchor_m;

    let sample_z = |wx: f64, wy: f64| -> f64 {
        let gx = (wx / cell_m).clamp(0.0, (w - 1) as f64);
        let gy = (wy / cell_m).clamp(0.0, (h - 1) as f64);
        let x0 = libm::floor(gx) as usize;
        let y0 = libm::floor(gy) as usize;
        let x1 = (x0 + 1).min(w - 1);
        let y1 = (y0 + 1).min(h - 1);
        let fx = gx - x0 as f64;
        let fy = gy - y0 as f64;
        let z00 = uv.z_graded[y0 * w + x0];
        let z10 = uv.z_graded[y0 * w + x1];
        let z01 = uv.z_graded[y1 * w + x0];
        let z11 = uv.z_graded[y1 * w + x1];
        (z00 * (1.0 - fx) + z10 * fx) * (1.0 - fy) + (z01 * (1.0 - fx) + z11 * fx) * fy
    };

    let br_wx = uv.bridge_center_m[0];
    let br_wy = uv.bridge_center_m[1];
    let mut j = String::with_capacity(480_000);
    let _ = write!(
        j,
        "{{\"w\":{},\"h\":{},\"cellM\":{:.4},\"bridgePos\":[{:.2},{:.2},{:.2}],\"bridgeSpan\":{:.2},\"bridgeYaw\":{:.4},\"polityId\":{},\"mapdocBlake3\":\"{}\",\"prices\":[{:.2},{:.2},{:.2},{:.2},{:.2}],\"kitUniqueTris\":{},\"kitInstTotal\":{},\"streetTris\":{},\"treeCount\":{},\"farmCount\":{},\"elev\":[",
        w, h, cell_m,
        br_wx - half_x,
        sample_z(br_wx, br_wy) + uv.bridge.clearance_m,
        -(br_wy - half_z),
        uv.bridge.span_m,
        uv.approach_azimuth_rad,
        uv.r3_polity_id,
        ex.mapdoc_blake3,
        uv.r4_prices.timber, uv.r4_prices.stone, uv.r4_prices.lime_brick, uv.r4_prices.concrete, uv.r4_prices.steel,
        ex.kit_atlas.total_unique_tris, ex.kit_atlas.total_instances,
        ex.street_tris, ex.tree_count, ex.farm_plot_count
    );
    for (i, z) in uv.z_graded.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", z);
    }
    j.push_str("],\"dz\":[");
    for (i, (a, b)) in uv.z_graded.iter().zip(uv.z_before.iter()).enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", a - b);
    }
    j.push_str("],\"water\":[");
    for (i, wt) in uv.water_m.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", wt);
    }
    j.push_str("],\"bldgs\":[");
    for (i, p) in uv.morphology.parcels.iter().enumerate() {
        if i > 0 { j.push(','); }
        let wx = p.rec.x_m() + ox;
        let wy = p.rec.y_m() + oy;
        let gy = sample_z(wx, wy);
        let _ = write!(
            j,
            "[{:.2},{:.2},{:.2},{:.2},{:.2},{:.3},{},{},{},{},{},{}]",
            wx - half_x, gy, -(wy - half_z),
            p.rec.width_dm as f64 * 0.1,
            p.rec.depth_dm as f64 * 0.1,
            (p.rec.heading_deg as f64) * core::f64::consts::PI / 180.0,
            p.ir.floors.max(1),
            p.ir.system,
            p.ir.wwr_pct,
            p.ir.ruin_stage,
            p.ir.roof_kind,
            p.ir.roof_pitch_deg
        );
    }
    j.push_str("],\"kitMeshes\":[");
    let kit_meshes = r8_realization::build_kit_base_meshes();
    for (ki, km) in kit_meshes.iter().enumerate() {
        if ki > 0 { j.push(','); }
        j.push_str("{\"p\":[");
        for (vi, idx) in km.indices.iter().enumerate() {
            if vi > 0 { j.push(','); }
            let p = km.positions[*idx as usize];
            let _ = write!(j, "{:.3},{:.3},{:.3}", p[0], p[1], p[2]);
        }
        j.push_str("],\"n\":[");
        for (vi, idx) in km.indices.iter().enumerate() {
            if vi > 0 { j.push(','); }
            let n = km.normals[*idx as usize];
            let _ = write!(j, "{:.2},{:.2},{:.2}", n[0], n[1], n[2]);
        }
        j.push_str("]}");
    }
    j.push_str("],\"streets\":[");
    for (i, p) in ex.street_mesh.positions.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2},{:.2},{:.2}", p[0], p[1], p[2]);
    }
    j.push_str("],\"streetIdx\":[");
    for (i, idx) in ex.street_mesh.indices.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{}", idx);
    }
    j.push_str("],\"trees\":[");
    for (i, t) in ex.trees.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "[{:.1},{:.1},{:.1},{:.1},{}]", t.pos[0], t.pos[1], t.pos[2], t.height_m, t.species);
    }
    j.push_str("],\"farms\":[");
    for (i, f) in ex.farms.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(
            j,
            "[{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1}]",
            f.corners[0][0], f.corners[0][1], f.corners[0][2],
            f.corners[1][0], f.corners[1][1], f.corners[1][2],
            f.corners[2][0], f.corners[2][1], f.corners[2][2],
            f.corners[3][0], f.corners[3][1], f.corners[3][2]
        );
    }
    j.push_str("],\"kits\":[");
    let mut first_k = true;
    for (kind_i, list) in ex.kit_atlas.instances_by_kit.iter().enumerate() {
        for inst in list {
            if !first_k { j.push(','); }
            first_k = false;
            let _ = write!(
                j,
                "[{},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2},{:.3},{}]",
                kind_i, inst.pos[0], inst.pos[1], inst.pos[2],
                inst.scale[0], inst.scale[1], inst.scale[2],
                inst.yaw_rad, inst.mat_id
            );
        }
    }
    j.push_str("]}");

    let html = r##"<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Living World — Unified Valley WebGL 2 Viewer (Instanced LOD2)</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#090d14;color:#e2e8f0;font-family:ui-sans-serif,system-ui,sans-serif;overflow:hidden}
  canvas{display:block;width:100vw;height:100vh}
  #hud{position:fixed;top:12px;left:12px;background:rgba(12,18,30,.86);border:1px solid #263449;border-radius:8px;padding:10px 12px;font-size:12px;max-width:340px;backdrop-filter:blur(6px)}
  #hud h1{font-size:13.5px;margin-bottom:4px}
  #hud .sub{font-size:10.5px;color:#94a3b8;margin-bottom:8px}
  .row{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px}
  button{background:#111927;color:#e2e8f0;border:1px solid #334155;border-radius:5px;padding:4px 8px;font-size:11px;cursor:pointer}
  button.on{background:#0284c7;border-color:#38bdf8}
  #stats{font-family:ui-monospace,Menlo,monospace;font-size:10.5px;color:#cbd5e1;line-height:1.45}
</style></head><body>
<canvas id="c"></canvas>
<div id="hud">
  <h1>Unified Atlas Living Valley — WebGL 2</h1>
  <div class="sub">R1+R2+R4 prices → R3 polity → R5a highway/bridge/quarry → R6 curved streets → R7 → Instanced LOD2 Kits</div>
  <div class="row">
    <button id="bLod1" class="on">LOD1 Facade Shader</button>
    <button id="bLod2">LOD2 Instanced Kits</button>
    <button id="bFly">FPV Fly (WASD+QE)</button>
    <button id="bCut">Cutout Hole</button>
  </div>
  <div id="stats">Initializing WebGL 2…</div>
</div>
<script>
const D = __R8V2_DATA__;
(function(){
  const cv = document.getElementById('c');
  const gl = cv.getContext('webgl2',{antialias:true});
  if(!gl){ document.getElementById('stats').textContent='WebGL 2 unavailable'; return; }
  function resize(){ const d=Math.min(2,devicePixelRatio||1); cv.width=innerWidth*d; cv.height=innerHeight*d; gl.viewport(0,0,cv.width,cv.height); }
  addEventListener('resize',resize); resize();

  const VS_MAIN = `#version 300 es
  in vec3 aPos; in vec3 aNrm; in vec3 aCol; in vec3 aMeta;
  uniform mat4 uVP;
  out vec3 vNrm; out vec3 vCol; out vec3 vPos; out vec3 vMeta;
  void main(){ vNrm=aNrm; vCol=aCol; vPos=aPos; vMeta=aMeta; gl_Position=uVP*vec4(aPos,1.0); }`;
  const FS_MAIN = `#version 300 es
  precision highp float;
  in vec3 vNrm; in vec3 vCol; in vec3 vPos; in vec3 vMeta;
  uniform int uCutout; uniform int uFacade;
  out vec4 o;
  void main(){
    if(uCutout==1 && abs(vPos.x-180.0)<22.0 && abs(vPos.z+70.0)<22.0) discard;
    vec3 col = vCol;
    if(uFacade==1 && vMeta.x > 0.5 && abs(vNrm.y) < 0.35){
      float floors = vMeta.y;
      float wwr = vMeta.z;
      float fy = fract(vPos.y / 3.1);
      float fx = fract((vPos.x + vPos.z) / 2.8);
      bool winBand = fy > (0.5 - 0.34*wwr) && fy < (0.5 + 0.34*wwr) && fx > 0.22 && fx < 0.78;
      if(winBand) col = mix(vec3(0.08,0.13,0.20), vec3(0.45,0.65,0.82), 0.35 + 0.3*clamp(vNrm.y+0.5,0.0,1.0));
      else if(fy < 0.12) col *= 0.78;
      else if(floors > 0.0) col *= (0.94 + 0.06*sin(vPos.x*2.1));
    }
    vec3 L = normalize(vec3(0.55,0.82,0.35));
    float d = max(0.18, dot(normalize(vNrm), L));
    o = vec4(col * (0.28 + 0.76 * d), 1.0);
  }`;

  const VS_INST = `#version 300 es
  in vec3 aPos; in vec3 aNrm;
  in vec3 iPos; in vec3 iScl; in float iYaw; in vec3 iCol;
  uniform mat4 uVP;
  out vec3 vNrm; out vec3 vCol;
  void main(){
    float c=cos(iYaw), s=sin(iYaw);
    vec3 sp = aPos * iScl;
    vec3 rp = vec3(sp.x*c - sp.z*s, sp.y, sp.x*s + sp.z*c) + iPos;
    vNrm = vec3(aNrm.x*c - aNrm.z*s, aNrm.y, aNrm.x*s + aNrm.z*c);
    vCol = iCol;
    gl_Position = uVP * vec4(rp, 1.0);
  }`;
  const FS_INST = `#version 300 es
  precision highp float;
  in vec3 vNrm; in vec3 vCol;
  out vec4 o;
  void main(){
    float d = max(0.22, dot(normalize(vNrm), normalize(vec3(0.55,0.82,0.35))));
    o = vec4(vCol * (0.28 + 0.75 * d), 1.0);
  }`;

  function compile(vs,fs){
    const s1=gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(s1,vs); gl.compileShader(s1);
    const s2=gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(s2,fs); gl.compileShader(s2);
    const p=gl.createProgram(); gl.attachShader(p,s1); gl.attachShader(p,s2); gl.linkProgram(p); return p;
  }
  const progMain=compile(VS_MAIN,FS_MAIN), progInst=compile(VS_INST,FS_INST);

  function mkVao(pos,nrm,col,meta){
    const vao=gl.createVertexArray(); gl.bindVertexArray(vao);
    const bind=(name,arr,sz)=>{
      const loc=gl.getAttribLocation(progMain,name); if(loc<0) return;
      const b=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(arr),gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc,sz,gl.FLOAT,false,0,0);
    };
    bind('aPos',pos,3); bind('aNrm',nrm,3); bind('aCol',col,3); bind('aMeta',meta,3);
    return {vao, count:pos.length/3};
  }
  function pushTri(P,N,C,M,a,b,c,col,m){
    const ux=b[0]-a[0], uy=b[1]-a[1], uz=b[2]-a[2];
    const vx=c[0]-a[0], vy=c[1]-a[1], vz=c[2]-a[2];
    let nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
    const l=Math.hypot(nx,ny,nz)||1; nx/=l; ny/=l; nz/=l;
    P.push(...a,...b,...c);
    for(let i=0;i<3;i++){ N.push(nx,ny,nz); C.push(...col); M.push(...m); }
  }
  function pushBox(P,N,C,M,cx,cy,cz,w,h,d,yaw,col,m){
    const hw=w/2, hd=d/2, c=Math.cos(yaw), s=Math.sin(yaw);
    const pt=(lx,ly,lz)=>[cx+lx*c-lz*s, cy+ly, cz+lx*s+lz*c];
    const v=[pt(-hw,0,-hd),pt(hw,0,-hd),pt(hw,0,hd),pt(-hw,0,hd),pt(-hw,h,-hd),pt(hw,h,-hd),pt(hw,h,hd),pt(-hw,h,hd)];
    const q=[[0,3,2,1],[4,5,6,7],[3,7,6,2],[1,5,4,0],[2,6,5,1],[0,4,7,3]];
    for(const f of q){ pushTri(P,N,C,M,v[f[0]],v[f[1]],v[f[2]],col,m); pushTri(P,N,C,M,v[f[0]],v[f[2]],v[f[3]],col,m); }
  }

  // Terrain mesh
  const TP=[],TN=[],TC=[],TM=[];
  const W=D.w, H=D.h, cm=D.cellM, hx=(W-1)*cm/2, hz=(H-1)*cm/2;
  const gP=(x,y)=>[x*cm-hx, D.elev[y*W+x], -(y*cm-hz)];
  const gC=(x,y)=>{
    const i=y*W+x;
    if(D.water[i]>0.05) return [0.12,0.42,0.68];
    const dz=Math.abs(D.dz[i]);
    if(dz>0.25) return [0.62,0.46,0.32];
    const h=D.elev[i];
    return h<188?[0.24,0.46,0.28]:h<208?[0.38,0.44,0.28]:[0.48,0.46,0.42];
  };
  for(let y=0;y<H-1;y++) for(let x=0;x<W-1;x++){
    const a=gP(x,y),b=gP(x+1,y),c=gP(x+1,y+1),d=gP(x,y+1), col=gC(x,y);
    pushTri(TP,TN,TC,TM,a,b,c,col,[0,0,0]); pushTri(TP,TN,TC,TM,a,c,d,col,[0,0,0]);
  }
  const terrainVao=mkVao(TP,TN,TC,TM);

  // Draped R6 curved streets + moist-bank farms + R5a bridge & pier
  const SP=[],SN=[],SC=[],SM=[];
  for(let i=0;i<D.streetIdx.length;i+=3){
    const ia=D.streetIdx[i]*3, ib=D.streetIdx[i+1]*3, ic=D.streetIdx[i+2]*3;
    const S=D.streets;
    pushTri(SP,SN,SC,SM,[S[ia],S[ia+1],S[ia+2]],[S[ib],S[ib+1],S[ib+2]],[S[ic],S[ic+1],S[ic+2]],[0.24,0.25,0.28],[0,0,0]);
  }
  for(const f of D.farms){
    const a=[f[0],f[1],f[2]],b=[f[3],f[4],f[5]],c=[f[6],f[7],f[8]],d=[f[9],f[10],f[11]];
    pushTri(SP,SN,SC,SM,a,b,c,[0.48,0.58,0.22],[0,0,0]); pushTri(SP,SN,SC,SM,a,c,d,[0.48,0.58,0.22],[0,0,0]);
  }
  pushBox(SP,SN,SC,SM, D.bridgePos[0], D.bridgePos[1], D.bridgePos[2], D.bridgeSpan, 1.3, 11.0, D.bridgeYaw, [0.68,0.65,0.58],[0,0,0]);
  pushBox(SP,SN,SC,SM, -80, D.bridgePos[1]-2.8, -(30*cm-hz), 28.0, 0.7, 4.4, 0, [0.46,0.31,0.18],[0,0,0]);
  const streetVao=mkVao(SP,SN,SC,SM);

  // Buildings with real R7 5-kind roofs + hollow 4-wall open-roof ruins
  const SYS_COL=[[0.64,0.50,0.34],[0.52,0.37,0.24],[0.64,0.63,0.60],[0.72,0.69,0.62],[0.70,0.36,0.28],[0.76,0.78,0.80],[0.45,0.58,0.70]];
  const ROOF_COL=[[0.48,0.48,0.50],[0.54,0.26,0.20],[0.44,0.34,0.28],[0.62,0.58,0.52],[0.38,0.42,0.48]];
  const BP=[],BN=[],BC=[],BM=[];
  for(const b of D.bldgs){
    const [x,y,z,w,d,yaw,fl,sys,wwr,ruin,roofKind,pitchDeg]=b;
    const h = fl*3.1;
    const hw=w/2, hd=d/2, c=Math.cos(yaw), s=Math.sin(yaw);
    const pt=(lx,ly,lz)=>[x+lx*c-lz*s, y+ly, z+lx*s+lz*c];
    const col = ruin>=2 ? [0.48,0.44,0.38] : (SYS_COL[sys]||[0.7,0.7,0.7]);
    const rcol = ROOF_COL[roofKind]||[0.45,0.40,0.36];
    if(ruin>=2){
      // Hollow 4-wall open-roof ruin (flyable aperture)
      const t=0.45, rh=Math.min(h, 3.6);
      pushBox(BP,BN,BC,BM, pt(0,-0.5,-hd+t/2)[0],y-0.5,pt(0,-0.5,-hd+t/2)[2], w,rh+0.5,t, yaw, col,[0,0,0]);
      pushBox(BP,BN,BC,BM, pt(0,-0.5, hd-t/2)[0],y-0.5,pt(0,-0.5, hd-t/2)[2], w,rh*0.75+0.5,t, yaw, col,[0,0,0]);
      pushBox(BP,BN,BC,BM, pt(-hw+t/2,-0.5,0)[0],y-0.5,pt(-hw+t/2,-0.5,0)[2], t,rh*0.9+0.5,d, yaw, col,[0,0,0]);
      pushBox(BP,BN,BC,BM, pt( hw-t/2,-0.5,0)[0],y-0.5,pt( hw-t/2,-0.5,0)[2], t,rh*0.65+0.5,d, yaw, col,[0,0,0]);
      continue;
    }
    pushBox(BP,BN,BC,BM,x,y-0.5,z,w,h+0.5,d,yaw,col,[1,fl,wwr/100]);
    const rise = Math.max(0.8, Math.min(4.8, Math.min(hw,hd)*Math.tan(Math.max(12,pitchDeg)*Math.PI/180)));
    if(roofKind===1){ // Gable prism
      const a=pt(-hw,h,-hd),b1=pt(hw,h,-hd),c1=pt(hw,h,hd),d1=pt(-hw,h,hd),r0=pt(-hw,h+rise,0),r1=pt(hw,h+rise,0);
      pushTri(BP,BN,BC,BM,a,b1,r1,rcol,[0,0,0]); pushTri(BP,BN,BC,BM,a,r1,r0,rcol,[0,0,0]);
      pushTri(BP,BN,BC,BM,c1,d1,r0,rcol,[0,0,0]); pushTri(BP,BN,BC,BM,c1,r0,r1,rcol,[0,0,0]);
      pushTri(BP,BN,BC,BM,d1,a,r0,col,[0,0,0]); pushTri(BP,BN,BC,BM,b1,c1,r1,col,[0,0,0]);
    } else if(roofKind===2){ // Hip pyramid
      const a=pt(-hw,h,-hd),b1=pt(hw,h,-hd),c1=pt(hw,h,hd),d1=pt(-hw,h,hd),pk=pt(0,h+rise,0);
      pushTri(BP,BN,BC,BM,a,b1,pk,rcol,[0,0,0]); pushTri(BP,BN,BC,BM,b1,c1,pk,rcol,[0,0,0]);
      pushTri(BP,BN,BC,BM,c1,d1,pk,rcol,[0,0,0]); pushTri(BP,BN,BC,BM,d1,a,pk,rcol,[0,0,0]);
    } else if(roofKind===3){ // Octagonal DomeVault
      const rad=Math.min(hw,hd)*0.88, pk=pt(0,h+rad*0.85,0);
      for(let k=0;k<8;k++){
        const a0=k*Math.PI/4, a1=(k+1)*Math.PI/4;
        const p0=pt(Math.cos(a0)*rad,h,Math.sin(a0)*rad), p1=pt(Math.cos(a1)*rad,h,Math.sin(a1)*rad);
        pushTri(BP,BN,BC,BM,p1,p0,pk,rcol,[0,0,0]);
      }
    } else if(roofKind===4){ // Sawtooth industrial bay
      const nBay=2, bw=w/nBay;
      for(let bi=0;bi<nBay;bi++){
        const x0=-hw+bi*bw, x1=x0+bw;
        const a=pt(x0,h,-hd),b1=pt(x1,h,-hd),c1=pt(x1,h,hd),d1=pt(x0,h,hd),p0=pt(x0,h+1.8,-hd),p1=pt(x0,h+1.8,hd);
        pushTri(BP,BN,BC,BM,a,b1,p0,rcol,[0,0,0]); pushTri(BP,BN,BC,BM,c1,d1,p1,rcol,[0,0,0]);
        pushTri(BP,BN,BC,BM,p0,b1,c1,rcol,[0,0,0]); pushTri(BP,BN,BC,BM,p0,c1,p1,rcol,[0,0,0]);
        pushTri(BP,BN,BC,BM,a,p0,p1,[0.25,0.42,0.58],[0,0,0]); pushTri(BP,BN,BC,BM,a,p1,d1,[0.25,0.42,0.58],[0,0,0]);
      }
    } else { // Flat parapet
      pushBox(BP,BN,BC,BM,x,y+h,z,w*1.03,0.38,d*1.03,yaw,rcol,[0,0,0]);
    }
  }
  const bldgVao=mkVao(BP,BN,BC,BM);

  // Shared unit box VAO for instanced trees
  function mkInstVao(posArr, nrmArr){
    const vao=gl.createVertexArray(); gl.bindVertexArray(vao);
    const bp=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,bp); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(posArr),gl.STATIC_DRAW);
    const lp=gl.getAttribLocation(progInst,'aPos'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp,3,gl.FLOAT,false,0,0);
    const bn=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,bn); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(nrmArr),gl.STATIC_DRAW);
    const ln=gl.getAttribLocation(progInst,'aNrm'); gl.enableVertexAttribArray(ln); gl.vertexAttribPointer(ln,3,gl.FLOAT,false,0,0);
    return {vao, vertCount: posArr.length/3};
  }
  const uP=[],uN=[],uC=[],uM=[];
  pushBox(uP,uN,uC,uM,0,-0.5,0,1,1,1,0,[1,1,1],[0,0,0]);
  const treeVao=mkInstVao(uP,uN);
  // 6 DISTINCT real multi-part architectural kit VAOs exported from Rust `build_kit_base_meshes()`!
  const kitVaos=D.kitMeshes.map(km=>mkInstVao(km.p,km.n));

  function mkInstBuf(items){
    const p=new Float32Array(items.length*3), s=new Float32Array(items.length*3), y=new Float32Array(items.length), c=new Float32Array(items.length*3);
    items.forEach((it,i)=>{ p.set(it.p,i*3); s.set(it.s,i*3); y[i]=it.y; c.set(it.c,i*3); });
    const mk=(arr)=>{ const b=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.bufferData(gl.ARRAY_BUFFER,arr,gl.STATIC_DRAW); return b; };
    return {count:items.length, bp:mk(p), bs:mk(s), by:mk(y), bc:mk(c)};
  }
  const treeItems=D.trees.map(t=>({p:[t[0],t[1]+t[3]*0.55,t[2]],s:[t[3]*0.42,t[3]*0.72,t[3]*0.42],y:0,c:t[4]===0?[0.12,0.34,0.18]:[0.20,0.44,0.20]}));
  const treeInst=mkInstBuf(treeItems);
  const KIT_COL=[[0.14,0.22,0.32],[0.36,0.22,0.14],[0.78,0.76,0.70],[0.52,0.36,0.30],[0.64,0.62,0.58],[0.32,0.36,0.42]];
  const kitInstByKind=[0,1,2,3,4,5].map(ki=>mkInstBuf(D.kits.filter(k=>k[0]===ki).map(k=>({p:[k[1],k[2],k[3]],s:[k[4],k[5],k[6]],y:k[7],c:KIT_COL[ki]||[0.5,0.5,0.5]}))));

  function drawInst(vaoObj, ib){
    if(!ib.count) return;
    gl.bindVertexArray(vaoObj.vao);
    const bindI=(name,buf,sz)=>{
      const l=gl.getAttribLocation(progInst,name); gl.bindBuffer(gl.ARRAY_BUFFER,buf);
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l,sz,gl.FLOAT,false,0,0); gl.vertexAttribDivisor(l,1);
    };
    bindI('iPos',ib.bp,3); bindI('iScl',ib.bs,3); bindI('iYaw',ib.by,1); bindI('iCol',ib.bc,3);
    gl.drawArraysInstanced(gl.TRIANGLES,0,vaoObj.vertCount,ib.count);
  }

  // Camera math
  const matP=(fov,asp,n,f)=>{ const t=1/Math.tan(fov/2); return new Float32Array([t/asp,0,0,0,0,t,0,0,0,0,(f+n)/(n-f),-1,0,0,2*f*n/(n-f),0]); };
  const matL=(e,c,u)=>{ let z0=e[0]-c[0],z1=e[1]-c[1],z2=e[2]-c[2],zl=Math.hypot(z0,z1,z2)||1; z0/=zl;z1/=zl;z2/=zl;
    let x0=u[1]*z2-u[2]*z1,x1=u[2]*z0-u[0]*z2,x2=u[0]*z1-u[1]*z0,xl=Math.hypot(x0,x1,x2)||1; x0/=xl;x1/=xl;x2/=xl;
    let y0=z1*x2-z2*x1,y1=z2*x0-z0*x2,y2=z0*x1-z1*x0;
    return new Float32Array([x0,y0,z0,0,x1,y1,z1,0,x2,y2,z2,0,-(x0*e[0]+x1*e[1]+x2*e[2]),-(y0*e[0]+y1*e[1]+y2*e[2]),-(z0*e[0]+z1*e[1]+z2*e[2]),1]); };
  const mul=(a,b)=>{ const o=new Float32Array(16); for(let i=0;i<4;i++) for(let j=0;j<4;j++) o[i*4+j]=a[j]*b[i*4]+a[j+4]*b[i*4+1]+a[j+8]*b[i*4+2]+a[j+12]*b[i*4+3]; return o; };

  let yaw=0.7,pitch=0.45,dist=560,target=[0,192,-20],drag=false,lx=0,ly=0;
  let fly=false,lod2=false,cutout=false,flyPos=[0,260,360],keys={};
  cv.onmousedown=e=>{drag=true;lx=e.clientX;ly=e.clientY;}; addEventListener('mouseup',()=>drag=false);
  addEventListener('mousemove',e=>{if(!drag)return;yaw-=(e.clientX-lx)*0.005;pitch=Math.max(-1.2,Math.min(1.4,pitch+(e.clientY-ly)*0.005));lx=e.clientX;ly=e.clientY;});
  cv.onwheel=e=>{dist=Math.max(60,Math.min(1400,dist+e.deltaY*0.6));};
  addEventListener('keydown',e=>keys[e.key.toLowerCase()]=true); addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
  const b1=document.getElementById('bLod1'),b2=document.getElementById('bLod2'),bf=document.getElementById('bFly'),bc=document.getElementById('bCut');
  b1.onclick=()=>{lod2=false;b1.classList.add('on');b2.classList.remove('on');};
  b2.onclick=()=>{lod2=true;b2.classList.add('on');b1.classList.remove('on');};
  bf.onclick=()=>{fly=!fly;bf.classList.toggle('on',fly);};
  bc.onclick=()=>{cutout=!cutout;bc.classList.toggle('on',cutout);};

  let last=performance.now(),fps=60;
  function frame(now){
    const dt=Math.min(0.1,(now-last)/1000); last=now; fps=fps*0.9+(1/Math.max(0.001,dt))*0.1;
    let eye,cen;
    if(fly){
      const sp=100*dt, fx=Math.sin(yaw)*Math.cos(pitch), fy=-Math.sin(pitch), fz=Math.cos(yaw)*Math.cos(pitch), rx=Math.cos(yaw), rz=-Math.sin(yaw);
      if(keys['w']){flyPos[0]+=fx*sp;flyPos[1]+=fy*sp;flyPos[2]+=fz*sp;}
      if(keys['s']){flyPos[0]-=fx*sp;flyPos[1]-=fy*sp;flyPos[2]-=fz*sp;}
      if(keys['d']){flyPos[0]+=rx*sp;flyPos[2]+=rz*sp;} if(keys['a']){flyPos[0]-=rx*sp;flyPos[2]-=rz*sp;}
      if(keys['e'])flyPos[1]+=sp; if(keys['q'])flyPos[1]-=sp;
      eye=flyPos; cen=[eye[0]+fx,eye[1]+fy,eye[2]+fz];
    } else {
      eye=[target[0]+dist*Math.cos(pitch)*Math.sin(yaw),target[1]+dist*Math.sin(pitch),target[2]+dist*Math.cos(pitch)*Math.cos(yaw)]; cen=target;
    }
    const vp=mul(matP(0.92,cv.width/Math.max(1,cv.height),1,2600),matL(eye,cen,[0,1,0]));
    gl.enable(gl.DEPTH_TEST); gl.clearColor(0.06,0.09,0.14,1); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(progMain);
    gl.uniformMatrix4fv(gl.getUniformLocation(progMain,'uVP'),false,vp);
    gl.uniform1i(gl.getUniformLocation(progMain,'uCutout'),cutout?1:0);
    gl.uniform1i(gl.getUniformLocation(progMain,'uFacade'),0);
    gl.bindVertexArray(terrainVao.vao); gl.drawArrays(gl.TRIANGLES,0,terrainVao.count);
    gl.bindVertexArray(streetVao.vao); gl.drawArrays(gl.TRIANGLES,0,streetVao.count);
    gl.uniform1i(gl.getUniformLocation(progMain,'uFacade'),1);
    gl.bindVertexArray(bldgVao.vao); gl.drawArrays(gl.TRIANGLES,0,bldgVao.count);

    let draws=3;
    gl.useProgram(progInst);
    gl.uniformMatrix4fv(gl.getUniformLocation(progInst,'uVP'),false,vp);
    drawInst(treeVao, treeInst); draws++;
    if(lod2){ for(let ki=0;ki<kitVaos.length;ki++){ drawInst(kitVaos[ki], kitInstByKind[ki]); draws++; } }

    document.getElementById('stats').innerHTML =
      `FPS: ${fps.toFixed(0)} | Draws: ${draws} | Polity: #${D.polityId}<br>`+
      `Bldgs: ${D.bldgs.length} | Street tris: ${D.streetTris} | Trees: ${D.treeCount} | Farms: ${D.farmCount}<br>`+
      `LOD2 kits: ${D.kitUniqueTris} unique tris × ${D.kitInstTotal} instances (${lod2?'ON':'OFF'})<br>`+
      `R4 prices (T/S/B/C/St): ${D.prices.map(v=>v.toFixed(2)).join(' / ')}<br>`+
      `MapDoc v2 BLAKE3: ${D.mapdocBlake3.slice(0,14)}…`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
</script></body></html>"##.replace("__R8V2_DATA__", &j);
    let path = Path::new(out_path);
    if let Some(p) = path.parent() {
        let _ = fs::create_dir_all(p);
    }
    fs::write(path, &html).expect("write r8 v2 viewer");
    println!(
        "Emitted Unified R8 WebGL 2 3D City Viewer: {} ({} bytes, {:.2} MiB)",
        out_path,
        html.len(),
        html.len() as f64 / (1024.0 * 1024.0)
    );
}

#[allow(dead_code)]
fn f32_slice_to_b64(vals: &[f32]) -> String {
    let mut bytes = Vec::with_capacity(vals.len() * 4);
    for v in vals {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    b64_encode(&bytes)
}

#[allow(dead_code)]
fn emit_r8_viewer(out_path: &str) {
    let r5a = r5a_earthworks::build_r5a_visual_data();
    let r6 = r6_morphology::build_r6_visual_data();
    let (_, md_stats) = r8_realization::export_live_atlas_mapdoc_v2();
    let half_x = 0.5 * (r5a.w - 1) as f64 * r5a.cell_m;
    let half_z = 0.5 * (r5a.h - 1) as f64 * r5a.cell_m;

    // 1. Emit terrain heights + water + cut/fill + street flags
    let mut j = String::with_capacity(950_000);
    let _ = write!(
        j,
        "{{\"w\":{},\"h\":{},\"cellM\":{:.4},\"anchor\":[{:.2},{:.2}],\"bridge\":[{},{}],\"bridgeY\":{:.2},\"mapdocBlake3\":\"{}\",\"mapdocObj\":{},\"elev\":[",
        r5a.w, r5a.h, r5a.cell_m, r6.anchor_m.0, r6.anchor_m.1,
        r5a.bridge_x_range.0, r5a.bridge_x_range.1,
        r5a.graded_profile[r5a.bridge_x_range.0.saturating_sub(4)],
        md_stats.blake3, md_stats.object_count
    );
    for (i, z) in r5a.z_after.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", z);
    }
    j.push_str("],\"dz\":[");
    for (i, (a, b)) in r5a.z_after.iter().zip(r5a.z_before.iter()).enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", a - b);
    }
    j.push_str("],\"water\":[");
    for (i, w) in r5a.water_depth.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{:.2}", w);
    }
    j.push_str("],\"rock\":[");
    for (i, rk) in r5a.rock_id.iter().enumerate() {
        if i > 0 { j.push(','); }
        let _ = write!(j, "{}", rk);
    }

    // 2. Build real per-material LOD1 and LOD2 batched triangle buffers (world-centered coordinates!)
    type MatBatch = std::collections::BTreeMap<u8, (Vec<f32>, Vec<f32>)>;
    let mut lod_batches: [MatBatch; 2] = [MatBatch::new(), MatBatch::new()];
    let mut ruin_center = [0.0f64; 3];
    let mut lod2_showcase = 0usize;
    for (idx, pp) in r6.organized.parcels.iter().enumerate() {
        let mut ir = pp.ir;
        let is_ruin = idx == r6.organized.parcels.len() / 2;
        if is_ruin {
            ir.ruin_stage = r7_grammars::RuinStage::RoofCollapsed as u8;
            ir.flags |= r7_grammars::FLAG_FLYABLE_OPENING;
        }
        let mut p_world = pp.rec;
        let wx = (pp.rec.x_m() + r6.anchor_m.0) - half_x;
        let wz = (pp.rec.y_m() + r6.anchor_m.1) - half_z;
        p_world.x_dm = libm::round(wx * 10.0) as i32;
        p_world.y_dm = libm::round(wz * 10.0) as i32;
        if is_ruin {
            ruin_center = [wx, pp.elev_m + 3.0, wz];
        }
        let gz = [
            pp.elev_m - pp.slope * 6.0,
            pp.elev_m + pp.slope * 6.0,
            pp.elev_m - pp.slope * 4.0,
            pp.elev_m + pp.slope * 4.0,
        ];
        let site = r7_grammars::ClimateSite {
            temp_c: r6.win.temp_c,
            rain_mm: r6.win.rain_mm,
            snow_load_kpa: 0.4,
            wind_m_s: 5.0,
            table_m: pp.table_m,
            slope: pp.slope,
            pozzolana: r6.win.ash,
            rock_id: pp.rock_id,
            bio: 0.6,
            gravity_m_s2: living_world_phase0::EARTH_GRAVITY,
        };
        let near_core = pp.rec.x_m().hypot(pp.rec.y_m()) < 90.0;
        let do_lod2_here = is_ruin || (near_core && lod2_showcase < 3);
        if near_core && !is_ruin && lod2_showcase < 3 {
            lod2_showcase += 1;
        }
        for (li, lod) in [(0usize, 1u8), (1usize, 2u8)] {
            // LOD1 emits real geometry for all 210 buildings (~6.6k tris);
            // LOD2 expands full R7 AST geometry on the showcase hollow ruin + 3 civic-core buildings (< 2.0 MiB HTML).
            let eff_lod = if lod == 2 && !do_lod2_here { 1 } else { lod };
            let m = r8_realization::build_building_mesh(&p_world, &ir, gz, &site, eff_lod);
            for ti in 0..m.tri_count() {
                let mat = m.material_ids[ti];
                let entry = lod_batches[li].entry(mat).or_default();
                for k in 0..3 {
                    let vi = m.indices[ti * 3 + k] as usize;
                    entry.0.extend_from_slice(&m.positions[vi]);
                    entry.1.extend_from_slice(&m.normals[vi]);
                }
            }
        }
    }

    let _ = write!(j, "],\"ruinPos\":[{:.1},{:.1},{:.1}],\"lods\":[", ruin_center[0], ruin_center[1], ruin_center[2]);
    for (li, map) in lod_batches.iter().enumerate() {
        if li > 0 { j.push(','); }
        j.push('[');
        for (bi, (mat, (pos, norm))) in map.iter().enumerate() {
            if bi > 0 { j.push(','); }
            let _ = write!(
                j,
                "{{\"mat\":{},\"verts\":{},\"pos\":\"{}\",\"norm\":\"{}\"}}",
                mat,
                pos.len() / 3,
                f32_slice_to_b64(pos),
                f32_slice_to_b64(norm)
            );
        }
        j.push(']');
    }
    j.push_str("]}");

    let html = r##"<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>R8 — Live Atlas WebGL 2 3D City &amp; Terrain Viewer</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#090d14;color:#e2e8f0;font-family:ui-sans-serif,system-ui,sans-serif;overflow:hidden}
  canvas{display:block;width:100vw;height:100vh}
  .hud{position:fixed;top:10px;left:10px;background:rgba(13,19,32,0.86);border:1px solid #253047;border-radius:8px;padding:10px 12px;font-size:12px;max-width:310px;backdrop-filter:blur(6px)}
  .hud h1{font-size:13.5px;margin-bottom:4px;color:#38bdf8}
  .hud .sub{font-size:10.5px;color:#94a3b8;margin-bottom:8px}
  .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
  button{background:#131d31;color:#e2e8f0;border:1px solid #334155;border-radius:5px;padding:4px 9px;font-size:11px;cursor:pointer}
  button.active,button:hover{border-color:#38bdf8;color:#38bdf8}
  .stats{margin-top:8px;font-family:ui-monospace,monospace;font-size:11px;line-height:1.45;color:#cbd5e1}
  .tip{position:fixed;bottom:10px;left:10px;background:rgba(13,19,32,0.78);border:1px solid #253047;border-radius:6px;padding:5px 10px;font-size:11px;color:#94a3b8}
</style></head><body>
<canvas id="gl"></canvas>
<div class="hud">
  <h1>Track R8 — WebGL 2 Live Atlas City</h1>
  <div class="sub">Real emitted R7 AST→R8 Mesh3D · 210+ buildings + MasonryArch bridge · MapDoc v2 validated</div>
  <div class="row">
    <button id="lodBtn" class="active">LOD: 1</button>
    <button id="camBtn">Mode: Orbit</button>
    <button id="cutBtn">Cutout Hole: Off</button>
    <button id="ruinBtn">Focus Ruin</button>
  </div>
  <div class="stats" id="stats">Initializing WebGL 2...</div>
</div>
<div class="tip">Orbit: Drag to rotate · Wheel to zoom | Fly (WASD + Q/E + Drag)</div>
<script id="r8-data" type="application/json">__R8_DATA__</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById('r8-data').textContent);
  const MAT_COL = [
    [0.58,0.61,0.65],[0.29,0.32,0.36],[0.79,0.68,0.44],[0.76,0.79,0.78],[0.45,0.43,0.40],[0.54,0.48,0.62],
    [0.72,0.52,0.34],[0.72,0.30,0.24],[0.52,0.36,0.21],[0.64,0.69,0.73],[0.38,0.66,0.88]
  ];
  const cv = document.getElementById('gl');
  const gl = cv.getContext('webgl2', { antialias: true });
  if (!gl) { document.getElementById('stats').textContent = 'WebGL 2 unavailable'; return; }

  function decodeF32(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(bytes.buffer);
  }

  const VS = `#version 300 es
  in vec3 aPos; in vec3 aNorm; in vec3 aCol;
  uniform mat4 uVP;
  out vec3 vNorm; out vec3 vCol; out vec3 vPos;
  void main(){ vNorm=aNorm; vCol=aCol; vPos=aPos; gl_Position=uVP*vec4(aPos,1.0); }`;
  const FS = `#version 300 es
  precision mediump float;
  in vec3 vNorm; in vec3 vCol; in vec3 vPos;
  uniform int uCutout; uniform vec3 uRuin;
  out vec4 outCol;
  void main(){
    if(uCutout==1 && abs(vPos.x+160.0)<22.0 && abs(vPos.z+90.0)<22.0 && vPos.y<215.0) discard;
    vec3 L = normalize(vec3(0.55, 0.78, 0.35));
    float diff = max(0.18, dot(normalize(vNorm), L));
    float sky = 0.25 + 0.15 * max(0.0, vNorm.y);
    vec3 col = vCol * (diff * 0.85 + sky);
    if(length(vPos.xz - uRuin.xz) < 12.0 && vPos.y > uRuin.y - 6.0) col = mix(col, vec3(1.0,0.45,0.2), 0.18);
    outCol = vec4(col, 1.0);
  }`;
  function sh(t, s){ const o=gl.createShader(t); gl.shaderSource(o,s); gl.compileShader(o); return o; }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const aPos = gl.getAttribLocation(prog,'aPos');
  const aNorm = gl.getAttribLocation(prog,'aNorm');
  const aCol = gl.getAttribLocation(prog,'aCol');
  const uVP = gl.getUniformLocation(prog,'uVP');
  const uCutout = gl.getUniformLocation(prog,'uCutout');
  const uRuin = gl.getUniformLocation(prog,'uRuin');

  function makeVao(posArr, normArr, colArr) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, posArr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    const bn = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bn); gl.bufferData(gl.ARRAY_BUFFER, normArr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(aNorm); gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);
    const bc = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bc); gl.bufferData(gl.ARRAY_BUFFER, colArr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(aCol); gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, 0, 0);
    return { vao, count: posArr.length / 3 };
  }

  // Build terrain mesh from real 64x64 atlas_river_local.bin
  const W = D.w, H = D.h, cm = D.cellM;
  const hx = 0.5*(W-1)*cm, hz = 0.5*(H-1)*cm;
  const tPos=[], tNorm=[], tCol=[];
  const hAt=(x,y)=>D.elev[Math.max(0,Math.min(H-1,y))*W+Math.max(0,Math.min(W-1,x))];
  const colAt=(x,y)=>{
    const i=y*W+x;
    if(D.water[i]>0.05) return [0.06,0.48,0.78];
    if(Math.abs(D.dz[i])>0.25) return [0.58,0.52,0.42];
    const t=(D.elev[i]-168)/72;
    return [0.22+0.26*t, 0.34+0.18*t, 0.18+0.16*t];
  };
  const normAt=(x,y)=>{
    const gx=(hAt(x+1,y)-hAt(x-1,y))/(2*cm), gz=(hAt(x,y+1)-hAt(x,y-1))/(2*cm);
    const l=Math.hypot(gx,1,gz); return [-gx/l, 1/l, -gz/l];
  };
  for(let y=0;y<H-1;y++) for(let x=0;x<W-1;x++){
    const pts=[[x,y],[x,y+1],[x+1,y+1],[x,y],[x+1,y+1],[x+1,y]];
    for(const [px,py] of pts){
      tPos.push(px*cm-hx, hAt(px,py), py*cm-hz);
      tNorm.push(...normAt(px,py));
      tCol.push(...colAt(px,py));
    }
  }
  const terrainVao = makeVao(new Float32Array(tPos), new Float32Array(tNorm), new Float32Array(tCol));

  // Add simple R5a/R7 bridge deck slab across river canyon at y=36
  const bPos=[], bNorm=[], bCol=[];
  const bx0 = D.bridge[0]*cm-hx, bx1 = (D.bridge[1]+1)*cm-hx, bz = 36.5*cm-hz, by = D.bridgeY;
  const deck = [
    [bx0,by,bz-6],[bx1,by,bz-6],[bx1,by,bz+6],[bx0,by,bz-6],[bx1,by,bz+6],[bx0,by,bz+6],
    [bx0,by-2,bz-6],[bx1,by,bz-6],[bx0,by,bz-6],[bx0,by-2,bz-6],[bx1,by-2,bz-6],[bx1,by,bz-6]
  ];
  for(const p of deck){ bPos.push(...p); bNorm.push(0,1,0); bCol.push(0.75,0.72,0.65); }
  const bridgeVao = makeVao(new Float32Array(bPos), new Float32Array(bNorm), new Float32Array(bCol));

  // Decode real LOD1 & LOD2 building batches
  const lodVaos = D.lods.map(list => list.map(b => {
    const pos = decodeF32(b.pos), norm = decodeF32(b.norm);
    const col = new Float32Array(pos.length);
    const mc = MAT_COL[b.mat] || [0.7,0.7,0.7];
    for(let i=0;i<pos.length;i+=3){ col[i]=mc[0]; col[i+1]=mc[1]; col[i+2]=mc[2]; }
    return makeVao(pos, norm, col);
  }));

  function mat4Persp(fov, asp, n, f){
    const t=1/Math.tan(fov/2), nf=1/(n-f);
    return new Float32Array([t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)*nf,-1, 0,0,2*f*n*nf,0]);
  }
  function mat4Look(e, c, u){
    let zx=e[0]-c[0], zy=e[1]-c[1], zz=e[2]-c[2], zl=Math.hypot(zx,zy,zz); zx/=zl;zy/=zl;zz/=zl;
    let xx=u[1]*zz-u[2]*zy, xy=u[2]*zx-u[0]*zz, xz=u[0]*zy-u[1]*zx, xl=Math.hypot(xx,xy,xz); xx/=xl;xy/=xl;xz/=xl;
    let yx=zy*xz-zz*xy, yy=zz*xx-zx*xz, yz=zx*xy-zy*xx;
    return new Float32Array([xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0, -(xx*e[0]+xy*e[1]+xz*e[2]),-(yx*e[0]+yy*e[1]+yz*e[2]),-(zx*e[0]+zy*e[1]+zz*e[2]),1]);
  }
  function mul(a,b){
    const o=new Float32Array(16);
    for(let i=0;i<4;i++) for(let j=0;j<4;j++) o[j*4+i]=a[i]*b[j*4]+a[4+i]*b[j*4+1]+a[8+i]*b[j*4+2]+a[12+i]*b[j*4+3];
    return o;
  }

  let lodIdx = 0, flyMode = false, cutout = 0;
  let target = [D.anchor[0]-hx, 200, D.anchor[1]-hz];
  let yaw = 0.7, pitch = 0.55, dist = 340;
  let flyPos = [target[0]+140, 265, target[2]+140];
  let dragging = false, lx = 0, ly = 0;
  const keys = {};
  window.addEventListener('keydown', e => keys[e.key.toLowerCase()] = true);
  window.addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
  cv.addEventListener('mousedown', e => { dragging=true; lx=e.clientX; ly=e.clientY; });
  window.addEventListener('mouseup', () => dragging=false);
  window.addEventListener('mousemove', e => {
    if(!dragging) return;
    const dx=e.clientX-lx, dy=e.clientY-ly; lx=e.clientX; ly=e.clientY;
    yaw -= dx*0.006; pitch = Math.max(-1.2, Math.min(1.35, pitch + dy*0.006));
  });
  cv.addEventListener('wheel', e => { dist = Math.max(40, Math.min(1200, dist + e.deltaY*0.35)); });

  document.getElementById('lodBtn').onclick = e => { lodIdx = 1-lodIdx; e.target.textContent = `LOD: ${lodIdx+1}`; };
  document.getElementById('camBtn').onclick = e => { flyMode = !flyMode; e.target.textContent = flyMode ? 'Mode: FPV Fly' : 'Mode: Orbit'; };
  document.getElementById('cutBtn').onclick = e => { cutout = 1-cutout; e.target.textContent = cutout ? 'Cutout Hole: On' : 'Cutout Hole: Off'; e.target.classList.toggle('active', !!cutout); };
  document.getElementById('ruinBtn').onclick = () => { target = [...D.ruinPos]; dist = 70; pitch = 0.35; flyMode = false; document.getElementById('camBtn').textContent = 'Mode: Orbit'; };

  let lastT = performance.now(), frames = 0, fpsAcc = 0, fps = 0;
  function frame(now){
    const dt = Math.min(0.1, (now - lastT)/1000); lastT = now;
    fpsAcc += dt; frames++; if(fpsAcc >= 0.4){ fps = frames/fpsAcc; frames = 0; fpsAcc = 0; }
    if(cv.width !== cv.clientWidth || cv.height !== cv.clientHeight){ cv.width = cv.clientWidth; cv.height = cv.clientHeight; }
    gl.viewport(0,0,cv.width,cv.height);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.05,0.08,0.13,1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    let eye, center;
    if(flyMode){
      const sp = 80 * dt;
      const fx = Math.sin(yaw)*Math.cos(pitch), fy = -Math.sin(pitch), fz = Math.cos(yaw)*Math.cos(pitch);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      if(keys['w']){ flyPos[0]+=fx*sp; flyPos[1]+=fy*sp; flyPos[2]+=fz*sp; }
      if(keys['s']){ flyPos[0]-=fx*sp; flyPos[1]-=fy*sp; flyPos[2]-=fz*sp; }
      if(keys['d']){ flyPos[0]+=rx*sp; flyPos[2]+=rz*sp; }
      if(keys['a']){ flyPos[0]-=rx*sp; flyPos[2]-=rz*sp; }
      if(keys['e']) flyPos[1]+=sp; if(keys['q']) flyPos[1]-=sp;
      eye = flyPos; center = [eye[0]+fx, eye[1]+fy, eye[2]+fz];
    } else {
      eye = [target[0]+dist*Math.cos(pitch)*Math.sin(yaw), target[1]+dist*Math.sin(pitch), target[2]+dist*Math.cos(pitch)*Math.cos(yaw)];
      center = target;
    }

    const vp = mul(mat4Persp(0.95, cv.width/Math.max(1,cv.height), 1, 2800), mat4Look(eye, center, [0,1,0]));
    gl.uniformMatrix4fv(uVP, false, vp);
    gl.uniform1i(uCutout, cutout);
    gl.uniform3fv(uRuin, D.ruinPos);

    let draws = 0, verts = 0;
    gl.bindVertexArray(terrainVao.vao); gl.drawArrays(gl.TRIANGLES, 0, terrainVao.count); draws++; verts += terrainVao.count;
    gl.bindVertexArray(bridgeVao.vao); gl.drawArrays(gl.TRIANGLES, 0, bridgeVao.count); draws++; verts += bridgeVao.count;
    for(const b of lodVaos[lodIdx]){ gl.bindVertexArray(b.vao); gl.drawArrays(gl.TRIANGLES, 0, b.count); draws++; verts += b.count; }

    document.getElementById('stats').innerHTML =
      `FPS: ${fps.toFixed(0)} | Draw calls: ${draws}<br>Verts: ${verts.toLocaleString()} | Tris: ${Math.round(verts/3).toLocaleString()}<br>MapDoc v2 objs: ${D.mapdocObj} | BLAKE3: ${D.mapdocBlake3.slice(0,12)}…`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
</script></body></html>"##.replace("__R8_DATA__", &j);
    let path = Path::new(out_path);
    if let Some(p) = path.parent() {
        let _ = fs::create_dir_all(p);
    }
    fs::write(path, &html).expect("write r8 viewer");
    println!(
        "Emitted R8 WebGL 2 3D City Viewer: {} ({} bytes, {:.2} MiB)",
        out_path,
        html.len(),
        html.len() as f64 / (1024.0 * 1024.0)
    );
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() >= 3 && args[1] == "--emit-workbench" {
        emit_workbench(&args[2]);
        return;
    }
    if args.len() >= 3 && args[1] == "--emit-r5a-viewer" {
        emit_r5a_viewer(&args[2]);
        return;
    }
    if args.len() >= 3 && args[1] == "--emit-r6-viewer" {
        emit_r6_viewer(&args[2]);
        return;
    }
    if args.len() >= 3 && args[1] == "--emit-mapdoc" {
        emit_mapdoc(&args[2]);
        return;
    }
    if args.len() >= 3 && args[1] == "--emit-colliders" {
        emit_colliders(&args[2]);
        return;
    }
    if args.len() >= 3 && args[1] == "--emit-r8-viewer" {
        emit_r8_viewer_v2(&args[2]);
        return;
    }

    let r1 = r1_materials::run_r1_diagnostics();
    let r2 = r2_biosphere::run_r2_diagnostics();
    let r3 = r3_evolution::run_r3_diagnostics();
    let r4 = r4_transport::run_r4_diagnostics();
    let r5a = r5a_earthworks::run_r5a_diagnostics();
    let r6 = r6_morphology::run_r6_diagnostics();
    let r7 = r7_grammars::run_r7_diagnostics();
    let r8 = r8_realization::run_r8_diagnostics();
    let al = atlas_live::run_atlas_live_diagnostics();

    println!("=== LIVING WORLD PHASE 0/1 DIAGNOSTICS ===");
    println!("--- Track R1: Geochemistry, Metallogeny & Aggregate Sorting ---");
    println!(
        "Gate R1-A | Bronze Cu-Sn median NN: {:.1} km | intra-Cu: {:.1} km | intra-Sn: {:.1} km",
        r1.bronze_cu_sn_median_km, r1.intra_cu_median_km, r1.intra_sn_median_km
    );
    println!(
        "Q-R1-01   | Extreme metallicity/age deposit count range: {}..{}",
        r1.extreme_min_deposits, r1.extreme_max_deposits
    );
    println!(
        "Gate R1-B | Pozzolana (limestone+ash): {:.3} | (limestone, no ash): {:.3} | (basalt+ash): {:.3}",
        r1.pozzolana_limestone_ash, r1.pozzolana_limestone_no_ash, r1.pozzolana_basalt_ash
    );
    println!(
        "Stone cost| Granite vs Sandstone (era_c0=1.0, S=0.2 m): {:.3} vs {:.3}",
        r1.stone_cost_granite_vs_sandstone.0, r1.stone_cost_granite_vs_sandstone.1
    );
    println!(
        "Gate R1-C | Atlas D50 (mm) [gorge..delta]: [{:.1}, {:.1}, {:.2}, {:.3}, {:.4}] | placer peak reach: {} ({:.3})",
        r1.atlas_d50_mm[0], r1.atlas_d50_mm[1], r1.atlas_d50_mm[2], r1.atlas_d50_mm[3], r1.atlas_d50_mm[4],
        r1.placer_peak_idx, r1.placer_peak_val
    );
    println!(
        "Gate R1-D | Gorge hydro (140 m3/s, 48 m head, eta=0.85): {:.2} MW | Wind (10 m/s): {:.2} W/m2",
        r1.gorge_hydro_mw, r1.wind_power_10ms_w_m2
    );
    println!(
        "Q-R1-04   | 0% ocean all-land: endorheic salt basins={}, coastal salt pans={}",
        r1.all_land_salt_basins, r1.all_land_coastal_pans
    );
    println!(
        "Gate R1-E | ResourceTileCell={} B | 30M raw={:.2} MB | 40x256x256 LRU={:.2} MB | BLAKE3={}",
        r1.cell_bytes, r1.full_30m_mb, r1.lru40_tile256_mb, r1.batch_blake3
    );

    println!();
    println!("--- Track R2: Living Biosphere, Timber Economy & Carrying Capacity ---");
    println!(
        "Gate R2-C | Constant T=14C | GS earth={:.3} vs 75tilt={:.3} | K_agri earth={:.2} vs 75tilt={:.2} | broadleaf={:.3} vs {:.3}",
        r2.gs_earth_vs_75tilt.0, r2.gs_earth_vs_75tilt.1,
        r2.k_agri_earth_vs_75tilt.0, r2.k_agri_earth_vs_75tilt.1,
        r2.broadleaf_earth_vs_75tilt.0, r2.broadleaf_earth_vs_75tilt.1
    );
    println!(
        "Gate R2-D | Smelter halo rings [4/12/25 km]: [{:.1}, {:.1}, {:.1}] m3/ha | regrown ring0={:.1} m3/ha",
        r2.smelter_ring_v[0], r2.smelter_ring_v[1], r2.smelter_ring_v[2], r2.regrown_ring0_v
    );
    println!(
        "Gate R2-E | Macro/local L1 err={:.4} | BiosphereTileCell={} B | 40x256x256 LRU={:.2} MB | BLAKE3={}",
        r2.macro_local_l1_err, r2.cell_bytes, r2.lru40_tile256_mb, r2.batch_blake3
    );

    println!();
    println!("--- Track R4: Anisotropic Transport, Networks & Price Tensor ---");
    println!(
        "Gate R4-A | Max grade: foot={:.3}, cart={:.3}, rail={:.3} | gravity cost (0.38/1.0/2.0 g)={:?}",
        r4.foot_max_grade, r4.cart_max_grade, r4.rail_max_grade, r4.gravity_cost_038_100_200
    );
    println!(
        "Gate R4-B | River crossing row y={} (narrow gorge <=9) | waterfall forces portage={}",
        r4.river_cross_y, r4.portage_bypassed_falls
    );
    println!(
        "Gate R4-C | Physarum: high-tier edges={} vs pairwise={} | Gini e1={:.3} -> e20={:.3} | depleted spur tier {:.2} -> {:.2}",
        r4.physarum_high_tier, r4.physarum_pairwise, r4.gini_epoch1, r4.gini_epoch20,
        r4.spur_tier_peak, r4.spur_tier_after_depletion
    );
    println!(
        "Gate R4-D | Iron price (distant cell) pre={:.2} vs rail={:.2} | mine-1 catchment share no_dep={:.3} vs with_dep={:.3}",
        r4.iron_price_pre_vs_rail.0, r4.iron_price_pre_vs_rail.1,
        r4.monopoly_share_no_dep, r4.monopoly_share_with_dep
    );
    println!(
        "Gate R4-E | 2-tile portal seam rel err={:.4}% | flat-plain BLAKE3={}",
        r4.seam_portal_rel_err_pct, r4.flat_plain_blake3
    );

    println!();
    println!("--- Live WorldBuilder V6.1 Fixtures (commit 1154a9f) ---");
    println!(
        "Atlas R1  | land={} | deposits={} (Fe={}, Cu={}, Sn={}, Au={}, PbZn={}) | pozzolana={} | salt={}",
        al.land_rows, al.total_deposits, al.fe_count, al.cu_count, al.sn_count, al.au_count, al.pbzn_count,
        al.pozzolana_cells, al.salt_cells_sampled
    );
    println!(
        "Atlas CuSn| Cu-Sn median NN={:.1} km | intra-Cu={:.1} km | intra-Sn={:.1} km",
        al.cu_sn_median_km, al.intra_cu_median_km, al.intra_sn_median_km
    );
    println!(
        "Atlas D50 | hw med={:.2} mm | mid med={:.2} mm | delta slope p10/50/90={:?} | w_med={:.1} m | h_med={:.2} m",
        al.hw_d50_median_mm, al.mid_d50_median_mm, al.delta_slope_p10_p50_p90, al.delta_w_median_m, al.delta_h_median_m
    );
    println!(
        "Delta D50 | raw p10/50/90={:?} mm | corrected p10/50/90={:?} mm",
        al.delta_raw_d50_p10_p50_p90, al.delta_corr_d50_p10_p50_p90
    );
    println!(
        "Atlas R2  | mean PFT [n,b,g,r,s]={:?} | timber mean={:.1} max={:.1} m3/ha | GS={:.3} | macro/local L1={:.4}",
        al.atlas_mean_pft, al.atlas_mean_timber, al.atlas_max_timber, al.atlas_gs, al.atlas_macro_local_l1
    );
    println!(
        "Atlas K   | K_agri riparian={:.2} vs upland={:.2} | tilted(75deg): T={:.2}C sr={:.2}C GS={:.3} K_mean={:.2} broadleaf={:.3}",
        al.atlas_k_agri_riparian, al.atlas_k_agri_upland, al.tilted_temp_c, al.tilted_sr_c,
        al.tilted_gs, al.tilted_k_agri_mean, al.tilted_broadleaf
    );
    println!(
        "Atlas R4  | ridge [{:.1}..{:.1}] m | straight={:.2} km | foot={:.2} km (maxG={:.3}) | cart={:.2} km (maxG={:.3}) | rail={:.2} km (maxG={:.3})",
        al.ridge_elev_range_m[0], al.ridge_elev_range_m[1], al.straight_km,
        al.foot_km, al.foot_max_grade, al.cart_km, al.cart_max_grade, al.rail_km, al.rail_max_grade
    );
    println!(
        "Tunnel/Seam| rail detour excess={:.2} km | direct tunnel={:.2} km | live 2-tile portal err={:.4}% | fixtures BLAKE3={}",
        al.rail_detour_excess_km, al.direct_tunnel_km, al.live_seam_portal_err_pct, al.atlas_blake3
    );

    println!();
    println!("--- Track R3: Coupled R1+R4+R3 Millennia Evolution (10,000 yr, 400 x 25 yr) ---");
    println!(
        "Gate R3-A | T_furnace coal={:.1} C vs hydro={:.1} C (hydro motive={:.3}) | struct ash-coast={:.3} vs coal={:.3}",
        r3.coal_t_furnace, r3.hydro_t_furnace, r3.hydro_motive, r3.ash_struct, r3.coal_struct
    );
    println!(
        "Gate R3-B | trade hub={:.3} vs int={:.3} | innov hub={:.3} vs int={:.3} | steward stressed={:.3} vs abund={:.3} | std={:?}",
        r3.hub_trade_vs_interior.0, r3.hub_trade_vs_interior.1,
        r3.hub_innov_vs_interior.0, r3.hub_innov_vs_interior.1,
        r3.stressed_steward_vs_abundant.0, r3.stressed_steward_vs_abundant.1,
        r3.culture_trait_std
    );
    println!(
        "Gate R3-C | collapse ruins={} (max={:.3}) | global survival ratio={:.3}",
        r3.collapse_ruin_count, r3.collapse_max_ruin, r3.collapse_survival_ratio
    );
    println!(
        "Gate R3-D | atlas V7 n={} coast={} edges=(ov={}, mar={}) | folded rock hist={:?} | 10kyr runtime={:.2} ms | ruins={} surv={:.3}",
        r3.atlas_nodes, r3.atlas_coastal_nodes, r3.atlas_overland_edges, r3.atlas_maritime_edges,
        r3.atlas_rock_hist, r3.atlas_elapsed_ms, r3.atlas_ruin_count, r3.atlas_base_survival
    );
    println!(
        "Sensit.   | base T={:.1} C pop={:.0} | low_res T={:.1} C | trade low={:.0} high={:.0} ({:+.1}%) | coast_trade low={:.0} high={:.0} ({:+.1}%) | stew20/85 ruins={}/{} ore={:.3}/{:.3} | BLAKE3={}",
        r3.atlas_base_t_furnace, r3.atlas_base_pop, r3.atlas_low_res_t_furnace,
        r3.atlas_low_trade_pop, r3.atlas_high_trade_pop,
        100.0 * (r3.atlas_high_trade_pop / r3.atlas_low_trade_pop.max(1.0) - 1.0),
        r3.atlas_low_trade_coastal_pop, r3.atlas_high_trade_coastal_pop,
        100.0 * (r3.atlas_high_trade_coastal_pop / r3.atlas_low_trade_coastal_pop.max(1.0) - 1.0),
        r3.atlas_low_steward_ruins, r3.atlas_high_steward_ruins,
        r3.atlas_low_steward_ore, r3.atlas_high_steward_ore,
        r3.atlas_blake3
    );
    println!(
        "Gate R3-E | MacroKeyframeCell={} B | 250x10k raw={:.2} MiB",
        r3.keyframe_bytes, r3.raw_250x10k_mb
    );

    println!();
    println!("--- Track R7: Material-, Climate- & Capability-Driven Grammars (C3) ---");
    println!(
        "Gate R7-A | sys: boreal={} brick={} arid={} pozz={} modern={} (floors={} wwr={}%) | g floors={:?}",
        r7.boreal_ir.system, r7.brick_flood_ir.system, r7.arid_ir.system,
        r7.pozzolana_ir.system, r7.modern_ir.system, r7.modern_ir.floors,
        r7.modern_ir.wwr_pct, r7.gravity_floors_04_10_20
    );
    println!(
        "Gate R7-B | pitch: boreal={}° arid={}° | brick foundation={}",
        r7.boreal_ir.roof_pitch_deg, r7.arid_ir.roof_pitch_deg, r7.brick_flood_ir.foundation
    );
    println!("Gate R7-C | bridge ladder={:?}", r7.bridge_kinds);
    println!(
        "Gate R7-D | eff ruin @ 0.65: concrete={:.3} vs earth={:.3}",
        r7.ruin_concrete_vs_earth.0, r7.ruin_concrete_vs_earth.1
    );
    println!(
        "Gate R7-E | IR={} B | 50k city={:.3} MiB | live pitch atlas={}° vs 75° tilted={}° | BLAKE3={}",
        r7.ir_bytes, r7.megacity_50k_mib, r7.atlas_live_pitch_deg, r7.tilted_live_pitch_deg, r7.batch_blake3
    );
    let m_chk = r7_grammars::eval_structural_mechanics(
        r7_grammars::StructuralSystem::SteelGlassFrame,
        r7.modern_ir.floors,
        r7.modern_ir.span_dm as f64 * 0.1,
        living_world_phase0::EARTH_GRAVITY,
        0.2,
    );
    println!(
        "Gate R7-F | modern SF_comp={:.2} SF_buck={:.2} defl={:.5} L_max={:.1} m passes={}",
        m_chk.sf_compression, m_chk.sf_buckling, m_chk.deflection_ratio, m_chk.l_max_phys, m_chk.passes
    );

    println!();
    println!("--- Track R6: Settlement & Rural Land-Use Morphology (C3) ---");
    println!(
        "Gate R6-A/B| verts={} edges={} blocks={} parcels={} heading_std={:.1}° overlaps={} | civic={:.1} vs suburban={:.1} floors | workshops={} sawtooth={} | hill |dir·∇z|={:.4}",
        r6.street_verts, r6.street_edges, r6.block_count, r6.parcel_count, r6.heading_std_deg, r6.overlap_count,
        r6.civic_mean_floors, r6.suburban_mean_floors, r6.workshop_count, r6.sawtooth_count, r6.hill_grad_dot
    );
    println!(
        "Gate R6-C/G| rural: water={} arable={} watermills={} submerged={} | live city: verts={} edges={} blocks={} parcels={} found={} seam={} | align org={:.2}° vs grid={:.2}°",
        r6.atlas_water, r6.atlas_arable, r6.atlas_watermills, r6.atlas_submerged_violations,
        r6.atlas_city_verts, r6.atlas_city_edges, r6.atlas_city_blocks, r6.atlas_city_parcels,
        r6.atlas_city_foundations, r6.atlas_city_seam_exact,
        r6.atlas_org_align_err_deg, r6.atlas_grid_align_err_deg
    );
    println!(
        "Gate R6-D/E| split W/E={}/{} exact={} | Parcel={} B | 50k+IR={:.3} MiB | BLAKE3={}",
        r6.split_west, r6.split_east, r6.seam_exact_match, r6.parcel_bytes,
        r6.city_50k_combined_mib, r6.city_blake3
    );

    println!();
    println!("--- Track R5a: Lightweight Navigability Earthworks (C3; R5b Dams Deferred) ---");
    println!(
        "Gate R5a-A | paved maxG={:.4} | rail maxG={:.4} | road mass err={:.2e}",
        r5a.paved_max_grade, r5a.rail_max_grade, r5a.road_mass_err
    );
    println!(
        "Gate R5a-B | bridge={:?} clearance={:.1} m wet_cells={} abut_jump={:.4} m channel_fill={:.1} m3",
        r5a.bridge_kind, r5a.bridge_clearance_m, r5a.bridge_wet_cells, r5a.bridge_abutment_jump_m, r5a.bridge_channel_fill
    );
    println!(
        "Gate R5a-C | quarry export={:.0} m3 mass err={:.2e}",
        r5a.quarry_export_m3, r5a.quarry_mass_err
    );
    println!(
        "Gate R5a-D/E| live atlas cartG={:.4} railG={:.4} | forced direct: {:.4}->{:.4} (cut={:.0} m3, fill={:.0} m3, err={:.2e}) | BLAKE3={}",
        r5a.atlas_cart_max_g_after, r5a.atlas_rail_max_g_after,
        r5a.atlas_direct_max_g_before, r5a.atlas_direct_max_g_after,
        r5a.atlas_direct_cut_m3, r5a.atlas_direct_fill_m3, r5a.atlas_direct_mass_err, r5a.r5a_blake3
    );
    println!(
        "Gate R5a-F/G| batter shale(30°)={:.0} m3 ({} cells) vs meta(41°)={:.0} m3 ({} cells) err={:.2e} | switchback legs={} len={:.1} m maxG={:.4} minR={:.1} m",
        r5a.shale_cut_m3, r5a.shale_cut_cells, r5a.meta_cut_m3, r5a.meta_cut_cells, r5a.batter_mass_err,
        r5a.switchback_legs, r5a.switchback_len_m, r5a.switchback_max_g, r5a.switchback_min_r_m
    );
    println!(
        "Gate R5a-H  | live valley 2D stamp: {:.4}->{:.4} | cut={:.0} m3 ({} cells) fill={:.0} m3 ({} cells) wet_fill={:.1} m3 err={:.2e}",
        r5a.valley_max_g_before, r5a.valley_max_g_after, r5a.valley_cut_m3, r5a.valley_cut_cells,
        r5a.valley_fill_m3, r5a.valley_fill_cells, r5a.valley_wet_fill_m3, r5a.valley_mass_err
    );

    println!();
    println!("--- Track R8: Real 3D Meshes, MapDoc v2 & WebGL 2 Realization (C3) ---");
    println!(
        "Gate R8-A  | WBLW_V1 bundle={} B (roundtrip={}) | cutout mask={} B",
        r8.bundle_bytes, r8.bundle_roundtrip_ok, r8.cutout_mask_bytes
    );
    println!(
        "Gate R8-B  | sloped foundation_z={:.2} m | hollow ruin walls={} aperture={:.2} m | sample LOD1={} tris / LOD2={} tris",
        r8.sloped_foundation_base_z, r8.ruin_wall_count, r8.ruin_aperture_m, r8.sample_lod1_tris, r8.sample_lod2_tris
    );
    println!(
        "Gate R8-D/G| 50k est: {} draws/{:.2} MiB/{:.3} MiB/s | live {} bldg: {} draws, LOD1={} tris ({:.3} MiB), LOD2={} tris",
        r8.stream_draw_calls, r8.stream_vram_mib, r8.stream_mib_per_s,
        r8.live_city_buildings, r8.live_city_draw_calls, r8.live_city_lod1_tris, r8.live_city_vram_lod1_mib, r8.live_city_lod2_tris
    );
    println!(
        "MapDoc v2  | {}x{} cols/rows | {} objects | {} B | BLAKE3={}",
        r8.mapdoc_cols, r8.mapdoc_rows, r8.mapdoc_objects, r8.mapdoc_bytes, r8.mapdoc_blake3
    );
    println!(
        "Gate R8-E  | live V7 diff: changed={}/2007 | mean |dT_furnace|={:.1} C | BLAKE3={}",
        r8.diff_changed_nodes, r8.diff_mean_dt_c, r8.diff_blake3
    );

    println!();
    println!("--- Phase 9: Clarity Bridge, Multi-Planet, 12-Edge/8-Corner Seams & WASM Parity ---");
    let atlas_bench = r3_evolution::simulate_millennia(
        r3_evolution::load_atlas_macro_nodes().0,
        6,
        620.0,
        &r3_evolution::EvolutionConfig::default(),
    );
    let g10k = r3_evolution::run_10k_globe_benchmark();
    let sw_dem = r5a_earthworks::stamp_switchback_on_dem(64, 64, 15.625, 0, 0.08, 12.0, 9.0);
    let seams = scale_bridge::verify_cubed_sphere_seams();
    let uv = scale_bridge::run_unified_atlas_valley();
    let uex = r8_realization::export_unified_valley_mapdoc_and_colliders(&uv);
    let sweep = r8_realization::simulate_megacity_lod_sweep(50_000, 5_000.0, 150.0, 600.0);
    println!(
        "Gate R3-F  | atlas polities={} borders={} | zero-shock ruins: low_stew={} high_stew={} scarce={}",
        r3.atlas_active_polities, r3.atlas_border_edges,
        r3.atlas_zero_shock_low_stew_ruins, r3.atlas_zero_shock_high_stew_ruins, r3.atlas_zero_shock_scarce_ruins
    );
    println!(
        "NativePar. | atlas 10kyr: {:.2} ms pop={:.2} BLAKE3={} | 10k 10kyr: {:.2} ms pop={:.2} BLAKE3={}",
        atlas_bench.elapsed_ms, atlas_bench.final_global_pop, atlas_bench.blake3_hex,
        g10k.elapsed_ms, g10k.final_global_pop, g10k.blake3_hex
    );
    for row in &r3.multiplanet_rows {
        println!(
            "Gate R3-G  | {} ({:.1}g): coast={:.1}% ov={} mar={} sea_share={:.2} pop={:.0} T={:.1}C binder={:.2} pol={} ruins={} r7_max_fl={} b3={}",
            row.name, row.gravity_g, row.coastal_pct, row.overland_edges, row.maritime_edges, row.maritime_edge_share,
            row.final_pop, row.mean_t_furnace_c, row.mean_binder, row.active_polities,
            row.ruin_count, row.r7_max_floors, row.blake3_prefix
        );
    }
    println!(
        "Gate R5a-I | DEM switchback legs={} len={:.1} m maxG={:.4} cut={:.0} m3 fill={:.0} m3 err={:.2e}",
        sw_dem.switchback.legs, sw_dem.switchback.total_length_m, sw_dem.switchback.max_grade,
        sw_dem.corridor.cut_volume_m3, sw_dem.corridor.fill_volume_m3, sw_dem.mass_err
    );
    println!(
        "Gate SB-BC | edges={} corners={} disconn={} edge_err={:.4}% corner_err={:.4}% | edge_city={:?} ({}) corner_city={:?} ({})",
        seams.edges_tested, seams.corners_tested, seams.disconnected_seams, seams.max_portal_err_pct, seams.max_corner_err_pct,
        seams.edge_parcel_counts, seams.city_edge_exact, seams.corner_parcel_counts, seams.city_corner_exact
    );
    println!(
        "Gate SB-D  | unified valley: parcels={} excl_hits={} overlaps={} quarry={:.0} m3 wet_fill={:.1} err={:.2e} az={:.3} rad polity=#{} R4_P=(T={:.2},S={:.2},B={:.2},C={:.2},St={:.2}) sys_real={:?} sys_hiT={:?}",
        uv.morphology.parcels.len(), uv.excluded_parcel_hits, uv.morphology.overlap_count,
        uv.quarry_m3, uv.wet_fill_m3, uv.mass_err, uv.approach_azimuth_rad, uv.r3_polity_id,
        uv.r4_prices.timber, uv.r4_prices.stone, uv.r4_prices.lime_brick, uv.r4_prices.concrete, uv.r4_prices.steel,
        uv.system_counts_real, uv.system_counts_high_timber
    );
    println!(
        "Gate R8-H  | kits={} unique tris x {} inst | street_tris={} trees={} farms={} colliders={} (tunnel={}) | 50k sweep: draws={} vis_tris={} gpu={:.2} MiB",
        uex.kit_atlas.total_unique_tris, uex.kit_atlas.total_instances,
        uex.street_tris, uex.tree_count, uex.farm_plot_count,
        uex.colliders_count, uex.tunnel_collider_present,
        sweep.visible_draw_calls, sweep.visible_tris, sweep.gpu_buffer_mib
    );
}
