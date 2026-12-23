# Prinsipptegning – utvidelse for Trimble Connect

Et panel i 3D-viseren i Trimble Connect for Browser. Når du velger ett objekt, viser panelet tegningen eller bildet som ligger i en IFC-egenskap på objektet. For stikkrenner kan panelet også lage snitt og mål i modellen og kontrollere overdekningen for alle rennene.

## Installere i et prosjekt

En prosjektadministrator legger til utvidelsen under **Settings → Apps & Capabilities → Add Custom**, med denne manifest-adressen:

```
https://vonschotten.github.io/prinsipptegning-trimble-connect/manifest.json
```

Utvidelsen vises deretter som et sidepanel i 3D-viseren for alle prosjektmedlemmer.

## Bruk

**Tegning og kumbilde.** Velg ett objekt. Panelet viser SVG-en fra egenskapen «Prinsipptegning» eller «Kumbilde». Hvilke egenskapsnavn panelet leter etter, endres under *IFC-egenskaper* (flere navn skilles med komma). Har objektet flere tegninger, vises en nedtrekksliste. Zoom med hjulet, knappene eller pluss/minus. Dra for å panorere, og dobbeltklikk for å tilpasse. Feltets høyde følger tegningens format.

**Snitt og mål** (stikkrenner):

| Knapp | Hva skjer |
|---|---|
| Lengdesnitt | Loddrett snitt gjennom rørets akse |
| Tverrsnitt | Loddrett snitt på tvers, ved minste overdekning, altså samme sted som prinsippsnittet i tegningen |
| Snittboks | Boks langs renna, fra under røret til over vegen |
| Mål | Lengde og fall langs røret, og kote for bunn innvendig ved innløp og utløp |
| Overdekning | Loddrett mål fra topp rør utvendig til topp veg i punktet med minst overdekning. Rødt med varsel under kravet |
| Se snittet | Kameraet ser rett på siste snitt. Trykk igjen for å se fra andre siden |
| Fjern snitt og mål | Fjerner snittet og pluginens egne markeringer, ikke markeringer du har laget selv |

Med innløp og utløp i IFC-en (PT01 og PT02, se under) er akse, fall og koter eksakte. Uten dem anslår panelet retningen fra objektets avgrensningsboks og klikkpunktet, og kotene merkes «antatt». Da vises også knappen *Bytt retning*. Mangler punktet for minste overdekning, ber *Overdekning* deg klikke på vegoverflaten over røret (vegmodellen må være lastet).

**Kontroll av stikkrenner.** Når seksjonen åpnes, leser panelet alle objekter med egenskapssettet `GH_Prinsipptegning` i de lastede modellene. Listen viser minste overdekning mot kravet, med avvikene øverst. Klikk på en renne for å velge og zoome til den. *Fargekart* farger rennene rødt (under kravet) eller grønt, og *Nullstill farger* tilbakestiller.

**Varsel.** Er minste overdekning for valgt objekt under kravet, vises et rødt varsel øverst i panelet.

## Egenskaper panelet leser

Tegningen kan ligge som SVG-tekst, Base64, data-URI eller HTML-kodet tekst. Lange tegninger kan deles i nummererte egenskaper (`Prinsipptegning_001`, `_002` …). Bilder i SVG-en må være innebygd som JPEG eller PNG.

For stikkrenner bruker panelet egenskapssettet `GH_Prinsipptegning`, som lages av verktøyet i [`tools/stikkrenner`](tools/stikkrenner/README.md):

| Egenskap | Innhold |
|---|---|
| `PT01_Innløp_X/Y/Z_BunnInnv`, `PT02_Utløp_X/Y/Z_BunnInnv` | Innløp og utløp, bunn innvendig |
| `PT03_Utvendig_diameter_mm` | Utvendig diameter |
| `PT04_Overdekning_min_m`, `PT05_Overdekning_maks_m` | Overdekning under kjørebane/skulder |
| `PT06_Veg`, `PT07_Frostsikret_veg` | Vegmodell og om vegen er frostsikret |
| `PT08_hf_mm`, `PT09_Fundament_mm`, `PT10_Arbeidsbredde_mm` | Verdier fra prosjektets prinsipptegning for denne renna |
| `PT11_Kilde`, `PT12_Status` | Kilde og status (utkast) |
| `PT13_Overdekning_min_X/Y`, `PT14_Topp_veg_Z`, `PT15_Topp_rør_utv_Z` | Punktet med minste overdekning |
| `PT16_Overdekning_krav_m`, `PT17_Overdekning_kontroll` | Krav (standard 1,0 m) og resultat |

Dimensjon, materiale og lengde leses fra `GH13_Dimensjon`, `GH14_Rørmateriale` og `GH17_Lengde`.

Enheter: Connect leverer egenskaper av typen lengde (`IfcLengthMeasure`) i millimeter, og andre tall slik de står i IFC-en. Panelet leser typen og regner om, så begge varianter virker.

## Sikkerhet og data

- Tegningen vises i nettleserens bildemodus. Skript, animasjon, innebygd HTML og eksterne lenker avvises før visning, og grensen er 2 millioner tegn.
- Panelet bruker bare Workspace API-et i Connect. Det henter ingenting fra andre nettsteder og sender ingen data ut.
- **Repoet og GitHub Pages er offentlige. Prosjektfiler (IFC, tegninger, PDF) skal aldri legges her.** Testene bruker oppdiktede data.

## Utvikling og test

```
npm install
npm test
```

Testene laster panelet i jsdom med en simulert Workspace API og kontrollerer kall, enheter, retninger, kumbilder og SVG-sikkerhet. Åpnes `index.html` direkte i nettleseren, går panelet i lokal testmodus med eksempeltegninger.

GitHub Pages mellomlagrer filer i opptil 10 minutter. Øk versjonsnummeret (`?v=`) på skriptene i `index.html` ved hver endring, og vent til siden er oppdatert før du tester i Connect.

## Faglig ansvar

Pluginen og verktøyet er utviklet med hjelp av AI (Claude). Beregnede verdier og tegninger er utkast. Fagpersonen som bruker dem, er ansvarlig for å kontrollere resultatet før det brukes som grunnlag.
