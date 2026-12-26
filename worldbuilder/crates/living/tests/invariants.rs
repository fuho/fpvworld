use planet_core::World;
use planet_living::{
    adapter::MacroPlanetView,
    biosphere::BiosphereTileCell,
    bridge::{all_12_cube_edges, all_8_cube_corners, spawn_macro_settlements},
    bundle::LivingBundle,
    earthworks::{
        align_perpendicular_bridge, grade_constrained_profile, stamp_corridor_earthworks,
        CutoutPortalHook, WaterOverrideHook,
    },
    grammars::{compile_building, BuildingGrammarIR, ClimateSite, MaterialPrices, ParcelInput},
    materials::ResourceTileCell,
    morphology::{clip_city_to_tile, generate_city_parcels, CityCoreSpec, ParcelRecord},
    realization::{CutoutChunkMask, KitInstance, ZONE_GRASS, ZONE_GRAVEL, ZONE_WATER},
    transport::{multi_source_price_dijkstra, quantize_cost, COST_SCALE},
    v7_adapter::ico_vertex_count,
    LivingWorldConfig, LivingWorldEngine, MacroKeyframeCell, TileView, V7MacroView, V7TileView,
};
use planet_solvers::tile::Cache;
use planet_solvers::Planet;
use std::mem::size_of;

#[test]
fn packed_binary_sizes_match_spec() {
    assert_eq!(size_of::<ResourceTileCell>(), 10);
    assert_eq!(size_of::<BiosphereTileCell>(), 8);
    assert_eq!(size_of::<MacroKeyframeCell>(), 20);
    assert_eq!(size_of::<WaterOverrideHook>(), 16);
    assert_eq!(size_of::<CutoutPortalHook>(), 16);
    assert_eq!(size_of::<ParcelRecord>(), 24);
    assert_eq!(size_of::<BuildingGrammarIR>(), 20);
    assert_eq!(size_of::<CutoutChunkMask>(), 8192);
    assert_eq!(size_of::<KitInstance>(), 32);
}

#[test]
fn bundle_roundtrip_and_tamper_rejection() {
    let bundle = LivingBundle {
        parcels: vec![ParcelRecord {
            id: 42,
            x_dm: 120,
            y_dm: -340,
            width_dm: 140,
            depth_dm: 180,
            heading_deg: 25,
            zone: 1,
            density_q: 200,
            flags: 0,
        }],
        grammars: vec![BuildingGrammarIR {
            seed: 99,
            span_dm: 140,
            width_dm: 140,
            depth_dm: 180,
            system: 3,
            floors: 3,
            roof_kind: 1,
            roof_pitch_deg: 28,
            foundation: 0,
            wall_rock_token: 3,
            wwr_pct: 24,
            ruin_stage: 0,
            bio_overgrowth: 0,
            flags: 0,
        }],
        water_hooks: vec![WaterOverrideHook::default()],
        portal_hooks: vec![CutoutPortalHook::default()],
    };
    let mut encoded = bundle.encode();
    assert_eq!(LivingBundle::decode(&encoded).unwrap(), bundle);
    encoded[40] ^= 0xFF;
    assert!(LivingBundle::decode(&encoded).is_err());
}

#[test]
fn seams_and_zipf_conservation() {
    assert_eq!(all_12_cube_edges().len(), 12);
    assert_eq!(all_8_cube_corners().len(), 8);
    let settlements = spawn_macro_settlements(777, 1000.0, 500.0, 6);
    let sum: f64 = settlements.iter().map(|s| s.population).sum();
    assert!((sum - 1000.0).abs() < 1e-6);
}

#[test]
fn r4_fixed_point_dijkstra_order_invariant() {
    let adj = vec![
        vec![
            (1, quantize_cost(1.0, COST_SCALE)),
            (2, quantize_cost(1.0, COST_SCALE)),
        ],
        vec![
            (0, quantize_cost(1.0, COST_SCALE)),
            (3, quantize_cost(1.0, COST_SCALE)),
        ],
        vec![
            (0, quantize_cost(1.0, COST_SCALE)),
            (3, quantize_cost(1.0, COST_SCALE)),
        ],
        vec![
            (1, quantize_cost(1.0, COST_SCALE)),
            (2, quantize_cost(1.0, COST_SCALE)),
        ],
    ];
    let a = multi_source_price_dijkstra(4, &adj, &[(0, 10), (3, 10)], 1.0, COST_SCALE);
    let b = multi_source_price_dijkstra(4, &adj, &[(3, 10), (0, 10)], 1.0, COST_SCALE);
    assert_eq!(a, b);
}

