"""Prinsippsnitt for stikkrenner til Prinsipptegning-panelet i Trimble Connect.

Leser VA-modellen og vegmodellene (IFC), beregner overdekning, frostsikring og
mål etter regler.json, lager én SVG per stikkrenne og skriver en ny VA-IFC der
hvert rør og hver bunnlinje får egenskapssettet GH_Prinsipptegning (PT01–PT17).
Geometri, GUID-er og eksisterende egenskaper endres ikke. Til slutt kontrolleres
den nye filen mot den opprinnelige.

Bruk:
  python generer.py --va VA.ifc --veg V31.ifc Sv40.ifc ... --ut NY.ifc
                    [--regler regler.json] [--svg mappe] [--dato dd.mm.åååå]

Krever: Python 3.10+, ifcopenshell.
"""
import argparse
import base64
import csv
import datetime
import json
import math
import os
import re
import sys
import time
from xml.dom import minidom

import ifcopenshell
import ifcopenshell.api
import ifcopenshell.guid
import ifcopenshell.util.element as ue

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tegning import svg_for  # noqa: E402

N = 41  # antall punkter langs hver renne
PSET = "GH_Prinsipptegning"


def log(*a):
    print(*a, flush=True)


def natural(s):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", s)]


# ---------- 1. Stikkrenner fra VA-modellen ----------

def points_of(f, e):
    out = []
    for rep in e.Representation.Representations:
        for it in rep.Items:
            for x in f.traverse(it):
                if x.is_a("IfcCartesianPoint"):
                    out.append(tuple(float(c) for c in x.Coordinates))
    return out


def curve_points(f, e):
    for rep in e.Representation.Representations:
        for it in rep.Items:
            for el in it.Elements if it.is_a("IfcGeometricCurveSet") else [it]:
                if el.is_a("IfcPolyline"):
                    return [tuple(map(float, p.Coordinates)) for p in el.Points]
                if el.is_a("IfcIndexedPolyCurve"):
                    return [tuple(map(float, p)) for p in el.Points.CoordList]
                return points_of(f, e)
    return []


def find_value(psets, name):
    for props in psets.values():
        if name in props:
            return props[name]
    return None


def read_culverts(f, R):
    """Rør og bunnlinjer med samme navn (f.eks. «…, Tr12, Stikkrenne») pares etter avstand."""
    rn = R["objektnavn"]
    eg = R["egenskaper"]
    pipes, inverts = {}, {}
    for e in f.by_type("IfcProduct"):
        parts = [p.strip() for p in (e.Name or "").split(",")]
        if len(parts) < 2 or not e.Representation:
            continue
        if parts[-1] == rn["ror"]:
            pipes.setdefault(parts[1], []).append(e)
        elif parts[-1] == rn["bunnlinje"]:
            inverts.setdefault(parts[1], []).append(e)
    res = []
    for tr in sorted(pipes, key=natural):
        cand = [(b, curve_points(f, b)) for b in inverts.get(tr, [])]
        cand = [(b, c) for b, c in cand if len(c) >= 2]
        for i, p in enumerate(pipes[tr]):
            v = points_of(f, p)
            if not v or not cand:
                log(f"  ! {tr}: fant ikke bunnlinje eller geometri, hoppes over")
                continue
            cx = sum(q[0] for q in v) / len(v)
            cy = sum(q[1] for q in v) / len(v)
            # Nærmeste bunnlinje (midtpunkt) til rørets tyngdepunkt i plan
            j = min(
                range(len(cand)),
                key=lambda k: math.hypot(
                    (cand[k][1][0][0] + cand[k][1][-1][0]) / 2 - cx,
                    (cand[k][1][0][1] + cand[k][1][-1][1]) / 2 - cy,
                ),
            )
            b, c = cand.pop(j)
            p1, p2 = c[0], c[-1]
            ax = [p2[k] - p1[k] for k in range(3)]
            L = math.sqrt(sum(x * x for x in ax))
            u = [x / L for x in ax]
            perp = []
            for q in v:
                d = [q[k] - p1[k] for k in range(3)]
                t = sum(d[k] * u[k] for k in range(3))
                perp.append([d[k] - t * u[k] for k in range(3)])
            hn = [-u[1], u[0], 0]
            hl = math.hypot(*hn[:2]) or 1
            hn = [hn[0] / hl, hn[1] / hl, 0]
            hs = [x[0] * hn[0] + x[1] * hn[1] for x in perp]
            ps = ue.get_psets(p)
            felles = ps.get("A_FELLES", {})
            res.append(dict(
                tr=tr, idx=i, n=len(pipes[tr]), guid=p.GlobalId, guid_inv=b.GlobalId,
                dn=find_value(ps, eg["dimensjon"]),
                mat=find_value(ps, eg["materiale"]) or felles.get("A17_Material"),
                sn=find_value(ps, eg["trykklasse"]),
                p1=p1, p2=p2, Dout_h=max(hs) - min(hs),
                merk=" | ".join(str(felles[k]) for k in felles if eg["merknad_inneholder"] in k),
                henv=felles.get("A26_Henvisning"),
            ))
    return res


