/**
 * Pure astronomical coordinate and time conversion utilities.
 * All functions are side-effect free and operate on degrees / Julian Dates (UTC).
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const J2000_JD = 2451545.0;
export const MS_PER_DAY = 86400000;

/**
 * Normalize an angle in degrees to [0, 360).
 */
export function normalizeDeg(deg) {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/**
 * Clamp a numeric value to [min, max].
 */
export function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

/**
 * Check if a proleptic Gregorian year is a leap year.
 */
export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Number of days in a given Gregorian month (1-12).
 */
export function daysInMonth(year, month) {
  const m = clamp(Math.floor(month), 1, 12);
  if (m === 2) return isLeapYear(year) ? 29 : 28;
  if (m === 4 || m === 6 || m === 9 || m === 11) return 30;
  return 31;
}

/**
 * Convert (year, month, day) to 1-based day of year (1..366).
 */
export function monthDayToDayOfYear(year, month, day) {
  let doy = 0;
  for (let m = 1; m < month; m++) {
    doy += daysInMonth(year, m);
  }
  return doy + day;
}

/**
 * Convert (year, dayOfYear 1..366) to { month, day }.
 */
export function dayOfYearToMonthDay(year, dayOfYear) {
  const maxDoy = isLeapYear(year) ? 366 : 365;
  let remaining = clamp(Math.floor(dayOfYear), 1, maxDoy);
  for (let m = 1; m <= 12; m++) {
    const dim = daysInMonth(year, m);
    if (remaining <= dim) {
      return { month: m, day: remaining };
    }
    remaining -= dim;
  }
  return { month: 12, day: 31 };
}

/**
 * Convert a proleptic Gregorian calendar date (UTC) to Julian Date.
 * Verified: ymdToJD(2000, 1, 1, 12) === 2451545.0
 */
export function ymdToJD(year, month, day, hourUtc = 0) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  const dayFrac = day + hourUtc / 24;
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    dayFrac +
    B -
    1524.5
  );
}

/**
 * Convert Julian Date (UTC) to proleptic Gregorian calendar date/time.
 */
export function jdToYmd(jd) {
  const jdPlus = jd + 0.5;
  const Z = Math.floor(jdPlus);
  const F = jdPlus - Z;

  const alpha = Math.floor((Z - 1867216.25) / 36524.25);
  const A = Z + 1 + alpha - Math.floor(alpha / 4);

  const B = A + 1524;
  const C = Math.floor((B - 122.1) / 365.25);
  const D = Math.floor(365.25 * C);
  const E = Math.floor((B - D) / 30.6001);

  const dayFloat = B - D - Math.floor(30.6001 * E) + F;
  const day = Math.floor(dayFloat);
  const month = E < 14 ? E - 1 : E - 13;
  const year = month > 2 ? C - 4716 : C - 4715;

  const totalSec = Math.round((dayFloat - day) * 86400);
  const safeSec = clamp(totalSec, 0, 86399);
  const hour = Math.floor(safeSec / 3600);
  const minute = Math.floor((safeSec % 3600) / 60);
  const second = safeSec % 60;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dayOfYear: monthDayToDayOfYear(year, month, day),
    isLeapYear: isLeapYear(year)
  };
}

/**
 * Convert a JavaScript Date instance to Julian Date (UTC).
 */
export function dateToJD(date) {
  return date.getTime() / MS_PER_DAY + 2440587.5;
}

/**
 * Convert local civil wall-clock time to Julian Date (UTC).
 * tzOffsetMinutes: minutes east of UTC (e.g. JST = +540).
 */
export function localCivilToJD({ year, month, day, hour = 0, minute = 0, second = 0 }, tzOffsetMinutes = 0) {
  const hourUtc = hour + minute / 60 + second / 3600 - tzOffsetMinutes / 60;
  return ymdToJD(year, month, day, hourUtc);
}

/**
 * Convert Julian Date (UTC) to local civil wall-clock time.
 * tzOffsetMinutes: minutes east of UTC (e.g. JST = +540).
 */
export function jdToLocalCivil(jd, tzOffsetMinutes = 0) {
  return jdToYmd(jd + tzOffsetMinutes / 1440);
}

/**
 * Greenwich Mean Sidereal Time (IAU 1982) in degrees [0, 360).
 */
