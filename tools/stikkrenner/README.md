# Prinsippsnitt for stikkrenner

Lager én prinsipptegning per stikkrenne med mål og verdier for akkurat den renna, og legger den i VA-modellen som IFC-egenskap. Tegningen og verdiene vises av Prinsipptegning-panelet i Trimble Connect.

## Oppsett

```
pip install ifcopenshell
cp regler.mal.json regler.json
```

Fyll inn `regler.json` med verdiene fra prosjektets prinsipptegning for stikkrenner (se *Regler* under). Filen holdes utenfor git.

## Bruk

```
python generer.py --va VA-modell.ifc --veg Vegmodell1.ifc Vegmodell2.ifc ... \
    --ut VA-modell_Prinsipptegning.ifc --svg tegninger
```

| Valg | Betydning |
|---|---|
| `--va` | VA-modellen med stikkrenner (rør) og bunnlinjer |
| `--veg` | Alle vegmodeller med lagflater over rennene |
| `--ut` | Ny VA-IFC. Den opprinnelige filen endres aldri |
| `--svg` | Mappe for tegningene som SVG-filer (valgfritt) |
| `--regler` | Regelfil (standard `regler.json` i samme mappe) |
| `--dato` | Dato i tegningene (standard i dag) |

Kjøretiden er omtrent ett minutt med en vegmodell på 200 MB. Det meste av tiden går med til å lese vegmodellene.

## Resultat

- **Ny VA-IFC**, der hvert rør og hver bunnlinje har fått egenskapssettet `GH_Prinsipptegning` med tegningen (Base64) og verdiene PT01–PT17 (se README-en i rotmappen). Kjøres verktøyet på en fil som allerede har settet, erstattes det.
- **Oversikt som CSV** (`…_oversikt.csv`, semikolon og desimalkomma for Excel): renne, materiale, DN, lengde, fall, veg, frostsikring, overdekning og kontroll mot kravet.
- **SVG-filer** hvis `--svg` er oppgitt.

Til slutt kontrolleres den nye filen mot den opprinnelige: geometri, GUID-er og eksisterende egenskaper skal være uendret, og alle tegninger må følge panelets sikkerhetsregler. Feiler kontrollen, avsluttes verktøyet med feilkode.

## Slik beregnes verdiene

1. **Stikkrenner:** Objekter med navn som slutter på «Stikkrenne» (rør) og «Stikkrenne_BunnInnv» (bunnlinje). Rør og bunnlinje med samme navn pares etter avstand. Innløp er enden med høyest bunn. Utvendig diameter måles fra rørets geometri.
2. **Vegflater:** I 41 punkter langs hver renne skjæres en loddrett linje gjennom alle lagflater i vegmodellene. Topp veg er øverste flate som ikke er et indre lag. Kjørebane og skulder er der slitelaget er øverst.
3. **Overdekning:** Fra topp rør utvendig til topp veg, minste og største verdi under kjørebane og skulder. Snittet i tegningen ligger ved minste overdekning.
4. **Frostsikring:** Vegen regnes som frostsikret når overbygningen (fra topp veg til underside av lagene) er minst like tykk som frostsikringsdybden. Det avgjør hvilken variant av prinsipptegningen som brukes. hf kreves når underkant av fundamentet (fast grunn) ligger over frostsikringsdybden.
5. **Tabellverdier:** hf, fundament, sidefylling, arbeidsbredde, komprimering og utkiling etter `regler.json`.

## Forutsetninger og begrensninger

- **hf for Ø < 600:** Har prinsipptegningen ikke hf for så små rør, brukes `hf_antatt_under_600_mm`, og verdien merkes «antatt».
- **Fartsgrense** finnes ikke i modellene. Utkilingslengden vises derfor for alle helningene i regelfilen.
- **Grunnforhold** er ukjent. Fundamenttykkelsen vises for både meget fast og fast grunn.
- **Andre rørmaterialer:** Tegninger for andre materialer enn `materiale_regel_gjelder` får en merknad om å kontrollere omfyllingen mot N200 og leverandør.
- **Navn på lag og objekter** følger standardnavnene i modellene verktøyet er laget for. Andre modeller kan kreve endringer i `regler.json` (avsnittene `vegflater` og `objektnavn`).
- **Alle tegninger er utkast** og merket «UTKAST · IKKE ARBEIDSGRUNNLAG». Ansvarlig prosjekterende kontrollerer dem.

## Regler

`regler.mal.json` viser alle feltene. Prosjektverdiene er frostsikringsdybde, krav til overdekning, prosjektnavn og kilde, og tabellverdiene kommer fra prosjektets prinsipptegning. Verktøyet stopper og lister feltene som ikke er fylt ut.

**Repoet er offentlig. `regler.json` og prosjektfiler (IFC, PDF) skal ikke legges her.** De er utelukket i `.gitignore`.
