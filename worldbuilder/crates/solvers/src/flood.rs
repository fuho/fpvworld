// The pop order is a valid receiver-first order even across flats.
use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};
pub struct Flow {
    pub order: Vec<usize>,
    pub receiver: Vec<usize>,
    pub line: Vec<f32>,
    pub dinf_dir: Vec<planet_math::V>,
}
fn key(x: f32) -> u32 {
    let b = x.to_bits();
    if x < 0. {
        !b
    } else {
        b ^ 0x80000000
    }
}
pub fn priority<I: Iterator<Item = usize>>(
    z: &[f32],
    outlet: impl Fn(usize) -> bool,
    near: impl Fn(usize) -> I,
) -> Flow {
    flood(z, outlet, near, false)
}

// For lake accounting, finish a connected submerged pool before
// traversing other cells on its spill rim. Otherwise equal-height rim
// cells can give one lake several independent evaporation budgets.
pub(crate) fn priority_basins<I: Iterator<Item = usize>>(
    z: &[f32],
    outlet: impl Fn(usize) -> bool,
    near: impl Fn(usize) -> I,
) -> Flow {
    flood(z, outlet, near, true)
}

fn flood<I: Iterator<Item = usize>>(
    z: &[f32],
    outlet: impl Fn(usize) -> bool,
    near: impl Fn(usize) -> I,
    defer_rim: bool,
) -> Flow {
    let mut heap = BinaryHeap::new();
    let mut flats = VecDeque::new();
    let mut receiver = vec![usize::MAX; z.len()];
    let mut order = Vec::with_capacity(z.len());
    let mut line = z.to_vec();
    for (i, &h) in z.iter().enumerate() {
        if outlet(i) {
            receiver[i] = i;
            if near(i).any(|j| !outlet(j)) {
                heap.push(Reverse((key(h), i)))
            } else {
                order.push(i)
            }
        }
    }
    if heap.is_empty() && order.is_empty() {
        let i = (0..z.len()).min_by_key(|&i| key(z[i])).unwrap();
        receiver[i] = i;
        heap.push(Reverse((key(z[i]), i)))
    }
    while let Some(i) = flats
        .pop_front()
        .or_else(|| heap.pop().map(|Reverse((_, i))| i))
    {
        order.push(i);
        for j in near(i) {
            if receiver[j] != usize::MAX {
                continue;
            }
            receiver[j] = i;
            if z[j] < line[i] || (!defer_rim && z[j] == line[i]) {
                line[j] = line[i];
                flats.push_back(j)
            } else {
                heap.push(Reverse((key(z[j]), j)))
            }
        }
    }
    Flow {
        order,
        receiver,
        line,
        dinf_dir: Vec::new(),
    }
}
#[test]
fn spill() {
    let f = priority(
        &[0., 3., 1., 2., 4.],
        |i| i == 0,
        |i| i.saturating_sub(1)..(i + 2).min(5),
    );
    assert_eq!(f.line, [0., 3., 3., 3., 4.]);
}