# ---------- 2. Vegflater over hver renne ----------

def sample_roads(culverts, paths):
    """Loddrett linje gjennom alle vegflater i N punkter langs hver renne."""
    samples = []
    for c in culverts:
        p1, p2 = c["p1"], c["p2"]
        samples.append([(p1[0] + (p2[0] - p1[0]) * i / (N - 1), p1[1] + (p2[1] - p1[1]) * i / (N - 1)) for i in range(N)])
    cbbs = [(min(s[0][0], s[-1][0]) - 1, min(s[0][1], s[-1][1]) - 1, max(s[0][0], s[-1][0]) + 1, max(s[0][1], s[-1][1]) + 1) for s in samples]
    hits = {}
    for path in paths:
        t = time.time()
        f = ifcopenshell.open(path)
        fname = os.path.basename(path)
        near = 0
        for e in f.by_type("IfcSlab"):
            if not e.Representation:
                continue
            polys = []
            for rep in e.Representation.Representations:
                for it in rep.Items:
                    if it.is_a("IfcFaceBasedSurfaceModel"):
                        for fs in it.FbsmFaces:
                            for face in fs.CfsFaces:
                                for bnd in face.Bounds:
                                    lp = bnd.Bound
                                    if lp.is_a("IfcPolyLoop"):
                                        polys.append([p.Coordinates for p in lp.Polygon])
            if not polys:
                continue
            xs = [p[0] for pl in polys for p in pl]
            ys = [p[1] for pl in polys for p in pl]
            bb = (min(xs), min(ys), max(xs), max(ys))
            hit = [ci for ci, cb in enumerate(cbbs) if not (bb[2] < cb[0] or bb[0] > cb[2] or bb[3] < cb[1] or bb[1] > cb[3])]
            if not hit:
                continue
            near += 1
            name = e.Name or ""
            for pl in polys:
                if len(pl) < 3:
                    continue
                px = [p[0] for p in pl]
                py = [p[1] for p in pl]
                pb = (min(px), min(py), max(px), max(py))
                for ci in hit:
                    for si, (x, y) in enumerate(samples[ci]):
                        if x < pb[0] or x > pb[2] or y < pb[1] or y > pb[3]:
                            continue
                        a = pl[0]
                        for k in range(1, len(pl) - 1):  # vifte-triangulering
                            b, cc = pl[k], pl[k + 1]
                            d = (b[1] - cc[1]) * (a[0] - cc[0]) + (cc[0] - b[0]) * (a[1] - cc[1])
                            if abs(d) < 1e-12:
                                continue
                            l1 = ((b[1] - cc[1]) * (x - cc[0]) + (cc[0] - b[0]) * (y - cc[1])) / d
                            l2 = ((cc[1] - a[1]) * (x - cc[0]) + (a[0] - cc[0]) * (y - cc[1])) / d
                            l3 = 1 - l1 - l2
                            if l1 >= -1e-9 and l2 >= -1e-9 and l3 >= -1e-9:
                                z = l1 * a[2] + l2 * b[2] + l3 * cc[2]
                                hits.setdefault((ci, si), []).append((z, name, fname))
                                break
        log(f"  {fname}: {near} flater nær rennene ({time.time() - t:.0f} s)")
        del f
    return hits


