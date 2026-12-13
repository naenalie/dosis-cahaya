# Dosis Cahaya

**How much light actually reaches an IV drug during an infusion on a hospital ward?**

Dosis Cahaya is a spectral path tracer that runs in the browser. You describe a ward (city, date, window direction, glass, curtain, ceiling lamps, where the IV pole stands, what covers the bag) and it traces light from the sun, the sky and the luminaires through the room to two points: the IV bag on the pole and the syringe on the pump. It integrates that light over the whole infusion and reports the dose in the same units as the ICH Q1B photostability guideline, so a pharmacist or nurse can see whether a drug is sitting in a near-zero dose or a meaningful fraction of what the stability test used.

**Live demo:** https://naenalie.github.io/dosis-cahaya/ (interface in Bahasa Indonesia)

| Visible light, 15:00 | Near-UV 320-400 nm, same view |
|---|---|
| ![Ward render, visible](docs/render_visible.png) | ![Ward render, near-UV false colour](docs/render_uv.png) |

Blue marker: IV bag. Orange marker: syringe on the pump. Rendered offline with the same CPU tracer the tests check (`node tools/render.mjs 160`).

## Why this exists

Light-sensitive drugs (for example nifedipine, furosemide, sodium nitroprusside, amphotericin B, some vitamins and many cytotoxics) are tested under ICH Q1B: at least 1.2 million lux·h of visible light and 200 W·h/m² of near-UV. That test tells you whether a drug degrades under a fixed lab exposure. It does not tell you what a bag hanging next to a west-facing window in Jakarta receives between 08:00 and 08:00 the next day.

A 2024 review in the Journal of Pharmaceutical Sciences (Cappelletto et al., doi:10.1016/j.xphs.2024.05.027) points out that the ICH guidelines do not address ambient lighting in clinical use and calls for clearer in-use guidance. What exists today are lab measurements: bags or syringes under a lamp or near a window, measured with a lux meter or chemically. Those results are true for that room and that day. This project computes the dose for any room, any date and any window direction from physics, so the question "does this bag need an amber cover here?" can be asked before anyone measures.

## Related work and how this differs

- **Photostability of infusions under room light (lab studies).** Many papers measure degradation of specific drugs near a window or under fluorescent/LED light (for example the Gifu University thesis by Yamashita, 2018, on LED storage; JSPS KAKEN project 18K14948). They measure; they do not model the room, so results do not transfer to another ward or orientation.
- **Museum light-damage simulation.** Conservators simulate daylight in galleries to estimate cumulative exposure of artworks (for example Del Hoyo-Meléndez et al. at the Smithsonian, and daylight studies at TU Delft and Lund). The modelling idea is the closest analogue; the target, the dose units and the clinical geometry are different.
- **Building daylight tools (Radiance, DIALux).** They compute illuminance on work planes and daylight metrics for architects. They do not report the dose on a drug container in ICH units over an infusion, and they are not something a ward pharmacist opens in a browser.

I searched English, Indonesian, Chinese and Japanese web sources, PubMed/PMC, Google Scholar, USPTO patents, GitHub and KAKEN before building this and did not find an open tool that computes the light dose on a drug container in a clinical room.

## How it works

```mermaid
flowchart LR
  subgraph Inputs
    A[City, date, hours] --> S
    B[Window direction, glass, curtain] --> D
    C[Ceiling lamps: count, flux, spectrum] --> T
    E[Pole distance, cover] --> T
  end
  S[Sun position<br/>NOAA / Meeus] --> D[Daylight state<br/>SPCTRL2 sky LUT + CIE clear-sky<br/>+ ground + glass Fresnel]
  D --> T[Spectral path tracer<br/>12 bands, 300-700 nm]
  T -->|WebGL2 shader, MRT| G[GPU estimate]
  T -->|JS fallback| P[CPU estimate]
  G --> I[Dose integration<br/>15 min steps]
  P --> I
  I --> R[lux·h, near-UV W·h/m²,<br/>% of ICH Q1B, chart]
  T --> V[Progressive view<br/>visible / near-UV]
```

