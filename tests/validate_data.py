#!/usr/bin/env python3
"""
Validates JSON schemas, all 88 IAU constellations, spherical angular lengths of constellation lines,
landmark star J2000 coordinates, ES module import/export integrity, and reference astronomical math.
"""
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "src" / "data"
SRC_DIR = ROOT / "src"

EXPECTED_88 = {
    "And", "Ant", "Aps", "Aqr", "Aql", "Ara", "Ari", "Aur", "Boo", "Cae",
    "Cam", "Cnc", "CVn", "CMa", "CMi", "Cap", "Car", "Cas", "Cen", "Cep",
    "Cet", "Cha", "Cir", "Col", "Com", "CrA", "CrB", "Crv", "Crt", "Cru",
    "Cyg", "Del", "Dor", "Dra", "Equ", "Eri", "For", "Gem", "Gru", "Her",
    "Hor", "Hya", "Hyi", "Ind", "Lac", "Leo", "LMi", "Lep", "Lib", "Lup",
    "Lyn", "Lyr", "Men", "Mic", "Mon", "Mus", "Nor", "Oct", "Oph", "Ori",
    "Pav", "Peg", "Per", "Phe", "Pic", "Psc", "PsA", "Pup", "Pyx", "Ret",
    "Sge", "Sgr", "Sco", "Scl", "Sct", "Ser", "Sex", "Tau", "Tel", "Tri",
    "TrA", "Tuc", "UMa", "UMi", "Vel", "Vir", "Vol", "Vul"
}

LANDMARK_STARS = {
    "CMa_alp": (101.287, -16.716, "Sirius"),
    "Car_alp": (95.988, -52.696, "Canopus"),
    "Boo_alp": (213.915, 19.182, "Arcturus"),
    "Lyr_alp": (279.235, 38.784, "Vega"),
    "Aur_alp": (79.172, 45.998, "Capella"),
    "Ori_bet": (78.634, -8.202, "Rigel"),
    "CMi_alp": (114.825, 5.225, "Procyon"),
    "Ori_alp": (88.793, 7.407, "Betelgeuse"),
    "Aql_alp": (297.696, 8.868, "Altair"),
    "Tau_alp": (68.980, 16.509, "Aldebaran"),
    "Sco_alp": (247.352, -26.432, "Antares"),
    "Vir_alp": (201.298, -11.161, "Spica"),
    "Gem_bet": (116.329, 28.026, "Pollux"),
    "Cyg_alp": (310.358, 45.280, "Deneb"),
    "UMi_alp": (37.955, 89.264, "Polaris"),
    "PsA_alp": (344.413, -29.622, "Fomalhaut"),
    "Leo_alp": (152.093, 11.967, "Regulus"),
}


def ang_sep_deg(ra1, dec1, ra2, dec2):
    r1, d1 = math.radians(ra1), math.radians(dec1)
    r2, d2 = math.radians(ra2), math.radians(dec2)
    dot = math.sin(d1) * math.sin(d2) + math.cos(d1) * math.cos(d2) * math.cos(r1 - r2)
    dot = max(-1.0, min(1.0, dot))
    return math.degrees(math.acos(dot))


def fail(msg):
    print(f"[FAIL] {msg}")
    sys.exit(1)