# ---------- 3. Beregning etter regler.json ----------

def road_label(fname, R):
    base = "_".join(os.path.splitext(fname)[0].split("_")[:2])
    return R["veger"].get(base, base)


def rule(rows, value, key_lt, key_le):
    for r in rows:
        if key_lt in r and value < r[key_lt]:
            return r
        if key_le in r and value <= r[key_le]:
            return r
        if key_lt not in r and key_le not in r:
            return r
    return rows[-1]


def compute(culverts, hits, R):
    FROST = R["frostsikringsdybde_m"]
    vf = R["vegflater"]
    lay = lambda n: n.split("|")[-1].strip()  # noqa: E731
    hf_table = {int(k): v for k, v in R["hf_mm"].items() if not k.startswith("_")}
    out = []
    for ci, c in enumerate(culverts):
        dn = int(float(c["dn"]))
        Do = round(c["Dout_h"], 3)
        Do_mm = round(Do * 1000 / 5) * 5
        t = (Do - dn / 1000) / 2
        p1, p2 = c["p1"], c["p2"]
        inn, ut = (p1, p2) if p1[2] >= p2[2] else (p2, p1)  # innløp = høyeste bunn
        Lh = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        L3 = math.dist(p1, p2)
        pts, rock = [], False
        for si in range(N):
            s = si / (N - 1)
            zi = p1[2] + (p2[2] - p1[2]) * s
            hs = hits.get((ci, si), [])
            if any(vf["berg"] in lay(h[1]) and h[0] < zi + 0.5 for h in hs):
                rock = True
            fin = [h for h in hs if not any(k in lay(h[1]) for k in vf["indre"])]
            if not fin:
                continue
            z, n, fn = max(fin)
            traffic = any(vf["trafikk"] in lay(h[1]) and abs(h[0] - z) < 0.02 for h in hs)
            st = [h for h in hs if any(k in lay(h[1]) for k in vf["konstruksjon"])]
            bot = [h for h in hs if any(k in lay(h[1]) for k in vf["bunn"]) and h[0] < z - 0.05]
            T = None
            if st and bot:
                low = min(h[0] for h in st)
                below = [h[0] for h in bot if h[0] <= low + 0.01]
                if below:
                    T = z - max(below)
            pts.append(dict(raw=n, s=s, x=p1[0] + (p2[0] - p1[0]) * s, y=p1[1] + (p2[1] - p1[1]) * s, zi=zi, top=z,
                            name=lay(n), road=road_label(fn, R), cover=z - (zi + dn / 1000 + t), traffic=traffic, T=T))
        tr = [p for p in pts if p["traffic"]] or pts
        if not tr:
            log(f"  ! {c['tr']}: ingen vegflate over renna, hoppes over")
            continue
        crit = min(tr, key=lambda p: p["cover"])
        deep = max(tr, key=lambda p: p["cover"])
        # Vegen med flest punkter over renna. Ved likt antall: vegen ved snittet.
        roads = [p["road"] for p in tr]
        best = max(roads.count(x) for x in set(roads))
        tied = sorted({x for x in roads if roads.count(x) == best})
        road = crit["road"] if crit["road"] in tied else tied[0]
        Ts = [p["T"] for p in tr if p["T"]]
        T = max(Ts) if Ts else None
        f = rule(R["fundament_mm"], dn, "dn_under", "dn_til_og_med")
        hf = hf_table.get(dn)
        hf_ass = hf is None
        if hf is None:
            hf = R["hf_antatt_under_600_mm"] if dn < 600 else None
        mat = R["materialer"]["dn_under_400" if dn < 400 else "dn_fra_400"]
        out.append(dict(
            tr=c["tr"], idx=c["idx"], n=c["n"], guid=c["guid"], guid_inv=c["guid_inv"], dn=dn, mat=c["mat"], sn=c.get("sn"),
            Do=Do_mm, t=round(t * 1000), inn=inn, ut=ut, Lh=Lh, L3=L3, fall=(inn[2] - ut[2]) / Lh, road=road, T=T,
            frostsikret=T is not None and T >= FROST - 0.05, crit=crit, deep=deep, rock=rock, hf=hf, hf_ass=hf_ass,
            fund=(f["meget_fast"], f["fast"]), ab=rule(R["arbeidsbredde_mm"], Do_mm, "utvendig_under", "utvendig_til_og_med")["bredde"],
            side=mat["sidefylling"], fundmat=mat["fundament"], komp=mat["komprimering_mm"], merk=c["merk"], henv=c["henv"],
        ))
    return out