**Sky and sun.** Sun position follows the NOAA solar equations (checked against pvlib's SPA). The clear-sky spectrum comes from the SPCTRL2 model (Bird & Riordan, 1986), precomputed per degree of zenith for two aerosol levels and interpolated in log space. Sky radiance is distributed with the CIE standard clear sky (type 12) and normalised to the diffuse horizontal irradiance. Glass transmission depends on the angle through the Fresnel equations (n = 1.52); a UV-blocking film is a separate spectral curve. A closed curtain is a diffuse transmitter.

**Transport.** Each path starts at the sensor in a uniformly random direction, because the dose on a bag is scalar irradiance (light from all directions), not irradiance on a flat plane. At every hit the tracer adds direct light from the rectangular luminaires (next-event estimation), the sun patch through the window if it is visible, and sky/ground radiance seen through the window, then bounces with cosine sampling. Russian roulette starts after 3 bounces; paths stop at 8. Twelve wavelength bands are carried together, so near-UV and visible come from the same paths.

**GPU.** The tracer is a GLSL ES 3.00 fragment shader. One draw traces 128×128 paths and writes the 12 bands to three float render targets; the page sums them. The direct sun term on the sensor is deterministic and computed on the CPU. When the page loads it runs a self-check (furnace, lit panel and the ward scene against the CPU tracer); if the GPU disagrees by more than a few percent, or WebGL2 float targets are missing, the page falls back to the CPU tracer and says so.

**Dose.** The infusion is split into 15-minute steps. Daylight is traced per step; the lamp contribution is traced once and scaled by the on/off schedule (with a night-light level). The cover multiplies each band by its transmittance. If you enter a first-order degradation from your own test (X% lost at dose D), the page also reports the expected loss under the computed dose.

## Results

Case study: Jakarta, west-facing window with clear glass and no curtain, 15 December 2026, infusion from 08:00 for 24 h, three 3000 lm ceiling LED panels on 06:00-22:00, IV pole 1.6 m from the window. Generated by `node tools/case_study.mjs` (3000 paths per estimate, 25 s on one CPU core); raw numbers in [`docs/case_study.json`](docs/case_study.json).

| Point | Visible dose | % of ICH visible | Near-UV dose | % of ICH near-UV |
|---|---|---|---|---|
| IV bag | 87,700 lux·h | 7.3% | 11.5 W·h/m² | 5.8% |
| Syringe on pump | 72,200 lux·h | 6.0% | 12.7 W·h/m² | 6.4% |

Daylight dominates: at 15:30 the bag sees about 11,500 lux from the window and about 800 lux from the ceiling lamps, and the lamps contribute almost nothing below 400 nm.

![24 h illuminance](docs/fig_24h.png)
![Spectrum at the bag](docs/fig_spectrum.png)

**Distance from the window.** Moving the pole from 1.6 m to 5.2 m cuts the bag's visible dose by about 40% and its near-UV dose by about 70%, because near-UV arrives almost only through the window.

![Distance sweep](docs/fig_distance.png)

**Window direction.** Same room and day, window turned to eight directions. In December at 6° S the sun is high and slightly south, so east and south-west windows let in direct sun for hours; the bag's dose ranges from 63,500 lux·h (north) to 176,900 lux·h (south-west).

![Orientation](docs/fig_orientation.png)

**What helps.** A UV-blocking window film or an amber overbag removes almost all near-UV (0.9 and 0.07 W·h/m²) while leaving most visible light; only an opaque cloth wrap cuts both.

![Mitigation](docs/fig_mitigation.png)

## Validation

All tests run in CI (`npm test`, Node 22, about 0.4 s).

| Check | Reference | Result |
|---|---|---|
| Sun position, 400 random times and places | pvlib SPA | < 0.05° |
| SPCTRL2 sky spectrum, off-grid zenith angles | pvlib `spectrl2` | < 2% per band |
| CIE clear sky normalisation | integral over hemisphere = 1 | passes |
| Furnace (closed box, uniform emission, albedo 0.3 and 0.7) | 4πLe/(1-ρ) | < 1% at 20k paths; -0.07% at 200k |
| Lit rectangular panel, black room | Van Oosterom-Strackee solid angle | < 1% at 20k paths; +0.04% at 200k |
| Constant light field over an infusion | exact time integral | exact |

Error falls as 1/√N, as it should for an unbiased Monte Carlo estimator:

![Convergence](docs/fig_convergence.png)

The page has a "Uji validasi di GPU Anda" button that repeats the furnace and panel checks on your GPU and reports paths per second.

## Limitations

- Clear sky only. Cloudy skies, which are common in Jakarta afternoons, would usually lower the daylight dose, so the clear sky is close to the worst case.
- Wall, floor and furniture reflectances are typical values, not measured for a real ward. Luminaire spectra start at 380 nm.
- The bag and the syringe are points. Self-shading by the drug container and the line is not modelled.
- I could not test the WebGL2 path on a real GPU while building this (no GPU available). The self-check exists for that reason: if the GPU result does not match the CPU tracer, the page uses the CPU.
- This is a planning and teaching tool, not a medical device. It does not replace the drug's labelling or a stability study.

## Run it

```bash
npm test                         # unit and validation tests
node tools/case_study.mjs        # regenerate docs/case_study.json
python3 tools/figures.py         # regenerate the figures (matplotlib)
node tools/render.mjs 160        # offline renders (PPM, convert to PNG)
```

The web page has no build step. Serve the folder with any static server (`python3 -m http.server`) and open `index.html`. The sky lookup tables in `js/spectra-data.js` are generated by `tools/gen_data.py` (needs pvlib and colour-science).

## Project layout

```
js/sun.js            sun position
js/sky.js            SPCTRL2 lookup, CIE sky, glass, window radiance
js/spectra.js        bands, CIE 1931 observer, V(λ), luminaire spectra
js/materials.js      reflectances, glass, curtains, container covers
js/scene.js          the ward geometry and sensors
js/tracer-cpu.js     reference tracer (also used by tests and renders)
js/shaders.js        GLSL path tracer, camera and display shaders
js/tracer-gl.js      WebGL2 driver
js/dose.js           schedule, integration, ICH comparison, kinetics
tests/               node:test suites and pvlib fixtures
tools/               data generation, case study, figures, renders
```

## Credits

- ICH Q1B, Photostability Testing of New Drug Substances and Products (1996).
- Cappelletto et al., Journal of Pharmaceutical Sciences, 2024 (doi:10.1016/j.xphs.2024.05.027), for the gap this tool addresses.
- Bird & Riordan (1986), SPCTRL2 clear-sky spectral model, via the pvlib-python implementation.
- CIE S 011/E:2003 standard general sky; CIE 1931 colour matching functions via colour-science.
- NOAA solar calculator equations (after Meeus); pvlib SPA for test fixtures.
- Museum daylight studies (Del Hoyo-Meléndez et al.) for the idea of cumulative-exposure simulation.

## License

MIT, © 2026 naenalie