#[test]
fn r5a_zero_channel_fill_and_conservation() {
    let cfg = LivingWorldConfig::default();
    let w = 24usize;
    let h = 24usize;
    let mut bedrock = vec![10.0; w * h];
    let mut sediment = vec![2.0; w * h];
    let mut water_mask = vec![false; w * h];
    for y in 0..h {
        water_mask[y * w + 12] = true;
    }
    let rock_ids = vec![3u8; w * h];
    let raw_z = vec![12.0; 12];
    let target_z = grade_constrained_profile(&raw_z, 5.0, 0.08);
    let centerline: Vec<[f64; 2]> = (0..12).map(|k| [20.0 + k as f64 * 5.0, 40.0]).collect();
    let before_sum: f64 = bedrock.iter().zip(&sediment).map(|(b, s)| b + s).sum();
    let ledger = stamp_corridor_earthworks(
        &mut bedrock,
        &mut sediment,
        &water_mask,
        &rock_ids,
        w,
        h,
        4.0,
        &centerline,
        &target_z,
        &cfg.earthworks,
    );
    let after_sum: f64 = bedrock.iter().zip(&sediment).map(|(b, s)| b + s).sum();
    let delta_vol = (after_sum - before_sum) * 16.0;
    assert_eq!(ledger.channel_fill_m3, 0.0);
    assert!((delta_vol - ledger.net_anthro_flux_m3()).abs() < 1e-6);

    let br = align_perpendicular_bridge([0.0, 0.0], [0.0, 1.0], 20.0, 5.0, 7.0, &cfg.earthworks);
    assert!(br.clearance_m >= cfg.earthworks.bridge_clearance_m - 1e-6);
    assert!(libm::sin(br.yaw_rad).abs() < 1e-6);
    assert!((br.bank_b[1] - br.bank_a[1]).abs() < 1e-6);
}

#[test]
fn r6_city_clipping_and_r7_capability_unlock() {
    let cfg = LivingWorldConfig::default();
    let spec = CityCoreSpec {
        city_id: 12345,
        center_x_m: 0.0,
        center_y_m: 0.0,
        radius_m: 140.0,
        road_azimuth_rad: 0.25,
        c_org: 0.7,
        population: 800.0,
    };
    let parcels = generate_city_parcels(&spec, &cfg.morphology, |_, _| false);
    assert!(!parcels.is_empty());
    let left = clip_city_to_tile(&parcels, -500.0, 0.0, -500.0, 500.0);
    let right = clip_city_to_tile(&parcels, 0.0, 500.0, -500.0, 500.0);
    assert_eq!(left.len() + right.len(), parcels.len());

    let site = ClimateSite {
        temp_c: 15.0,
        rain_mm_yr: 900.0,
        snow_frac: 0.05,
        wind_ms: 4.5,
        slope: 0.02,
        water_table_m: 2.5,
        gravity_g: 1.0,
        rock_id: 3,
        pozzolana_01: 0.5,
    };
    let stone_cheap = MaterialPrices {
        stone: 0.4,
        timber: 2.0,
        clay: 2.0,
        ..Default::default()
    };
    let timber_cheap = MaterialPrices {
        stone: 2.0,
        timber: 0.4,
        clay: 2.0,
        ..Default::default()
    };
    let inp = ParcelInput {
        seed: 7,
        width_m: 14.0,
        depth_m: 16.0,
        density_01: 0.5,
        cap: [0.3, 0.2, 0.2, 0.2, 0.3],
        ruin_01: 0.0,
        is_workshop: false,
    };
    let g_stone = compile_building(&inp, &site, &stone_cheap, &cfg.grammars);
    let g_timber = compile_building(&inp, &site, &timber_cheap, &cfg.grammars);
    assert_ne!(g_stone.system, g_timber.system);
}

