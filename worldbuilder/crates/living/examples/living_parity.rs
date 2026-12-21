//! Native parity helper outputting JSON digest for 3-way BLAKE3 verification (`native` vs `single` vs `threaded`).

use planet_core::World;
use planet_living::{LivingWorldConfig, LivingWorldEngine, V7MacroView};
use planet_solvers::Planet;
use serde_json::json;
use std::fs;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let preview = args.iter().any(|a| a == "--preview");
    let pos: Vec<&String> = args.iter().filter(|a| *a != "--preview").collect();
    let world_json = if let Some(p) = pos.first() {
        fs::read_to_string(p)?
    } else {
        r#"{"schema_version":3,"master_seed":"atlas"}"#.into()
    };
    let cfg_json = if let Some(p) = pos.get(1) {
        fs::read_to_string(p)?
    } else {
        "{}".into()
    };
    let world = World::parse(&world_json)?;
    let planet = Planet::build(&world, preview);
    let cfg = LivingWorldConfig::parse_or_default(&cfg_json)?;
    let view = V7MacroView::new(&world, &planet, cfg.evolution.macro_k);

    let mut engine = LivingWorldEngine::new();
    let summary = engine.run_macro(&view, cfg.clone())?.clone();
    engine.pin_baseline()?;
    let mut alt = cfg.clone();
    alt.evolution.trade_openness = 0.88;
    alt.evolution.stewardship = 0.22;
    let (_, diff) = engine.compute_diff(&view, alt)?;

    println!(
        "{}",
        json!({
            "world_key": summary.world_key,
            "config_blake3": summary.config_blake3,
            "state_blake3": summary.state_blake3,
            "diff_blake3": diff.diff_blake3,
            "macro_k": summary.macro_k,
            "n_active": summary.n_active,
            "frame_count": summary.frame_count,
            "final_pop_density_sum": summary.totals.final_pop_density_sum,
            "polity_count": summary.totals.polity_count,
            "active_hubs": summary.totals.active_hubs,
            "ruin_sites": summary.totals.ruin_sites,
            "changed_nodes": diff.changed_nodes,
        })
    );
    Ok(())
}
