//! Count runs along one triangular mesh direction, without treating
//! curved multi-arm boundaries as a single great circle.
use planet_core::World;
use planet_export::Engine;
use std::collections::{BTreeMap, BTreeSet};
fn main() {
    for seed in ["atlas", "7845a46961f63d53"] {
        let mut w = World::parse(include_str!("../../../examples/check.json")).unwrap();
        w.master_seed = seed.into();
        let mut e = Engine::new(w, false);
        let start = std::time::Instant::now();
        e.advance();
        let p = &e.planet;
        let mut graph = BTreeMap::new();
        let edge = |i: u32, j: u32| (i.min(j), i.max(j));
        for &[a, b, c] in p.mesh.tris() {
            for (i, j, k) in [(a, b, c), (b, c, a), (c, a, b)] {
                if p.plate[i as usize] != p.plate[j as usize] {
                    let links = graph.entry(edge(i, j)).or_insert_with(Vec::new);
                    if p.plate[i as usize] == p.plate[k as usize] {
                        links.push((j, edge(j, k)));
                    } else if p.plate[j as usize] == p.plate[k as usize] {
                        links.push((i, edge(i, k)));
                    }
                }
            }
        }
        let stop = |v: &Vec<_>| !matches!(v.as_slice(),[(a,_),(b,_)] if a!=b);
        let mut long = BTreeSet::new();
        let mut longest = 0;
        for (&first, links) in &graph {
            if !stop(links) {
                continue;
            }
            for &(_, second) in links {
                let mut path = vec![first, second];
                let mut current = second;
                while !stop(&graph[&current]) {
                    let adjacent = &graph[&current];
                    current = if adjacent[0].1 == path[path.len() - 2] {
                        adjacent[1].1
                    } else {
                        adjacent[0].1
                    };
                    path.push(current);
                }
                longest = longest.max(path.len());
                if path.len() >= 20 {
                    long.extend(path);
                }
            }
        }
        println!(
            "{seed} {:?} edges {} longest {longest}, >=20 {:.2}%, splits {}, joins {}",
            start.elapsed(),
            graph.len(),
            100. * long.len() as f64 / graph.len() as f64,
            p.splits,
            p.sutures
        );
        assert!(!graph.is_empty() && long.len() * 4 < graph.len());
    }
}