#[test]
fn live_v71_preview_50ka_schedule_adapter_and_diff() {
    let w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let planet = Planet::build(&w, true);
    let cfg = LivingWorldConfig::default();
    let view = V7MacroView::new(&w, &planet, cfg.evolution.macro_k);

    let nodes = view.aggregate_macro_nodes(5);
    assert_eq!(nodes.len(), ico_vertex_count(5));
    let tris = view.macro_triangles(5);
    assert_eq!(tris.len(), 20_480);

    let mut engine = LivingWorldEngine::new();
    let summary = engine.run_macro(&view, cfg.clone()).unwrap().clone();
    assert_eq!(summary.frame_count, 239);
    assert_eq!(summary.frame_years.first().copied(), Some(50_000.0));
    assert_eq!(summary.frame_years.last().copied(), Some(0.0));
    assert!(summary.frame_years.contains(&12_000.0));
    assert!(summary.frame_years.contains(&2_000.0));
    assert!(summary.totals.final_pop_density_sum > 0.0);
    assert!(summary.totals.polity_count > 0);

    // Determinism check: identical re-run emits identical 32-byte BLAKE3.
    let mut engine2 = LivingWorldEngine::new();
    let summary2 = engine2.run_macro(&view, cfg.clone()).unwrap().clone();
    assert_eq!(summary.state_blake3, summary2.state_blake3);

    // Counterfactual diff check.
    engine.pin_baseline().unwrap();
    let mut alt = cfg.clone();
    alt.evolution.trade_openness = 0.90;
    alt.evolution.stewardship = 0.15;
    let (diff_vec, diff_sum) = engine.compute_diff(&view, alt).unwrap();
    assert_eq!(diff_vec.len(), summary.n_active * 4);
    assert_ne!(diff_sum.baseline_blake3, diff_sum.counterfactual_blake3);
    assert!(diff_sum.changed_nodes > 0);

    // Audit A3: stage < 5 must return None for insolation_01 & biome_weights.
    let mut cache = Cache::default();
    let (tid, _, _) = planet
        .cube
        .at(planet_math::V::geo(-21.066, 127.974), planet.phys.levels[0]);
    let packed = cache.tile(&w, &planet, 2, tid);
    let tv2 = V7TileView::new(&planet, tid, 2, 128, planet.phys.spacing[0], packed.clone());
    assert!(tv2.insolation_01(0, 0).is_none());
    assert!(tv2.biome_weights(0, 0).is_none());
    let tv5 = V7TileView::new(&planet, tid, 5, 128, planet.phys.spacing[3], packed);
    assert!(tv5.insolation_01(0, 0).is_some());
    assert!(tv5.biome_weights(0, 0).is_some());

    // MapDoc v2 canonical map-doc.js schema, ZONE & North-up parity check.
    let mapdoc_json = engine
        .export_mapdoc_v2(&w, &planet, &mut cache, -21.066, 127.974, 960.0)
        .unwrap();
    let doc: serde_json::Value = serde_json::from_str(&mapdoc_json).unwrap();
    assert_eq!(doc["version"], 2);
    let cols = doc["cols"].as_u64().unwrap() as usize;
    let rows = doc["rows"].as_u64().unwrap() as usize;
    assert_eq!(cols, rows);
    let width_m = doc["width_m"].as_f64().unwrap();
    let height_m = doc["height_m"].as_f64().unwrap();
    let spacing_m = doc["spacing_m"].as_f64().unwrap();
    assert_eq!(width_m, height_m);
    assert_eq!((width_m / spacing_m).round() as usize + 1, cols);
    assert!(doc["water_level_m"].is_f64());
    assert_eq!(doc["origin"]["lat"], -21.066);
    assert_eq!(doc["origin"]["lon"], 127.974);
    assert_eq!(doc["heights"].as_array().unwrap().len(), cols * rows);
    let objects = doc["objects"].as_array().unwrap();
    assert!(!objects.is_empty());
    assert_eq!(objects[0]["generator"], "living_world_building");
    assert!(objects[0]["seed"].is_u64());
    assert!(objects[0]["params"]["rock_id"].is_u64());
    assert!(objects[0]["params"]["wwr_pct"].is_u64());
    let zones = doc["zones"].as_array().unwrap();
    assert!(zones.iter().any(|z| z.as_u64() == Some(ZONE_WATER as u64)));
    assert!(zones.iter().any(|z| z.as_u64() == Some(ZONE_GRAVEL as u64)));
    assert!(zones.iter().any(|z| z.as_u64() == Some(ZONE_GRASS as u64)));

    let coll_json = engine
        .export_colliders_v1(&w, &planet, &mut cache, -21.066, 127.974, 960.0)
        .unwrap();
    let coll: serde_json::Value = serde_json::from_str(&coll_json).unwrap();
    assert_eq!(coll["schema"], "oc_html_fpv_sim.colliders.v1");
    assert!(coll["shapes"]
        .as_array()
        .unwrap()
        .iter()
        .any(|s| s["type"] == "tunnel"));
}