def main():
    errors = []

    # 1. Parse JSON files
    stars = json.loads((DATA_DIR / "stars.json").read_text(encoding="utf-8"))
    constellations = json.loads((DATA_DIR / "constellations.json").read_text(encoding="utf-8"))
    cities = json.loads((DATA_DIR / "cities.json").read_text(encoding="utf-8"))
    print(f"Loaded: {len(stars)} stars, {len(constellations)} constellations, {len(cities)} cities")

    # 2. Validate stars schema & uniqueness
    star_map = {}
    for s in stars:
        sid = s.get("id")
        if not sid or sid in star_map:
            errors.append(f"Invalid or duplicate star id: {sid}")
            continue
        star_map[sid] = s
        if not (0.0 <= s["ra"] < 360.0):
            errors.append(f"Star {sid} RA out of range: {s['ra']}")
        if not (-90.0 <= s["dec"] <= 90.0):
            errors.append(f"Star {sid} Dec out of range: {s['dec']}")
        if not isinstance(s["mag"], (int, float)):
            errors.append(f"Star {sid} invalid mag: {s['mag']}")
        if not s.get("spec"):
            errors.append(f"Star {sid} missing spec")
        if (s.get("nameJa") or s.get("nameEn")) and not s.get("nameOrigin"):
            errors.append(f"Named star {sid} missing nameOrigin")

    # 3. Validate exact 88 IAU constellations
    got_ids = {c["id"] for c in constellations}
    if len(constellations) != 88 or got_ids != EXPECTED_88:
        missing = sorted(EXPECTED_88 - got_ids)
        extra = sorted(got_ids - EXPECTED_88)
        errors.append(f"Constellation mismatch: count={len(constellations)}, missing={missing}, extra={extra}")

    # 4. Validate referential integrity, line lengths, and centroids
    max_line_deg = 0.0
    max_line_info = ""
    for c in constellations:
        cid = c["id"]
        for field in ("nameJa", "nameEn", "season", "myth", "mythStory"):
            if not c.get(field):
                errors.append(f"Constellation {cid} missing {field}")
        if len(c.get("mythStory", "")) < 120:
            errors.append(f"Constellation {cid} mythStory too short ({len(c.get('mythStory', ''))} chars)")
        if not c.get("lines"):
            errors.append(f"Constellation {cid} has empty lines")
            continue

        used = set()
        for a, b in c["lines"]:
            if a not in star_map:
                errors.append(f"Constellation {cid} references unknown star: {a}")
                continue
            if b not in star_map:
                errors.append(f"Constellation {cid} references unknown star: {b}")
                continue
            used.add(a)
            used.add(b)
            sa, sb = star_map[a], star_map[b]
            sep = ang_sep_deg(sa["ra"], sa["dec"], sb["ra"], sb["dec"])
            if sep <= 0.05 or sep > 35.0:
                errors.append(f"Line {cid} {a}->{b} has suspect angular length: {sep:.2f} deg")
            if sep > max_line_deg:
                max_line_deg = sep
                max_line_info = f"{cid} {a}->{b}"

        # Centroid check
        sx = sy = sz = 0.0
        for sid in used:
            st = star_map[sid]
            r, d = math.radians(st["ra"]), math.radians(st["dec"])
            sx += math.cos(d) * math.cos(r)
            sy += math.cos(d) * math.sin(r)
            sz += math.sin(d)
        norm = math.sqrt(sx * sx + sy * sy + sz * sz)
        if norm > 1e-9:
            mean_ra = math.degrees(math.atan2(sy / norm, sx / norm)) % 360.0
            mean_dec = math.degrees(math.asin(max(-1.0, min(1.0, sz / norm))))
            cdist = ang_sep_deg(c["ra"], c["dec"], mean_ra, mean_dec)
            if cdist > 25.0:
                errors.append(f"Constellation {cid} centroid off by {cdist:.2f} deg")

    # 5. Landmark stars verification (< 0.5 deg)
    for sid, (ref_ra, ref_dec, label) in LANDMARK_STARS.items():
        if sid not in star_map:
            errors.append(f"Missing landmark star {sid} ({label})")
            continue
        st = star_map[sid]
        err = ang_sep_deg(st["ra"], st["dec"], ref_ra, ref_dec)
        if err > 0.5:
            errors.append(f"Landmark {label} ({sid}) off by {err:.3f} deg")

    # 6. Cities check (including Yokohama & Fujisawa)
    city_ids = {city["id"] for city in cities}
    if len(cities) < 15:
        errors.append(f"Expected >= 15 cities, got {len(cities)}")
    for req in ("tokyo", "yokohama", "fujisawa"):
        if req not in city_ids:
            errors.append(f"Missing required city: {req}")
    for city in cities:
        if not (-90 <= city["lat"] <= 90 and -180 <= city["lon"] <= 180):
            errors.append(f"City {city['id']} invalid lat/lon")

    # 7. ES Module relative import & named export verification
    import_re = re.compile(r"import\s+\{([^}]+)\}\s+from\s+['\"]([^'\"]+)['\"]", re.S)
    export_cache = {}

    def get_exports(js_path):
        if js_path in export_cache:
            return export_cache[js_path]
        text = js_path.read_text(encoding="utf-8")
        names = set(re.findall(r"export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_]+)", text))
        export_cache[js_path] = names
        return names

    for js_file in SRC_DIR.rglob("*.js"):
        text = js_file.read_text(encoding="utf-8")
        for block, target in import_re.findall(text):
            if not target.startswith("."):
                errors.append(f"Non-relative import in {js_file}: {target} (breaks zero-build browser ESM)")
                continue
            target_clean = target.split("?", 1)[0]
            target_path = (js_file.parent / target_clean).resolve()
            if not target_path.exists():
                errors.append(f"Broken import in {js_file}: {target}")
                continue
            exports = get_exports(target_path)
            for item in block.split(","):
                name = item.strip().split(" as ")[0].strip()
                if name and name not in exports:
                    errors.append(f"Missing export '{name}' in {target_path} (imported by {js_file})")

    # 8. Check zero external CDN references in index.html & CSS (allow localhost guidance text)
    html_text = (ROOT / "index.html").read_text(encoding="utf-8")
    css_text = (SRC_DIR / "styles" / "main.css").read_text(encoding="utf-8")
    if re.search(r"https?://(?!localhost\b|127\.0\.0\.1\b)", html_text):
        errors.append("External URL found in index.html")
    if re.search(r"https?://(?!localhost\b|127\.0\.0\.1\b)", css_text):
        errors.append("External URL found in main.css")

    if errors:
        print(f"VALIDATION FAILED ({len(errors)} errors):")
        for e in errors:
            print("  -", e)
        sys.exit(1)

    print(f"[PASS] Exact 88 IAU constellations verified")
    print(f"[PASS] All star references, schemas, and {len(LANDMARK_STARS)} landmark stars verified (< 0.5 deg)")
    print(f"[PASS] Max constellation line angular length: {max_line_deg:.2f} deg ({max_line_info})")
    print(f"[PASS] All ES module relative imports & named exports verified")
    print(f"[PASS] Zero external CDN URLs found")


if __name__ == "__main__":
    main()
