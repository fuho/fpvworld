mod craters;
pub mod disk;
pub mod flood;
pub mod global;
pub mod history;
pub mod mantle;
pub mod preplanet;
pub mod prof;
pub mod water;
pub use global::*;
use planet_core::*;
pub struct Pass<T> {
    pub index: usize,
    pub input: &'static [&'static str],
    pub output: &'static [&'static str],
    pub solve: fn(&World, &mut T),
}
impl<T> StageSolver<T> for Pass<T> {
    fn index(&self) -> usize {
        self.index
    }
    fn reads(&self) -> &'static [&'static str] {
        self.input
    }
    fn writes(&self) -> &'static [&'static str] {
        self.output
    }
    fn run(&self, w: &World, t: &mut T) {
        (self.solve)(w, t)
    }
}
mod lakes;
mod terrain;
pub mod tile;
pub use tile::*;

pub fn validate_registry() -> Result<(), String> {
    use std::collections::BTreeSet;
    let mut available = BTreeSet::from(["physics"]);
    let mut stages = vec![];
    for p in &GLOBAL {
        stages.push((p.index(), p.reads(), p.writes()))
    }
    for p in &terrain::LOCAL {
        stages.push((p.index(), p.reads(), p.writes()))
    }
    for (index, inputs, outputs) in stages {
        for input in inputs {
            if !available.contains(input) {
                return Err(format!("{} needs {input}", IDS[index]));
            }
        }
        for output in outputs {
            if !available.insert(*output) {
                return Err(format!("Duplicate layer {output}"));
            }
        }
    }
    Ok(())
}

#[test]
fn registry_contract() {
    validate_registry().unwrap();
    let world=World::parse(r#"{"schema_version":1,"master_seed":"atlas","solvers":{"stage2_watershed":"watershed.d8.v1"}}"#).unwrap();
    let mut default = world.clone();
    default.solvers.clear();
    assert_eq!(world.key(1, false, None), default.key(1, false, None));
    assert_ne!(world.key(2, false, None), default.key(2, false, None));
}