export function jdToGMST(jd) {
  const D = jd - J2000_JD;
  const T = D / 36525.0;
  const gmst =
    280.46061837 +
    360.98564736629 * D +
    0.000387933 * T * T -
    (T * T * T) / 38710000.0;
  return normalizeDeg(gmst);
}

/**
 * Local Mean Sidereal Time in degrees [0, 360).
 * lonDeg: East positive, West negative.
 */
export function jdToLST(jd, lonDeg) {
  return normalizeDeg(jdToGMST(jd) + lonDeg);
}

/**
 * Mean obliquity of the ecliptic in degrees (Laskar/Meeus approximation).
 */
export function getMeanObliquity(jd) {
  const T = (jd - J2000_JD) / 36525.0;
  return 23.4392911 - 0.013004167 * T - 0.0000001639 * T * T + 0.0000005036 * T * T * T;
}

/**
 * Convert J2000 equatorial (raDeg, decDeg) to ecliptic (lonDeg, latDeg).
 */
export function equatorialToEcliptic(raDeg, decDeg, epsDeg = 23.4392911) {
  const ra = raDeg * DEG2RAD;
  const dec = decDeg * DEG2RAD;
  const eps = epsDeg * DEG2RAD;

  const sinLat = Math.sin(dec) * Math.cos(eps) - Math.cos(dec) * Math.sin(eps) * Math.sin(ra);
  const lat = Math.asin(clamp(sinLat, -1, 1));
  const y = Math.sin(ra) * Math.cos(eps) + Math.tan(dec) * Math.sin(eps);
  const x = Math.cos(ra);
  const lon = Math.atan2(y, x);

  return {
    lon: normalizeDeg(lon * RAD2DEG),
    lat: lat * RAD2DEG
  };
}

/**
 * Convert ecliptic (lonDeg, latDeg) to equatorial (raDeg, decDeg).
 */
export function eclipticToEquatorial(lonDeg, latDeg, epsDeg = 23.4392911) {
  const lon = lonDeg * DEG2RAD;
  const lat = latDeg * DEG2RAD;
  const eps = epsDeg * DEG2RAD;

  const sinDec = Math.sin(lat) * Math.cos(eps) + Math.cos(lat) * Math.sin(eps) * Math.sin(lon);
  const dec = Math.asin(clamp(sinDec, -1, 1));
  const y = Math.sin(lon) * Math.cos(eps) - Math.tan(lat) * Math.sin(eps);
  const x = Math.cos(lon);
  const ra = Math.atan2(y, x);

  return {
    ra: normalizeDeg(ra * RAD2DEG),
    dec: dec * RAD2DEG
  };
}

/**
 * Compute 3x3 precession rotation matrix transforming J2000 unit equatorial vectors
 * to the mean equator and equinox of epoch `jd`.
 * Uses Lieske (1979) for |T| <= 12 centuries, exact ecliptic-pole rotation for |T| >= 18 centuries,
 * and smoothstep-blended Gram-Schmidt orthonormalized transition in between.
 */
