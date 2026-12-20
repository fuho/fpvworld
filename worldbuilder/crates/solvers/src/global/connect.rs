//! Plate identity is a connected region on the sphere. Preserve the largest
//! core of each ID and annex satellite patches from their actual neighbours.
//! Material remains in place. Only the pole used on the next step changes.
use planet_topology::ico::Globe;

#[derive(Default)]
pub(super) struct Connectivity {
    component: Vec<u32>,
    queue: Vec<usize>,
}
impl Connectivity {
    pub fn repair(&mut self, g: &Globe, labels: &mut [u8]) {
        let n = labels.len();
        self.component.resize(n, 0);
        self.component.fill(0);
        let mut largest = [(0., 0u32); 256];
        let mut count = 0;
        let mut split = false;
        for i in 0..n {
            if self.component[i] != 0 {
                continue;
            }
            count += 1;
            let id = labels[i];
            let mut area = 0.;
            self.component[i] = count;
            self.queue.push(i);
            while let Some(k) = self.queue.pop() {
                area += g.area[k] as f64;
                for j in g.near(k) {
                    if self.component[j] == 0 && labels[j] == id {
                        self.component[j] = count;
                        self.queue.push(j);
                    }
                }
            }
            let old = &mut largest[id as usize];
            split |= old.1 != 0;
            if area > old.0 {
                *old = (area, count);
            }
        }
        if !split {
            return;
        }
        for (i, id) in labels.iter_mut().enumerate() {
            if self.component[i] != largest[*id as usize].1 {
                *id = 255;
            }
        }
        for i in 0..n {
            if labels[i] == 255 && g.near(i).any(|j| labels[j] != 255) {
                self.queue.push(i);
                self.component[i] = 0;
            }
        }
        // Every assignment connects to an already connected donor.
        let mut head = 0;
        while head < self.queue.len() {
            let i = self.queue[head];
            head += 1;
            let donor = g
                .near(i)
                .filter(|&j| labels[j] != 255)
                .max_by_key(|&j| {
                    (
                        g.near(i).filter(|&k| labels[k] == labels[j]).count(),
                        std::cmp::Reverse(labels[j]),
                    )
                })
                .unwrap();
            labels[i] = labels[donor];
            for j in g.near(i) {
                if labels[j] == 255 && self.component[j] != 0 {
                    self.component[j] = 0;
                    self.queue.push(j);
                }
            }
        }
        self.queue.clear();
    }
}

#[test]
fn disconnected_island_joins_neighbour_across_spherical_grid() {
    let g = Globe::new(4);
    let mut ids: Vec<_> =
        g.p.iter()
            .map(|p| u8::from(p.0 > 0. || p.0 < -0.95))
            .collect();
    let mut cc = Connectivity::default();
    cc.repair(&g, &mut ids);
    for (p, id) in g.p.iter().zip(&ids) {
        assert_eq!(*id, u8::from(p.0 > 0.));
    }
    let once = ids.clone();
    cc.repair(&g, &mut ids);
    assert_eq!(ids, once);
}
