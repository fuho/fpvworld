// Knots are bookmarks on one physical time axis. Interpolate log time
// with monotone Hermite tangents shared by adjacent windows (C1 speed).
export function clock(ageGyr: number, pinnedSolidMyr?: number) {
  const age = Math.max(0, ageGyr * 1e9);
  // Imported worlds may have cooled for less than 100 Myr and also
  // specify an explicit solid interval. Match World::clock in that case.
  const solid =
    pinnedSolidMyr === undefined
      ? Math.max(0, age - 1e8)
      : Math.min(age, pinnedSolidMyr * 1e6);
  const recent = Math.min(1e6, solid / 2);
  const marks = [
    age,
    solid,
    recent,
    recent / 10,
    recent / 100,
    recent / 1000,
    recent / 10000,
    0,
  ];
  const y = marks.map(Math.log1p);
  const last = y.length - 1;
  const slope = y.map((v, i) => {
    const a = v - y[i - 1],
      b = y[i + 1] - v;
    if (i === 0) return b;
    if (i === last) return a;
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  const date = (x: number) => {
    if (Number.isInteger(x)) return marks[x];
    const i = Math.floor(x),
      f = x - i;
    return Math.max(
      0,
      Math.expm1(
        y[i] +
          (y[i + 1] - y[i]) * f * f * (3 - 2 * f) +
          f * (1 - f) * ((1 - f) * slope[i] - f * slope[i + 1]),
      ),
    );
  };
  const position = (before: number) => {
    if (before <= 0) return last;
    if (before >= age) return solid === age ? 1 : 0;
    const k = marks.indexOf(before);
    if (k >= 0) return k;
    let lo = 0,
      hi = last;
    for (let i = 0; i < 38; i++) {
      const m = (lo + hi) * 0.5;
      if (date(m) > before) lo = m;
      else hi = m;
    }
    return (lo + hi) * 0.5;
  };
  return { age, solid, date, position, marks };
}
export function stamp(yr: number) {
  const [scale, unit] =
    yr >= 1e9
      ? [1e9, "Gyr"]
      : yr >= 1e6
        ? [1e6, "Myr"]
        : yr >= 1e3
          ? [1e3, "kyr"]
          : [1, "yr"];
  return Number((yr / scale).toPrecision(4)) + " " + unit;
}