export function getPrecessionMatrix(jd) {
  const T = (jd - J2000_JD) / 36525.0;
  const absT = Math.abs(T);

  if (absT < 1e-7) {
    return [
      1, 0, 0,
      0, 1, 0,
      0, 0, 1
    ];
  }

  function lieskeMatrix(tVal) {
    const t2 = tVal * tVal;
    const t3 = t2 * tVal;
    const zeta = (2306.2181 * tVal + 0.30188 * t2 + 0.017998 * t3) / 3600 * DEG2RAD;
    const z = (2306.2181 * tVal + 1.09468 * t2 + 0.018203 * t3) / 3600 * DEG2RAD;
    const theta = (2004.3109 * tVal - 0.42665 * t2 - 0.041833 * t3) / 3600 * DEG2RAD;

    const cz = Math.cos(z);
    const sz = Math.sin(z);
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    const cze = Math.cos(zeta);
    const sze = Math.sin(zeta);

    return [
      cz * ct * cze - sz * sze, -cz * ct * sze - sz * cze, -cz * st,
      sz * ct * cze + cz * sze, -sz * ct * sze + cz * cze, -sz * st,
      st * cze,                 -st * sze,                  ct
    ];
  }

  function eclipticPoleMatrix(tVal) {
    const eps0 = 23.4392911 * DEG2RAD;
    const ce = Math.cos(eps0);
    const se = Math.sin(eps0);
    const psi = (5029.0966 * tVal / 3600) * DEG2RAD;
    const cp = Math.cos(psi);
    const sp = Math.sin(psi);

    return [
      cp,      -sp * ce,               -sp * se,
      ce * sp, ce * cp * ce + se * se, ce * cp * se - se * ce,
      se * sp, se * cp * ce - ce * se, se * cp * se + ce * ce
    ];
  }

  if (absT <= 12) {
    return lieskeMatrix(T);
  }
  if (absT >= 18) {
    return eclipticPoleMatrix(T);
  }

  // Smooth cubic transition between Lieske and long-epoch ecliptic rotation
  const mA = lieskeMatrix(T);
  const mB = eclipticPoleMatrix(T);
  const u = (absT - 12) / 6;
  const w = u * u * (3 - 2 * u);

  let r00 = mA[0] + (mB[0] - mA[0]) * w;
  let r01 = mA[1] + (mB[1] - mA[1]) * w;
  let r02 = mA[2] + (mB[2] - mA[2]) * w;
  let r10 = mA[3] + (mB[3] - mA[3]) * w;
  let r11 = mA[4] + (mB[4] - mA[4]) * w;
  let r12 = mA[5] + (mB[5] - mA[5]) * w;

  // Gram-Schmidt row orthonormalization so matrix remains a pure rotation
  const n0 = Math.hypot(r00, r01, r02) || 1;
  r00 /= n0; r01 /= n0; r02 /= n0;
  const dot01 = r00 * r10 + r01 * r11 + r02 * r12;
  r10 -= dot01 * r00; r11 -= dot01 * r01; r12 -= dot01 * r02;
  const n1 = Math.hypot(r10, r11, r12) || 1;
  r10 /= n1; r11 /= n1; r12 /= n1;
  const r20 = r01 * r12 - r02 * r11;
  const r21 = r02 * r10 - r00 * r12;
  const r22 = r00 * r11 - r01 * r10;

  return [r00, r01, r02, r10, r11, r12, r20, r21, r22];
}

/**
 * Convert J2000 Galactic coordinates (lDeg, bDeg) to J2000 equatorial (ra, dec) in degrees.
 */
export function galacticToEquatorial(lDeg, bDeg) {
  const raNGP = 192.85948 * DEG2RAD;
  const decNGP = 27.12825 * DEG2RAD;
  const lNCP = 122.93192 * DEG2RAD;

  const l = lDeg * DEG2RAD;
  const b = bDeg * DEG2RAD;
  const dL = lNCP - l;

  const sinDec = clamp(
    Math.sin(decNGP) * Math.sin(b) + Math.cos(decNGP) * Math.cos(b) * Math.cos(dL),
    -1,
    1
  );
  const dec = Math.asin(sinDec) * RAD2DEG;
  const y = Math.cos(b) * Math.sin(dL);
  const x = Math.cos(decNGP) * Math.sin(b) - Math.sin(decNGP) * Math.cos(b) * Math.cos(dL);
  const ra = normalizeDeg((raNGP + Math.atan2(y, x)) * RAD2DEG);

  return { ra, dec };
}

/**
 * Apply a 3x3 row-major matrix to a unit vector (x, y, z).
 */
export function applyMat3(m, x, y, z) {
  return {
    x: m[0] * x + m[1] * y + m[2] * z,
    y: m[3] * x + m[4] * y + m[5] * z,
    z: m[6] * x + m[7] * y + m[8] * z
  };
}

/**
 * Convert equatorial spherical coordinates (deg) to unit Cartesian vector.
 */
export function eqToVec(raDeg, decDeg) {
  const ra = raDeg * DEG2RAD;
  const dec = decDeg * DEG2RAD;
  const cosDec = Math.cos(dec);
  return {
    x: cosDec * Math.cos(ra),
    y: cosDec * Math.sin(ra),
    z: Math.sin(dec)
  };
}

/**
 * Convert unit equatorial Cartesian vector to spherical (raDeg, decDeg).
 */
export function vecToEq(x, y, z) {
  const ra = normalizeDeg(Math.atan2(y, x) * RAD2DEG);
  const dec = Math.asin(clamp(z, -1, 1)) * RAD2DEG;
  return { ra, dec };
}

