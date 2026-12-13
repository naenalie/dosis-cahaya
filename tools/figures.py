"""Make the README figures from docs/case_study.json.  python3 tools/figures.py"""
import json, math, pathlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = pathlib.Path(__file__).resolve().parent.parent
D = json.loads((ROOT / "docs/case_study.json").read_text())
OUT = ROOT / "docs"
INK, ACC, BLUE, GREY = "#1c1b19", "#c2410c", "#1f5f8b", "#8a8478"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "axes.edgecolor": INK,
                     "axes.labelcolor": INK, "xtick.color": INK, "ytick.color": INK,
                     "axes.spines.top": False, "axes.spines.right": False, "figure.dpi": 150})
ICH_LUX, ICH_UV = 1.2e6, 200.0

def save(fig, name):
    fig.tight_layout(); fig.savefig(OUT / name, facecolor="white"); plt.close(fig)

# 1. 24 h illuminance at the bag and the syringe
b, s = D["baseline"]["kantong"], D["baseline"]["spuit"]
fig, ax = plt.subplots(figsize=(7, 3))
h = [p["h"] + 8 for p in b["series"]]
ax.plot(h, [p["lux"] for p in b["series"]], color=ACC, lw=1.6, label="IV bag (1.72 m)")
ax.plot(h, [p["lux"] for p in s["series"]], color=BLUE, lw=1.6, label="Syringe on pump (0.93 m)")
ax.set_xticks(range(8, 33, 4)); ax.set_xticklabels([f"{t % 24:02d}:00" for t in range(8, 33, 4)])
ax.set_ylabel("Illuminance at drug (lux)"); ax.set_xlabel("Local time (WIB), 15-16 Dec 2026")
ax.legend(frameon=False); ax.set_title("Jakarta ward, west window, clear sky, 24 h infusion", loc="left", fontsize=10)
save(fig, "fig_24h.png")

# 2. distance from window
dist = D["distance"]
fig, ax = plt.subplots(1, 2, figsize=(7.5, 3))
z = [d["z"] for d in dist]
ax[0].plot(z, [d["bag"] / 1e3 for d in dist], "o-", color=ACC, label="IV bag")
ax[0].plot(z, [d["syr"] / 1e3 for d in dist], "s-", color=BLUE, label="Syringe")
ax[0].set_ylabel("Visible dose (klux·h)"); ax[0].set_xlabel("IV pole distance from window (m)"); ax[0].legend(frameon=False)
ax[1].plot(z, [d["bagUv"] for d in dist], "o-", color=ACC)
ax[1].plot(z, [d["syrUv"] for d in dist], "s-", color=BLUE)
ax[1].set_ylabel("Near-UV dose (W·h/m²)"); ax[1].set_xlabel("IV pole distance from window (m)")
save(fig, "fig_distance.png")

# 3. window orientation
o = D["orientation"]
fig, ax = plt.subplots(figsize=(7, 2.8))
x = range(len(o)); w = 0.38
ax.bar([i - w / 2 for i in x], [d["luxh"] / ICH_LUX * 100 for d in o], w, color=ACC, label="% of ICH visible (1.2 Mlux·h)")
ax.bar([i + w / 2 for i in x], [d["uvWh"] / ICH_UV * 100 for d in o], w, color=BLUE, label="% of ICH near-UV (200 W·h/m²)")
ax.set_xticks(list(x)); ax.set_xticklabels([d["name"] for d in o]); ax.set_xlabel("Window faces")
ax.set_ylabel("% of ICH Q1B dose"); ax.legend(frameon=False, fontsize=8)
save(fig, "fig_orientation.png")

# 4. mitigation
m = D["mitigation"]
fig, ax = plt.subplots(figsize=(7, 3))
y = list(range(len(m)))[::-1]
ax.barh([v + 0.2 for v in y], [d["luxh"] / ICH_LUX * 100 for d in m], 0.38, color=ACC, label="visible")
ax.barh([v - 0.2 for v in y], [d["uvWh"] / ICH_UV * 100 for d in m], 0.38, color=BLUE, label="near-UV")
ax.set_yticks(y); ax.set_yticklabels([d["name"] for d in m]); ax.set_xlabel("% of ICH Q1B dose at the IV bag, 24 h")
ax.legend(frameon=False)
save(fig, "fig_mitigation.png")

# 5. convergence
c = D["convergence"]
fig, ax = plt.subplots(figsize=(4.6, 3.2))
N = [d["N"] for d in c]
ax.loglog(N, [d["panel"] * 100 for d in c], "o-", color=ACC, label="Lit panel (analytic)")
ax.loglog(N, [d["furnace"] * 100 for d in c], "s-", color=BLUE, label="Furnace (analytic)")
ref = c[0]["furnace"] * 100
ax.loglog(N, [ref * math.sqrt(N[0] / n) for n in N], "--", color=GREY, label="1/√N")
from matplotlib.ticker import FixedLocator, NullLocator, FuncFormatter
ax.yaxis.set_major_locator(FixedLocator([0.1, 0.2, 0.5, 1, 2, 4])); ax.yaxis.set_minor_locator(NullLocator())
ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:g}"))
ax.set_xlabel("Paths per estimate"); ax.set_ylabel("RMS relative error (%)"); ax.legend(frameon=False, fontsize=8)
save(fig, "fig_convergence.png")

# 6. spectrum at the bag
sp = D["spectrum"]
edges = [300, 320, 340, 360, 380, 400, 430, 460, 490, 520, 560, 620, 700]
fig, ax = plt.subplots(figsize=(6.5, 3))
for key, col, lab in (("day", ACC, f"Daylight via window ({sp['luxDay']:,.0f} lux)"),
                      ("lamps", BLUE, f"Ceiling LEDs ({sp['luxLamps']:,.0f} lux)")):
    vals = [v / (edges[i + 1] - edges[i]) for i, v in enumerate(sp[key])]
    xs, ys = [], []
    for i, v in enumerate(vals):
        xs += [edges[i], edges[i + 1]]; ys += [v, v]
    ax.plot(xs, ys, color=col, lw=1.6, label=lab)
ax.axvspan(320, 400, color=GREY, alpha=0.15, lw=0); ax.text(322, ax.get_ylim()[1] * 0.9, "ICH near-UV 320-400 nm", fontsize=8, color=INK)
ax.set_xlabel("Wavelength (nm)"); ax.set_ylabel("Scalar irradiance (W/m²/nm)"); ax.legend(frameon=False, fontsize=8)
ax.set_title("Light reaching the IV bag at 15:30", loc="left", fontsize=10)
save(fig, "fig_spectrum.png")
print("ok")
