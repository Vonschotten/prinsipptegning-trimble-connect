"""Prinsippsnitt (SVG) for én stikkrenne.

Tegningen viser snittet ved minste overdekning under kjørebane/skulder, med
mål og koter beregnet fra VA- og vegmodellene, og regler fra regler.json.
Brukes av generer.py.
"""
import html
import textwrap

W, H = 1120, 800


def nb(v, d=2):
    s = f"{v:,.{d}f}"
    return s.replace(",", " ").replace(".", ",")


def esc(s):
    return html.escape(str(s), quote=True)


def profile(raw):
    try:
        p = raw.split("|")
        return p[0].strip().split(" ")[0], p[1].strip()
    except Exception:
        return None, None


def values(r, R):
    """Avledede verdier for tegning og tekst."""
    FROST = R["frostsikringsdybde_m"]
    dn = r["dn"]
    t = r["t"] / 1000
    c = r["crit"]
    top = c["top"]
    zi = c["zi"]  # bunn innvendig ved kritisk punkt
    pipe_top = zi + dn / 1000 + t
    pipe_bot = zi - t
    cover = top - pipe_top
    fm, ff = r["fund"]
    f_m = fm / 1000
    fund_bot = pipe_bot - f_m
    frost_z = top - FROST
    # Konservativt: tynneste fundament (fast grunn) avgjør om hf trengs
    hf_needed = (pipe_bot - ff / 1000) > frost_z
    hf = r["hf"] / 1000 if r["hf"] else None
    hf_bot = fund_bot - (hf or 0) if hf_needed else fund_bot
    T = r["T"]
    delta = None
    if not r["frostsikret"] and hf_needed and T is not None:
        # Tykkelse på frostsikringsmateriale under vegoverbygningen, ned til frostsikringsdybden
        delta = max(0.0, (top - T) - max(hf_bot, frost_z))
    return dict(top=top, zi=zi, pipe_top=pipe_top, pipe_bot=pipe_bot, cover=cover,
                fund_bot=fund_bot, frost_z=frost_z, hf_needed=hf_needed, hf=hf,
                hf_bot=hf_bot, T=T, delta=delta, f_m=f_m)


