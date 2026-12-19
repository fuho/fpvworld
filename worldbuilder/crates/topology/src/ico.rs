use planet_math::*;
pub type Tri = [u32; 3];
pub const NONE: u32 = u32::MAX;
pub struct Globe {
    pub p: Vec<V>,
    pub levels: Vec<Vec<Tri>>,
    pub adj: Vec<[u32; 6]>,
    pub area: Vec<f32>,
    pub length: Vec<[f32; 6]>,
    pub parents: Vec<[u32; 2]>,
}
impl Globe {
    pub fn new(k: u8) -> Self {
        let t = (1. + libm::sqrt(5.)) / 2.;
        let p = vec![
            V(-1., t, 0.),
            V(1., t, 0.),
            V(-1., -t, 0.),
            V(1., -t, 0.),
            V(0., -1., t),
            V(0., 1., t),
            V(0., -1., -t),
            V(0., 1., -t),
            V(t, 0., -1.),
            V(t, 0., 1.),
            V(-t, 0., -1.),
            V(-t, 0., 1.),
        ]
        .into_iter()
        .map(V::unit)
        .collect();
        let tris = vec![
            [0, 11, 5],
            [0, 5, 1],
            [0, 1, 7],
            [0, 7, 10],
            [0, 10, 11],
            [1, 5, 9],
            [5, 11, 4],
            [11, 10, 2],
            [10, 7, 6],
            [7, 1, 8],
            [3, 9, 4],
            [3, 4, 2],
            [3, 2, 6],
            [3, 6, 8],
            [3, 8, 9],
            [4, 9, 5],
            [2, 4, 11],
            [6, 2, 10],
            [8, 6, 7],
            [9, 8, 1],
        ];
        let mut g = Self {
            p,
            levels: vec![tris],
            parents: vec![[0, 0]; 12],
            adj: vec![],
            length: vec![],
            area: vec![],
        };
        for _ in 0..k {
            g.split();
        }
        g.connect();
        g
    }
    pub fn refine(&mut self) {
        self.split();
        self.connect()
    }
    fn split(&mut self) {
        let mut edges = vec![[(NONE, 0); 6]; self.p.len()];
        let mut mid = |a: u32, b: u32| {
            let row = &mut edges[a.min(b) as usize];
            let hi = a.max(b);
            for (v, j) in row {
                if *v == hi {
                    return *j;
                }
                if *v == NONE {
                    *v = hi;
                    *j = self.p.len() as u32;
                    self.p
                        .push((self.p[a as usize] + self.p[b as usize]).unit());
                    self.parents.push([a, b]);
                    return *j;
                }
            }
            unreachable!()
        };
        let mut out = Vec::with_capacity(self.levels.last().unwrap().len() * 4);
        for &[a, b, c] in self.levels.last().unwrap() {
            let (x, y, z) = (mid(a, b), mid(b, c), mid(c, a));
            out.extend([[a, x, z], [x, b, y], [z, y, c], [x, y, z]]);
        }
        self.levels.push(out)
    }
    fn connect(&mut self) {
        self.adj = vec![[NONE; 6]; self.p.len()];
        self.length = vec![[0.; 6]; self.p.len()];
        self.area = vec![0.; self.p.len()];
        for &[a, b, c] in self.levels.last().unwrap() {
            let [u, v, w] = [a, b, c].map(|i| self.p[i as usize]);
            let area = ((v - u).cross(w - u).len() / 6.) as f32;
            for (i, j) in [(a, b), (b, c), (c, a)] {
                let l = i as usize;
                let k = self.adj[l].iter().position(|&x| x == NONE).unwrap();
                self.adj[l][k] = j;
                self.length[l][k] = (self.p[l] - self.p[j as usize]).len() as f32;
                self.area[l] += area;
            }
        }
    }
    pub fn tris(&self) -> &[Tri] {
        self.levels.last().unwrap()
    }
    pub fn near(&self, i: usize) -> impl Iterator<Item = usize> + '_ {
        self.adj[i]
            .iter()
            .take_while(|&&x| x != NONE)
            .map(|&x| x as usize)
    }
    pub fn locate(&self, p: V) -> ([usize; 3], [f64; 3]) {
        self.locate_level(p, self.levels.len() - 1)
    }
    /// Sample a retained coarse field with the same parent triangulation.
    pub fn locate_level(&self, p: V, k: usize) -> ([usize; 3], [f64; 3]) {
        let mut id = 0;
        let mut result = ([0; 3], [0.; 3]);
        for (level, tris) in self.levels.iter().take(k + 1).enumerate() {
            let start = id * 4;
            let mut best = f64::NEG_INFINITY;
            for (j, &tri) in
                tris.iter()
                    .enumerate()
                    .skip(start)
                    .take(if level == 0 { 20 } else { 4 })
            {
                let idx = tri.map(|a| a as usize);
                let [a, b, c] = idx.map(|i| self.p[i]);
                let w = [p.dot(b.cross(c)), p.dot(c.cross(a)), p.dot(a.cross(b))];
                let min = w[0].min(w[1]).min(w[2]);
                if min > best {
                    best = min;
                    id = j;
                    result = (idx, w)
                }
                if min >= 0. {
                    break;
                }
            }
        }
        let (idx, w) = result;
        let sum = w.iter().sum::<f64>();
        (idx, w.map(|v| v / sum))
    }
}
#[test]
fn mesh() {
    let g = Globe::new(5);
    assert_eq!(g.p.len(), 10242);
    assert_eq!(
        (0..g.p.len()).filter(|&i| g.near(i).count() == 5).count(),
        12
    );
    for &p in g.p.iter().step_by(7) {
        let (t, w) = g.locate(p);
        assert!((g.p[t[0]] * w[0] + g.p[t[1]] * w[1] + g.p[t[2]] * w[2] - p).len() < 1e-10);
    }
}
