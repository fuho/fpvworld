// Solar position (NOAA solar-calculator algorithm, good to ~0.1 deg for
// centuries around now) for a fixed home location.
//
// The island lives on São Miguel, Azores: mid-Atlantic (an island world
// needs an island sun), and mid-latitude so the date control really moves
// the light — noon sun ranges from ~29 deg in December to ~76 deg in June.
// Site elevation (~30 m) shifts sunrise by arc-minutes; ignored.

export const HOME = {
  name: 'São Miguel, Azores',
  latDeg: 37.74,
  lonDeg: -25.67, // east-positive
};

const RAD = Math.PI / 180;

// Sun azimuth (deg from north, clockwise) and elevation (deg above the
// horizon) at the given Date for lat/lon. The Date's absolute UTC instant
// is what matters; the caller's timezone is irrelevant.
export function sunPosition(date, latDeg = HOME.latDeg, lonDeg = HOME.lonDeg) {
  const ms = date.getTime();
  const jd = ms / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525.0;

  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T))
    + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T)
    + Math.sin(3 * M * RAD) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);

  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));

  // Equation of time, minutes.
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eot = (4 / RAD) * (
    y * Math.sin(2 * L0 * RAD)
    - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD)
    - 1.25 * e * e * Math.sin(2 * M * RAD)
  );

  const utcMin = ((ms % 86400000) + 86400000) % 86400000 / 60000;
  const trueSolarMin = (utcMin + eot + 4 * lonDeg + 1440) % 1440;
  const haDeg = trueSolarMin / 4 - 180;

  const lat = latDeg * RAD;
  const cosZen = Math.sin(lat) * Math.sin(decl)
    + Math.cos(lat) * Math.cos(decl) * Math.cos(haDeg * RAD);
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZen)));
  const elevationDeg = 90 - zen / RAD;

  let azimuthDeg;
  const sinZen = Math.sin(zen);
  if (sinZen < 1e-6) {
    azimuthDeg = 180; // straight overhead/underfoot: any azimuth works
  } else {
    const cosAz = (Math.sin(lat) * cosZen - Math.sin(decl)) / (Math.cos(lat) * sinZen);
    const az = Math.acos(Math.min(1, Math.max(-1, cosAz))) / RAD;
    azimuthDeg = haDeg > 0 ? (az + 180) % 360 : (540 - az) % 360;
  }
  return { azimuthDeg, elevationDeg };
}
