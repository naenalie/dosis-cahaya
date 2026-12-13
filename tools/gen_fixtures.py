"""Reference values for the unit tests: pvlib SPA sun positions and SPCTRL2 band irradiance."""
import json, numpy as np, pandas as pd, pvlib
rng = np.random.default_rng(7)
cases = []
for _ in range(400):
    lat = float(rng.uniform(-60, 60)); lon = float(rng.uniform(-180, 180))
    t = pd.Timestamp('2026-01-01', tz='UTC') + pd.Timedelta(minutes=int(rng.integers(0, 365 * 1440)))
    sp = pvlib.solarposition.get_solarposition(pd.DatetimeIndex([t]), lat, lon, method='nrel_numpy')
    cases.append({'ms': int(t.value // 10**6), 'lat': lat, 'lon': lon,
                  'elev': float(sp['apparent_elevation'].iloc[0]), 'elevGeo': float(sp['elevation'].iloc[0]),
                  'az': float(sp['azimuth'].iloc[0])})
json.dump(cases, open('tests/fixtures/sun_spa.json', 'w'))
print(len(cases), 'sun cases')


# --- SPCTRL2 at off-grid zenith angles (tests the 1-degree LUT + interpolation) ---
EDGES = [300, 320, 340, 360, 380, 400, 430, 460, 490, 520, 560, 620, 700]
def band_integrate(wl, val):
    out = []
    for a, b in zip(EDGES[:-1], EDGES[1:]):
        x = np.arange(a, b + 0.001, 1.0)
        out.append(float(np.trapezoid(np.interp(x, wl, val, left=0.0, right=0.0), x)))
    return out
corr = float(pvlib.irradiance.get_extra_radiation(1, method='spencer', solar_constant=1.0))
cases = []
for atm, aod in (('bersih', 0.10), ('berkabut', 0.35)):
    for z in (7.5, 37.5, 62.25, 80.5):
        am = float(pvlib.atmosphere.get_relative_airmass(z, model='kastenyoung1989'))
        r = pvlib.spectrum.spectrl2(apparent_zenith=z, aoi=z, surface_tilt=0, ground_albedo=0.2,
                                    surface_pressure=101325, relative_airmass=am, precipitable_water=4.0,
                                    ozone=0.28, aerosol_turbidity_500nm=aod, dayofyear=1)
        wl = np.asarray(r['wavelength']) * 1.0
        cases.append({'atm': atm, 'zen': z, 'dni': band_integrate(wl, np.asarray(r['dni']).ravel() / corr),
                      'dhi': band_integrate(wl, np.asarray(r['dhi']).ravel() / corr)})
json.dump(cases, open('tests/fixtures/spctrl2.json', 'w'))
print(len(cases), 'spctrl2 cases')