# ---------- 4. Ny IFC med GH_Prinsipptegning ----------

def write_ifc(src, dst, data, R, meta, svg_dir=None):
    f = ifcopenshell.open(src)
    owner = f.by_type("IfcOwnerHistory")[0] if f.by_type("IfcOwnerHistory") else None
    KRAV = R["overdekning_krav_m"]

    def P(name, val, kind):
        return f.create_entity("IfcPropertySingleValue", Name=name, NominalValue=f.create_entity(kind, val))

    rows = []
    for r in data:
        objs = [f.by_guid(r["guid"]), f.by_guid(r["guid_inv"])]
        # En ny kjøring erstatter tidligere tegninger i stedet for å legge til flere.
        for o in objs:
            for rel in list(getattr(o, "IsDefinedBy", []) or []):
                ps = rel.RelatingPropertyDefinition
                if rel.is_a("IfcRelDefinesByProperties") and ps.is_a("IfcPropertySet") and ps.Name == PSET:
                    ifcopenshell.api.run("pset.remove_pset", f, product=o, pset=ps)
        svg, v = svg_for(r, R, meta)
        if svg_dir:
            name = f'{r["tr"]}_{r["idx"] + 1}.svg'
            with open(os.path.join(svg_dir, name), "w", encoding="utf-8") as fh:
                fh.write(svg)
        inn, ut, cr = r["inn"], r["ut"], r["crit"]
        ok = cr["cover"] >= KRAV
        props = [
            P("Prinsipptegning", base64.b64encode(svg.encode("utf-8")).decode(), "IfcText"),
            P("PT01_Innløp_X", round(inn[0], 4), "IfcReal"),
            P("PT01_Innløp_Y", round(inn[1], 4), "IfcReal"),
            P("PT01_Innløp_Z_BunnInnv", round(inn[2], 4), "IfcReal"),
            P("PT02_Utløp_X", round(ut[0], 4), "IfcReal"),
            P("PT02_Utløp_Y", round(ut[1], 4), "IfcReal"),
            P("PT02_Utløp_Z_BunnInnv", round(ut[2], 4), "IfcReal"),
            P("PT03_Utvendig_diameter_mm", float(r["Do"]), "IfcReal"),
            P("PT04_Overdekning_min_m", round(cr["cover"], 3), "IfcReal"),
            P("PT05_Overdekning_maks_m", round(r["deep"]["cover"], 3), "IfcReal"),
            P("PT06_Veg", r["road"], "IfcLabel"),
            P("PT07_Frostsikret_veg", "Ja" if r["frostsikret"] else "Nei", "IfcLabel"),
            P("PT08_hf_mm", (f'{r["hf"]}' + (" (antatt)" if r["hf_ass"] else "")) if v["hf_needed"] else "Ikke påkrevd", "IfcLabel"),
            P("PT09_Fundament_mm", f'≥{r["fund"][0]} meget fast / ≥{r["fund"][1]} fast grunn', "IfcLabel"),
            P("PT10_Arbeidsbredde_mm", float(r["ab"]), "IfcReal"),
            P("PT11_Kilde", f'{R["kilde"]} · beregnet fra VA- og vegmodeller {R["parsell"]}', "IfcLabel"),
            P("PT12_Status", f'Utkast {meta["dato"]} – kontrolleres av ansvarlig prosjekterende', "IfcLabel"),
            P("PT13_Overdekning_min_X", round(cr["x"], 4), "IfcReal"),
            P("PT13_Overdekning_min_Y", round(cr["y"], 4), "IfcReal"),
            P("PT14_Topp_veg_Z", round(cr["top"], 4), "IfcReal"),
            P("PT15_Topp_rør_utv_Z", round(v["pipe_top"], 4), "IfcReal"),
            P("PT16_Overdekning_krav_m", float(KRAV), "IfcReal"),
            P("PT17_Overdekning_kontroll", "OK" if ok else f"UNDER KRAV (< {str(KRAV).replace('.', ',')} m)", "IfcLabel"),
        ]
        ps = f.create_entity("IfcPropertySet", GlobalId=ifcopenshell.guid.new(), OwnerHistory=owner, Name=PSET, HasProperties=props)
        f.create_entity("IfcRelDefinesByProperties", GlobalId=ifcopenshell.guid.new(), OwnerHistory=owner, RelatedObjects=objs, RelatingPropertyDefinition=ps)
        rows.append(dict(
            renne=r["tr"] + (f' ({r["idx"] + 1} av {r["n"]})' if r["n"] > 1 else ""), materiale=r["mat"], dn=r["dn"],
            utvendig_mm=r["Do"], lengde_m=round(r["L3"], 2), fall_prosent=round(r["fall"] * 100, 2), veg=r["road"],
            frostsikret="Ja" if r["frostsikret"] else "Nei", overdekning_min_m=round(cr["cover"], 2),
            overdekning_maks_m=round(r["deep"]["cover"], 2), kontroll="OK" if ok else "UNDER KRAV", globalid=r["guid"],
        ))
    f.write(dst)
    return rows


