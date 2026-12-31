import assert from 'node:assert/strict';
import {
  J2000_JD,
  ymdToJD,
  jdToYmd,
  localCivilToJD,
  jdToLocalCivil,
  jdToGMST,
  jdToLST,
  equatorialToEcliptic,
  eclipticToEquatorial,
  equatorialToHorizontal,
  horizontalToEquatorial,
  precessEquatorial,
  galacticToEquatorial,
  angularSeparationDeg,
  formatRA,
  formatDec
} from '../src/astro/coords.js';
import {
  getSunEquatorial,
  getSunHorizontal,
  getMoonEquatorial,
  getPlanetsHorizontal,
  findNextLunarPhase,
  getActiveMeteorShower
} from '../src/astro/solarSystem.js';

function approx(actual, expected, tol, label) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected}, got ${actual} (diff=${Math.abs(actual - expected)})`
  );
}

// 1. JD epoch & round-trip
approx(ymdToJD(2000, 1, 1, 12), J2000_JD, 1e-9, 'J2000 exact');
const rt = jdToYmd(ymdToJD(2026, 12, 21, 12.5));
assert.equal(rt.year, 2026);
assert.equal(rt.month, 12);
assert.equal(rt.day, 21);
assert.equal(rt.hour, 12);
assert.equal(rt.minute, 30);

// 2. Local civil <-> JD (JST +540)
const jstJD = localCivilToJD({ year: 2026, month: 1, day: 1, hour: 0, minute: 0 }, 540);
approx(jstJD, ymdToJD(2025, 12, 31, 15), 1e-9, 'JST midnight to UTC');
const backLocal = jdToLocalCivil(jstJD, 540);
assert.equal(backLocal.year, 2026);
assert.equal(backLocal.month, 1);
assert.equal(backLocal.day, 1);
assert.equal(backLocal.hour, 0);

// 3. GMST at J2000.0
approx(jdToGMST(J2000_JD), 280.46061837, 1e-4, 'GMST at J2000');
approx(jdToLST(J2000_JD, 139.6503), (280.46061837 + 139.6503) % 360, 1e-4, 'LST Tokyo at J2000');

// 4. Eq <-> Ecl round-trip
const ecl = equatorialToEcliptic(101.287, -16.716);
const eqBack = eclipticToEquatorial(ecl.lon, ecl.lat);
approx(eqBack.ra, 101.287, 1e-4, 'Eq->Ecl->Eq RA');
approx(eqBack.dec, -16.716, 1e-4, 'Eq->Ecl->Eq Dec');

// 5. Eq <-> Horiz round-trip
const h = equatorialToHorizontal(88.793, 7.407, 120.0, 35.6762);
const inv = horizontalToEquatorial(h.alt, h.az, 120.0, 35.6762);
approx(inv.ra, 88.793, 1e-4, 'Eq->Horiz->Eq RA');
approx(inv.dec, 7.407, 1e-4, 'Eq->Horiz->Eq Dec');

// 6. Sun at equinoxes & solstices
approx(getSunEquatorial(ymdToJD(2026, 3, 20, 15)).dec, 0, 0.5, 'Vernal equinox Sun dec');
approx(getSunEquatorial(ymdToJD(2026, 6, 21, 9)).dec, 23.44, 0.5, 'Summer solstice Sun dec');
approx(getSunEquatorial(ymdToJD(2026, 12, 21, 21)).dec, -23.44, 0.5, 'Winter solstice Sun dec');

// 7. Sun horizontal in Tokyo noon vs midnight
const sunNoon = getSunHorizontal(localCivilToJD({ year: 2026, month: 6, day: 21, hour: 12, minute: 0 }, 540), 35.6762, 139.6503);
const sunNight = getSunHorizontal(localCivilToJD({ year: 2026, month: 6, day: 21, hour: 0, minute: 0 }, 540), 35.6762, 139.6503);
assert.ok(sunNoon.alt > 70, `Summer noon Sun should be high, got ${sunNoon.alt}`);
assert.ok(sunNight.alt < -25, `Summer midnight Sun should be below horizon, got ${sunNight.alt}`);

// 8. Precession sanity: Thuban (α Dra) near pole around 2700 BCE, Polaris near pole in 2000 CE
const polaris2000 = precessEquatorial(37.955, 89.264, J2000_JD);
approx(polaris2000.dec, 89.264, 1e-3, 'Polaris J2000 identity');
const thuban2700bce = precessEquatorial(211.097, 64.376, ymdToJD(-2700, 1, 1, 12));
assert.ok(thuban2700bce.dec > 85, `Thuban should be near NCP at 2700 BCE, got dec=${thuban2700bce.dec}`);

// 9. Formatting helpers & angular separation
approx(angularSeparationDeg(0, 0, 90, 0), 90, 1e-6, 'Angular sep 90 deg');
assert.equal(formatRA(101.287), '06h 45m 09s');
assert.equal(formatDec(-16.716), '-16° 42\' 58"');

// 10. Phase 2: Galactic -> Equatorial (Galactic North Pole)
const gnp = galacticToEquatorial(0, 90);
approx(gnp.ra, 192.85948, 0.01, 'GNP RA');
approx(gnp.dec, 27.12825, 0.01, 'GNP Dec');

// 11. Phase 2: Moon age & next Full/New Moon convergence
const moonNow = getMoonEquatorial(ymdToJD(2026, 12, 21, 12));
assert.ok(moonNow.moonAge >= 0 && moonNow.moonAge <= 29.6, `Invalid moonAge: ${moonNow.moonAge}`);
const nextFull = findNextLunarPhase(ymdToJD(2026, 12, 21, 12), 180);
approx(getMoonEquatorial(nextFull).elongDeg, 180, 0.05, 'Next Full Moon elongation');
const nextNew = findNextLunarPhase(ymdToJD(2026, 12, 21, 12), 0);
const newElong = getMoonEquatorial(nextNew).elongDeg;
assert.ok(newElong < 0.05 || newElong > 359.95, `Next New Moon elongation=${newElong}`);

// 12. Phase 2: 5 major planets finite & valid
const planets = getPlanetsHorizontal(ymdToJD(2026, 12, 21, 12), 35.4437, 139.638);
assert.equal(planets.length, 5);
for (const p of planets) {
  assert.ok(Number.isFinite(p.alt) && Number.isFinite(p.az) && Number.isFinite(p.mag), `Planet ${p.id} invalid`);
}

// 13. Phase 2: Precession long-epoch Vega near NCP around 14000 CE
const vega14000 = precessEquatorial(279.235, 38.784, ymdToJD(14000, 1, 1, 12));
assert.ok(vega14000.dec > 80, `Vega should be near NCP around 14000 CE, got dec=${vega14000.dec}`);

// 14. Active meteor shower radiant detection (including year wrap)
const gemActive = getActiveMeteorShower(localCivilToJD({ year: 2026, month: 12, day: 14, hour: 22, minute: 0 }, 540), 540);
assert.equal(gemActive?.id, 'geminids');
const quadWrap = getActiveMeteorShower(localCivilToJD({ year: 2026, month: 1, day: 2, hour: 22, minute: 0 }, 540), 540);
assert.equal(quadWrap?.id, 'quadrantids');
const noShower = getActiveMeteorShower(localCivilToJD({ year: 2026, month: 5, day: 15, hour: 22, minute: 0 }, 540), 540);
assert.equal(noShower, null);

console.log('ALL NODE ASTRONOMY TESTS PASSED');