def svg_for(r, R, meta):
    """r: beregnet stikkrenne, R: regler, meta: {"va": modellnavn, "dato": "dd.mm.åååå"}."""
    v = values(r, R)
    FROST = R["frostsikringsdybde_m"]
    KRAV = R["overdekning_krav_m"]
    BESK = R["beskyttelseslag_mm"] / 1000
    DOC = R["kilde"].split()[0]
    dn, Do = r["dn"], r["Do"] / 1000
    ab = r["ab"] / 1000
    prof, off = profile(r["crit"]["raw"])
    o = []
    add = o.append
    add(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-label="Prinsippsnitt {esc(r["tr"])}">')
    add('<defs>'
        '<pattern id="road" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M-2 10 10-2M4 14 14 4" stroke="#000" stroke-width=".6"/></pattern>'
        '<pattern id="frost" width="14" height="12" patternUnits="userSpaceOnUse"><path d="m1 4 3-2 4 3-4 3z" stroke="#000" stroke-width=".45" fill="none"/></pattern>'
        '<pattern id="fill" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".7"/><circle cx="7" cy="7" r=".7"/></pattern>'
        '<pattern id="fund" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M0 2H7M0 5H7" stroke="#000" stroke-width=".45"/></pattern>'
        '<pattern id="hf" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 0 12 12M0 12 12 0" stroke="#000" stroke-width=".4"/></pattern>'
        '<marker id="a" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0 0 8 4 0 8z"/></marker>'
        '</defs>')
    add(f'<rect width="{W}" height="{H}" fill="#fff"/>')
    # Tittel
    part = f' · rør {r["idx"]+1} av {r["n"]}' if r["n"] > 1 else ""
    add('<g font-family="Arial,sans-serif" fill="#000">')
    add(f'<text x="36" y="44" font-size="28" font-weight="bold">Stikkrenne {esc(r["tr"])}{part} · prinsippsnitt</text>')
    add('<rect x="827" y="20" width="257" height="31" rx="3" fill="#fff" stroke="#000"/><text x="955" y="41" text-anchor="middle" font-size="13" font-weight="bold">UTKAST · IKKE ARBEIDSGRUNNLAG</text>')
    add(f'<text x="36" y="72" font-size="16">{esc(r["mat"])} DN {dn} · utvendig Ø {nb(r["Do"],0)} mm · lengde {nb(r["L3"])} m · fall {nb(r["fall"]*100)} % · veg {esc(r["road"])}</text>')
    if r["frostsikret"]:
        var = f'Frostsikret veg (overbygning {nb(v["T"])} m ≥ {nb(FROST)} m) · {DOC}: frostsikring av stikkrenner i/under frostsikringslag'
    else:
        Ttxt = nb(v["T"]) + " m" if v["T"] is not None else "ikke funnet"
        var = f'Ikke frostsikret veg (overbygning {Ttxt}) · {DOC}: utkiling ved stikkrenner under ikke frostsikret veg'
    add(f'<text x="36" y="96" font-size="15">{esc(var)}</text>')
    add('<path d="M36 110H1084" stroke="#000"/>')
    add('</g>')

    # ---------- Snitt (venstre, 36..700 x 125..640) ----------
    x0, x1, y0, y1 = 40, 690, 150, 600
    depth = (v["top"] - min(v["hf_bot"], v["frost_z"])) + 0.35
    half_w = Do / 2 + ab + ((v["hf"] or 0) if v["hf_needed"] else 0) + 0.9
    s = min((y1 - y0) / depth, (x1 - x0 - 120) / (2 * half_w))
    cx = (x0 + x1) / 2 + 55

    def Y(z):
        return y0 + (v["top"] - z) * s

    def X(dx):
        return cx + dx * s

    road_left, road_right = x0, x0 + (x1 - x0)
    T = v["T"] if v["T"] is not None else 0.4
    y_T = Y(v["top"] - min(T, depth))
    g = []
    # Vegoverbygning
    g.append(f'<rect x="{road_left}" y="{Y(v["top"])}" width="{road_right-road_left}" height="{y_T-Y(v["top"])}" fill="url(#road)" stroke="#000" stroke-width="1.4"/>')
    # Undergrunn/fylling
    g.append(f'<rect x="{road_left}" y="{y_T}" width="{road_right-road_left}" height="{max(0, Y(v["top"]-depth)-y_T):.1f}" fill="url(#frost)" opacity=".55"/>')
    g.append(f'<path d="M{road_left} {Y(v["top"]-depth):.1f}H{road_right}" stroke="#000" stroke-width=".8" stroke-dasharray="2 3"/>')
    # Grøft/sone: arbeidsbredde-bredde
    zone_w = Do / 2 + ab
    top_zone = v["pipe_top"] + BESK
    hf_w = zone_w + (v["hf"] or 0) if v["hf_needed"] else zone_w
    # sekskant (beskyttelseslag + sidefylling) etter prinsipptegningen
    mid = v["pipe_bot"] + Do / 2
    hexa = [(-zone_w, v["pipe_bot"]), (-zone_w, mid), (-(Do / 2 + BESK), top_zone), ((Do / 2 + BESK), top_zone), (zone_w, mid), (zone_w, v["pipe_bot"])]
    pts = " ".join(f"{X(a):.1f},{Y(b):.1f}" for a, b in hexa)
    g.append(f'<polygon points="{pts}" fill="#fff" stroke="#000" stroke-width="1.6" stroke-dasharray="7 4"/>')
    g.append(f'<polygon points="{pts}" fill="url(#fill)" stroke="none"/>')
    # Fundament
    g.append(f'<rect x="{X(-zone_w):.1f}" y="{Y(v["pipe_bot"]):.1f}" width="{2*zone_w*s:.1f}" height="{v["f_m"]*s:.1f}" fill="url(#fund)" stroke="#000" stroke-width="1.4"/>')
    # hf
    if v["hf_needed"] and v["hf"]:
        hp = [(-zone_w, v["fund_bot"]), (zone_w, v["fund_bot"]), (hf_w, v["fund_bot"] - v["hf"] / 2), (zone_w, v["hf_bot"]), (-zone_w, v["hf_bot"]), (-hf_w, v["fund_bot"] - v["hf"] / 2)]
        pp = " ".join(f"{X(a):.1f},{Y(b):.1f}" for a, b in hp)
        g.append(f'<polygon points="{pp}" fill="#fff" stroke="#000" stroke-width="1.4" stroke-dasharray="7 4"/><polygon points="{pp}" fill="url(#hf)"/>')
    # Rør
    Rp = Do / 2 * s
    r_in = dn / 2000 * s
    g.append(f'<circle cx="{X(0):.1f}" cy="{Y(mid):.1f}" r="{Rp:.1f}" fill="#fff" stroke="#000" stroke-width="2.3"/>')
    g.append(f'<circle cx="{X(0):.1f}" cy="{Y(mid):.1f}" r="{r_in:.1f}" fill="#fff" stroke="#000" stroke-width="1.6"/>')
    g.append(f'<text x="{X(0):.1f}" y="{Y(mid)+5:.1f}" text-anchor="middle" font-size="{max(11,min(18,r_in*0.45)):.0f}" font-weight="bold">DN {dn}</text>')
    # Frostsikringsdybde
    yf = Y(v["frost_z"])
    g.append(f'<path d="M{road_left} {yf:.1f}H{road_right}" stroke="#c00" stroke-width="1.6" stroke-dasharray="10 5"/>')
    g.append(f'<text x="{road_right-4}" y="{yf-6:.1f}" text-anchor="end" font-size="13" fill="#c00">Frostsikringsdybde {nb(FROST)} m</text>')

    # Målsetting (venstre side)
    dims = []

    def vdim(xp, za, zb, label, side="l", color="#000"):
        ya, yb = Y(za), Y(zb)
        dims.append(f'<path d="M{xp:.1f} {ya:.1f}V{yb:.1f}" stroke="{color}" stroke-width="1.2" marker-start="url(#a)" marker-end="url(#a)"/>')
        tx = xp - 6 if side == "l" else xp + 6
        anc = "end" if side == "l" else "start"
        dims.append(f'<text x="{tx:.1f}" y="{(ya+yb)/2+5:.1f}" text-anchor="{anc}" font-size="13" fill="{color}" stroke="#fff" stroke-width="3" paint-order="stroke">{esc(label)}</text>')

    vdim(X(0), v["top"], v["pipe_top"], f'Overdekning {nb(v["cover"])} m' + (f" < {nb(KRAV, 1)} m ⚠" if v["cover"] < KRAV else ""), side="r", color="#c00" if v["cover"] < KRAV else "#000")
    vdim(X(-Do/2) - 8, v["pipe_top"] + BESK, v["pipe_top"], f'≥ {R["beskyttelseslag_mm"]} mm', side="l")
    vdim(X(-zone_w) - 12, v["pipe_bot"], v["fund_bot"], f'Fundament ≥ {r["fund"][0]} / {r["fund"][1]} mm', side="l")
    if v["hf_needed"] and v["hf"]:
        lab = f'hf {nb(v["hf"]*1000,0)} mm' + (" (antatt)" if r["hf_ass"] else "")
        vdim(X(zone_w) + 14, v["fund_bot"], v["hf_bot"], lab, side="r")
    vdim(road_left + 14, v["top"], v["frost_z"], f'{nb(FROST)} m', side="r", color="#c00")
    vdim(road_left + 70, v["top"], v["top"] - min(T, depth), f'Overbygning {nb(T)} m', side="r")
    # arbeidsbredde (horisontal)
    ya = Y(v["fund_bot"]) + 26 + (v["hf"] * s if v["hf_needed"] and v["hf"] else 0)
    for sgn in (-1, 1):
        xa, xb = X(sgn * Do / 2), X(sgn * zone_w)
        dims.append(f'<path d="M{xa:.1f} {ya:.1f}H{xb:.1f}" stroke="#000" stroke-width="1.2" marker-start="url(#a)" marker-end="url(#a)"/>')
        dims.append(f'<path d="M{xa:.1f} {Y(mid):.1f}V{ya+6:.1f}M{xb:.1f} {Y(v["pipe_bot"]):.1f}V{ya+6:.1f}" stroke="#000" stroke-width=".7" stroke-dasharray="4 3"/>')
    dims.append(f'<text x="{X(0):.1f}" y="{ya+20:.1f}" text-anchor="middle" font-size="13" stroke="#fff" stroke-width="3" paint-order="stroke">Arbeidsbredde min. {r["ab"]} mm hver side</text>')
    # Lagtekster
    lab = []
    lab.append(f'<text x="{road_left+8}" y="{Y(v["top"])-6:.1f}" font-size="13" font-weight="bold">Topp veg · kote {nb(v["top"])}' + (f' · profil {esc(prof)}' if prof else "") + '</text>')
    if not r["frostsikret"] and v["hf_needed"]:
        # utkiling skjematisk
        ut_y = Y(v["top"] - T)
        g.append(f'<path d="M{X(-hf_w):.1f} {Y(v["hf_bot"]):.1f}L{road_left+30:.1f} {ut_y:.1f}M{X(hf_w):.1f} {Y(v["hf_bot"]):.1f}L{road_right-30:.1f} {ut_y:.1f}" stroke="#000" stroke-width="1.3" stroke-dasharray="7 4" fill="none"/>')
        lab.append(f'<text x="{road_left+34}" y="{ut_y+18:.1f}" font-size="12" stroke="#fff" stroke-width="3" paint-order="stroke">UTKILING (ikke i skala)</text>')
    o.append('<g font-family="Arial,sans-serif">' + "".join(g) + "".join(dims) + "".join(lab) + "</g>")

    # ---------- Datakolonne ----------
    inn, ut = r["inn"], r["ut"]
    rows = [
        ("Innløp, bunn innv.", f'kote {nb(inn[2])}'),
        ("Utløp, bunn innv.", f'kote {nb(ut[2])}'),
        ("Lengde / horisontal", f'{nb(r["L3"])} m / {nb(r["Lh"])} m'),
        ("Fall", f'{nb(r["fall"]*100)} %'),
        ("Koter i snittet", f'topp veg {nb(v["top"])} · topp rør {nb(v["pipe_top"])}'),
        ("", f'bunn innv. {nb(v["zi"])} · u.k. fund. {nb(v["fund_bot"])}' + (f' · u.k. hf {nb(v["hf_bot"])}' if v["hf_needed"] and v["hf"] else "")),
        ("Overdekning, kjørebane", f'min {nb(r["crit"]["cover"])} m · maks {nb(r["deep"]["cover"])} m' + (" ⚠" if r["crit"]["cover"] < KRAV else "")),
        ("  krav", f"min. {nb(KRAV, 1)} m topp rør utv. – topp veg"),
        ("Frostsikringsdybde", f'{nb(FROST)} m ({esc(R["prosjekt"])})'),
        ("hf (frostsikring)",
         (f'{nb(r["hf"],0)} mm' + (" (antatt, Ø&lt;600 ikke i tabell)" if r["hf_ass"] else ""))
         if v["hf_needed"] else f'Ikke påkrevd ({nb((v["frost_z"]-(v["pipe_bot"]-r["fund"][1]/1000)),2)} m under frostdybden)'),
        ("Fundament (T1)", f'{r["fundmat"]}'),
        ("  tykkelse", f'≥ {r["fund"][0]} mm meget fast / ≥ {r["fund"][1]} mm fast grunn'),
        ("Sidefylling/beskyttelse", f'{r["side"]}, min. {R["beskyttelseslag_mm"]} mm over rør'),
        ("Komprimering", f'lag maks {r["komp"]} mm'),
        ("Arbeidsbredde", f'min. {r["ab"]} mm hver side'),
        ("Over rør før trafikk", f'min. {R["over_ror_for_trafikk_mm"]} mm'),
    ]
    if v["delta"] is not None and v["delta"] > 0:
        d = v["delta"]
        hel = R["utkiling_helning"]
        rows.append(("Utkiling, Δ " + nb(d) + " m", "L = " + " / ".join(nb(d * h["helning"], 1) for h in hel) + " m"))
        rows.append(("  ved fartsgrense", " / ".join(f'{h["fartsgrense"]} (1:{h["helning"]})' for h in hel)))
    yy = 140
    side = ['<g font-family="Arial,sans-serif" font-size="13.5" fill="#000">']
    side.append(f'<text x="716" y="{yy}" font-weight="bold" font-size="15">Data for {esc(r["tr"])}{part}</text>')
    yy += 8
    for k, val in rows:
        yy += 25
        warn = "⚠" in val
        side.append(f'<text x="716" y="{yy}" fill="{"#c00" if warn else "#476074"}">{k}</text><text x="1084" y="{yy}" text-anchor="end" fill="{"#c00" if warn else "#000"}" font-weight="{"bold" if warn else "normal"}">{val}</text>')
        side.append(f'<path d="M716 {yy+7}H1084" stroke="#e1e7ec"/>')
    side.append("</g>")
    o.append("".join(side))

    # ---------- Kontroll og kilder ----------
    notes = []
    if r["crit"]["cover"] < KRAV:
        notes.insert(0, f'ADVARSEL: Minste overdekning {nb(r["crit"]["cover"])} m (topp rør utv. til topp veg) er under kravet på {nb(KRAV, 1)} m.')
    if r["mat"] != R["materiale_regel_gjelder"]:
        notes.append(f'{DOC} og tabell {R["tabell_omfylling"]} gjelder betongrør. Omfylling for {r["mat"]}-rør kontrolleres mot N200 og leverandør.')
    if r["hf_ass"] and v["hf_needed"]:
        notes.append(f'hf for Ø < 600 er ikke gitt i {DOC}. Verdien for Ø 600 ({R["hf_antatt_under_600_mm"]} mm) er brukt og må bekreftes.')
    if r["merk"]:
        notes.append("Fra modellen: " + r["merk"])
    notes.append("Grunnforhold er ikke kjent i modellen; fundamenttykkelse velges etter grunn. Fiberduk (kl. 4) ved behov.")
    yb = 672
    o.append('<path d="M36 652H1084" stroke="#000"/>')
    nt = ['<g font-family="Arial,sans-serif" font-size="13" fill="#000">']
    lines = []
    for n in notes:
        w = textwrap.wrap(n, 150)
        lines += ["• " + w[0]] + ["   " + x for x in w[1:]]
    for ln in lines[:5]:
        red = "ADVARSEL" in ln
        nt.append(f'<text x="36" y="{yb}"' + (' fill="#c00" font-weight="bold"' if red else "") + f'>{esc(ln)}</text>')
        yb += 18
    snitt = 'Snitt ved minste overdekning under kjørebane/skulder' + (f', profil {esc(prof)} / {esc(off)} m' if prof else "")
    nt.append(f'<text x="36" y="{H-34}" fill="#476074">{snitt}. Koter fra {esc(meta["va"])} og vegmodell {esc(r["road"])}. Kilde: {esc(R["kilde"])}.</text>')
    nt.append(f'<text x="36" y="{H-14}" fill="#476074">Generert {esc(meta["dato"])} fra IFC. Beregnede verdier skal kontrolleres av ansvarlig prosjekterende.</text>')
    nt.append(f'<text x="1084" y="{H-14}" text-anchor="end" fill="#476074">GlobalId {esc(r["guid"])}</text>')
    nt.append("</g>")
    o.append("".join(nt))
    o.append("</svg>")
    return "".join(o), v