# ---------- 5. Kontroll av den nye filen ----------

FORBIDDEN = re.compile(r"^(script|foreignObject|iframe|object|embed|animate.*|set|discard)$", re.I)


def check_svg(svg):
    """Samme regler som panelet bruker før en tegning vises."""
    doc = minidom.parseString(svg)
    for el in doc.getElementsByTagName("*"):
        if FORBIDDEN.match(el.localName or el.tagName):
            return f"ulovlig element {el.tagName}"
        for k, val in el.attributes.items():
            if k.lower().startswith("on"):
                return f"hendelsesattributt {k}"
            if k.endswith("href") and not val.startswith("#") and not re.match(r"^data:image/(jpeg|png);base64,", val):
                return f"ekstern lenke {val[:40]}"
    return None


def verify(src, dst, expected):
    a, b = ifcopenshell.open(src), ifcopenshell.open(dst)
    problems = []
    pa = sorted(tuple(round(c, 6) for c in p.Coordinates) for p in a.by_type("IfcCartesianPoint"))
    pb = sorted(tuple(round(c, 6) for c in p.Coordinates) for p in b.by_type("IfcCartesianPoint"))
    if pa != pb:
        problems.append("geometrien er endret")
    # Tidligere GH_Prinsipptegning-sett (ved ny kjøring) skal være erstattet, ikke bevart.
    replaced = {ps.GlobalId for ps in a.by_type("IfcPropertySet") if ps.Name == PSET}
    replaced |= {r.GlobalId for r in a.by_type("IfcRelDefinesByProperties") if r.RelatingPropertyDefinition.Name == PSET}
    missing = {e.GlobalId for e in a.by_type("IfcRoot")} - {e.GlobalId for e in b.by_type("IfcRoot")} - replaced
    if missing:
        problems.append(f"{len(missing)} GUID-er mangler")
    n = 0
    for e in b.by_type("IfcProduct"):
        ps = ue.get_psets(e)
        if PSET not in ps:
            continue
        n += 1
        svg = base64.b64decode(ps[PSET]["Prinsipptegning"]).decode("utf-8")
        err = check_svg(svg)
        if err:
            problems.append(f"{e.Name}: {err}")
        old = {k: v for k, v in ue.get_psets(a.by_guid(e.GlobalId)).items() if k != PSET}
        if any(old[k] != ps.get(k) for k in old):
            problems.append(f"{e.Name}: eksisterende egenskaper er endret")
    if n != expected:
        problems.append(f"{n} objekter har tegning, forventet {expected}")
    return n, problems


