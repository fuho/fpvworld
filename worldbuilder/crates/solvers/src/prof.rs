//! Lightweight native-only wall-time profiler gated by `WB_PROFILE=1`.
//! Compiles to zero-cost no-ops on `wasm32` targets and uses a fast `OnceLock`
//! check on native builds so disabled runs incur effectively zero overhead.

#[cfg(not(target_arch = "wasm32"))]
mod inner {
    use std::collections::BTreeMap;
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;

    type Table = BTreeMap<&'static str, (u64, u128)>;

    fn enabled() -> bool {
        static ENABLED: OnceLock<bool> = OnceLock::new();
        *ENABLED.get_or_init(|| std::env::var("WB_PROFILE").as_deref() == Ok("1"))
    }

    fn table() -> &'static Mutex<Table> {
        static TABLE: OnceLock<Mutex<Table>> = OnceLock::new();
        TABLE.get_or_init(|| Mutex::new(BTreeMap::new()))
    }

    pub struct Scope {
        label: &'static str,
        start: Instant,
    }

    impl Drop for Scope {
        fn drop(&mut self) {
            let elapsed = self.start.elapsed().as_nanos();
            if let Ok(mut map) = table().lock() {
                let entry = map.entry(self.label).or_insert((0, 0));
                entry.0 += 1;
                entry.1 += elapsed;
            }
        }
    }

    #[inline]
    pub fn scope(label: &'static str) -> Option<Scope> {
        if enabled() {
            Some(Scope {
                label,
                start: Instant::now(),
            })
        } else {
            None
        }
    }

    pub fn reset() {
        if enabled() {
            if let Ok(mut map) = table().lock() {
                map.clear();
            }
        }
    }

    pub fn report(wall_ns: u128) {
        if !enabled() {
            return;
        }
        let Ok(map) = table().lock() else {
            return;
        };
        let mut rows: Vec<(&'static str, u64, u128)> =
            map.iter().map(|(&k, &(c, ns))| (k, c, ns)).collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.2));
        let wall_ms = wall_ns as f64 / 1e6;
        println!("\n=== WB_PROFILE Breakdown (wall = {:.2} ms) ===", wall_ms);
        println!(
            "{:<38} {:>7} {:>12} {:>10} {:>8}",
            "phase", "calls", "total_ms", "avg_ms", "%wall"
        );
        println!("{}", "-".repeat(79));
        for (label, calls, ns) in rows {
            let ms = ns as f64 / 1e6;
            let avg = ms / calls.max(1) as f64;
            let pct = if wall_ns > 0 {
                100.0 * ns as f64 / wall_ns as f64
            } else {
                0.0
            };
            println!(
                "{:<38} {:>7} {:>12.2} {:>10.3} {:>7.2}%",
                label, calls, ms, avg, pct
            );
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod inner {
    pub struct Scope;

    #[inline(always)]
    pub fn scope(_label: &'static str) -> Option<Scope> {
        None
    }

    #[inline(always)]
    pub fn reset() {}

    #[inline(always)]
    pub fn report(_wall_ns: u128) {}
}

pub use inner::{report, reset, scope, Scope};