/**
 * Precess J2000 equatorial coordinates (raDeg, decDeg) to the mean equator/equinox of `jd`.
 */
export function precessEquatorial(raDeg, decDeg, jd) {
  const mat = getPrecessionMatrix(jd);
  const v = eqToVec(raDeg, decDeg);
  const p = applyMat3(mat, v.x, v.y, v.z);
  return vecToEq(p.x, p.y, p.z);
}

/**
 * Convert equatorial coordinates (raDeg, decDeg) to local horizontal coordinates (alt, az in deg).
 * Azimuth convention: 0° = North, 90° = East, 180° = South, 270° = West.
 */
export function equatorialToHorizontal(raDeg, decDeg, lstDeg, latDeg) {
  const H = (lstDeg - raDeg) * DEG2RAD;
  const dec = decDeg * DEG2RAD;
  const phi = latDeg * DEG2RAD;

  const sinDec = Math.sin(dec);
  const cosDec = Math.cos(dec);
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const cosH = Math.cos(H);
  const sinH = Math.sin(H);

  const sinAlt = clamp(sinDec * sinPhi + cosDec * cosPhi * cosH, -1, 1);
  const alt = Math.asin(sinAlt) * RAD2DEG;

  const y = -sinH * cosDec;
  const x = sinDec * cosPhi - cosDec * sinPhi * cosH;
  const az = normalizeDeg(Math.atan2(y, x) * RAD2DEG);

  return { alt, az };
}

/**
 * Exact inverse of equatorialToHorizontal: convert local (altDeg, azDeg) to (ra, dec) in deg.
 */
export function horizontalToEquatorial(altDeg, azDeg, lstDeg, latDeg) {
  const alt = altDeg * DEG2RAD;
  const az = azDeg * DEG2RAD;
  const phi = latDeg * DEG2RAD;

  const sinAlt = Math.sin(alt);
  const cosAlt = Math.cos(alt);
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);

  const sinDec = clamp(sinAlt * sinPhi + cosAlt * cosPhi * Math.cos(az), -1, 1);
  const dec = Math.asin(sinDec) * RAD2DEG;

  const y = -Math.sin(az) * cosAlt;
  const x = sinAlt * cosPhi - cosAlt * sinPhi * Math.cos(az);
  const H = Math.atan2(y, x) * RAD2DEG;
  const ra = normalizeDeg(lstDeg - H);

  return { ra, dec };
}

/**
 * Great-circle angular separation between two equatorial points in degrees.
 */
export function angularSeparationDeg(ra1Deg, dec1Deg, ra2Deg, dec2Deg) {
  const v1 = eqToVec(ra1Deg, dec1Deg);
  const v2 = eqToVec(ra2Deg, dec2Deg);
  const dot = clamp(v1.x * v2.x + v1.y * v2.y + v1.z * v2.z, -1, 1);
  return Math.acos(dot) * RAD2DEG;
}

/**
 * Format Right Ascension in degrees as "06h 45m 09s".
 */
export function formatRA(raDeg) {
  const totalSec = Math.round((normalizeDeg(raDeg) / 15) * 3600) % 86400;
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

/**
 * Format Declination in degrees as "-16° 42' 58\"".
 */
export function formatDec(decDeg) {
  const sign = decDeg < 0 ? '-' : '+';
  const totalSec = Math.round(Math.abs(decDeg) * 3600);
  const d = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${sign}${String(d).padStart(2, '0')}° ${String(m).padStart(2, '0')}' ${String(s).padStart(2, '0')}"`;
}

const COMPASS_16_JA = [
  '北', '北北東', '北東', '東北東',
  '東', '東南東', '南東', '南南東',
  '南', '南南西', '南西', '西南西',
  '西', '西北西', '北西', '北北西'
];

/**
 * Convert azimuth (0=N, 90=E, 180=S, 270=W) to 16-point Japanese compass label.
 */
export function azimuthToCompassJa(azDeg) {
  const idx = Math.round(normalizeDeg(azDeg) / 22.5) % 16;
  return COMPASS_16_JA[idx];
}

/**
 * Format timezone offset in minutes (e.g. 540 -> "UTC+09:00").
 */
export function formatTzOffset(tzOffsetMinutes) {
  const sign = tzOffsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(Math.round(tzOffsetMinutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