def missing_rules(R, path=""):
    """Felt i regelfilen som ikke er fylt ut (null)."""
    out = []
    items = R.items() if isinstance(R, dict) else enumerate(R) if isinstance(R, list) else []
    for k, v in items:
        if isinstance(k, str) and k.startswith("_"):
            continue
        p = f"{path}.{k}" if path else str(k)
        if v is None:
            out.append(p)
        else:
            out += missing_rules(v, p)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--va", required=True, help="VA-modellen (IFC) med stikkrenner og bunnlinjer")
    ap.add_argument("--veg", required=True, nargs="+", help="Vegmodeller (IFC) med lagflater")
    ap.add_argument("--ut", required=True, help="Ny VA-IFC som skrives")
    ap.add_argument("--regler", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "regler.json"))
    ap.add_argument("--svg", help="Mappe for SVG-filene (valgfritt)")
    ap.add_argument("--dato", default=datetime.date.today().strftime("%d.%m.%Y"), help="Dato i tegningene")
    args = ap.parse_args()
    if os.path.abspath(args.va) == os.path.abspath(args.ut):
        sys.exit("--ut må være en ny fil; den opprinnelige modellen skal ikke overskrives.")
    if not os.path.exists(args.regler):
        sys.exit(f"Fant ikke {args.regler}. Kopier regler.mal.json til regler.json og fyll inn prosjektets verdier.")
    with open(args.regler, encoding="utf-8") as fh:
        R = json.load(fh)
    hull = missing_rules(R)
    if hull:
        sys.exit("Fyll inn disse feltene i regelfilen først:\n  " + "\n  ".join(hull))
    meta = {"va": os.path.splitext(os.path.basename(args.va))[0].rsplit("_", 1)[0], "dato": args.dato}
    if args.svg:
        os.makedirs(args.svg, exist_ok=True)

    log("1/5 Leser stikkrenner fra", os.path.basename(args.va))
    culverts = read_culverts(ifcopenshell.open(args.va), R)
    log(f"  {len(culverts)} rør med bunnlinje")
    log("2/5 Finner vegflater over rennene")
    hits = sample_roads(culverts, args.veg)
    log("3/5 Beregner overdekning, frostsikring og mål")
    data = compute(culverts, hits, R)
    log("4/5 Lager tegninger og skriver", os.path.basename(args.ut))
    rows = write_ifc(args.va, args.ut, data, R, meta, args.svg)
    if not rows:
        sys.exit("Fant ingen stikkrenner med vegflate over. Kontroller objektnavn i regler.json.")
    report = os.path.splitext(args.ut)[0] + "_oversikt.csv"
    with open(report, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]), delimiter=";")
        w.writeheader()
        for row in rows:
            w.writerow({k: (str(v).replace(".", ",") if isinstance(v, float) else v) for k, v in row.items()})
    log("5/5 Kontrollerer den nye filen")
    n, problems = verify(args.va, args.ut, 2 * len(data))
    bad = [r for r in rows if r["kontroll"] != "OK"]
    nb = lambda v, d=2: f"{v:.{d}f}".replace(".", ",")  # noqa: E731
    log(f"  {n} objekter har tegning ({len(data)} stikkrenner), {len(bad)} under kravet på {nb(R['overdekning_krav_m'], 1)} m")
    for r in bad:
        log(f"    {r['renne']}: {nb(r['overdekning_min_m'])} m")
    log("  Oversikt:", report)
    if problems:
        log("FEIL:\n  " + "\n  ".join(problems))
        sys.exit(1)
    log("Ferdig. Geometri, GUID-er og eksisterende egenskaper er uendret.")


if __name__ == "__main__":
    main()
