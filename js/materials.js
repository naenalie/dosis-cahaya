// Typical spectral reflectance / transmittance curves. These are rounded,
// representative values read from published spectra of each material class,
// NOT measurements of a particular product. Each is editable in the app.
import { curve } from './spectra.js';

export const REFLECT = {
  // TiO2-pigmented white emulsion paint: strong absorption edge below ~400 nm.
  catPutih: curve({ 310: 0.05, 350: 0.06, 380: 0.10, 400: 0.45, 420: 0.75, 450: 0.84, 700: 0.86 }),
  lantaiVinil: curve({ 310: 0.06, 380: 0.10, 420: 0.22, 700: 0.30 }),
  seprai: curve({ 310: 0.20, 380: 0.35, 420: 0.70, 700: 0.78 }),
  kayu: curve({ 310: 0.06, 400: 0.10, 500: 0.22, 700: 0.45 }),
  plastikAbu: curve({ 310: 0.06, 400: 0.15, 450: 0.40, 700: 0.42 }),
  logam: curve({ 310: 0.45, 700: 0.55 }),
  tanahLuar: curve({ 310: 0.05, 400: 0.08, 500: 0.15, 700: 0.22 }),
  lampu: curve({ 310: 0.10, 400: 0.60, 700: 0.70 }),
};

export const GLASS = {
  bening: { label: 'Kaca bening biasa', T: curve({ 300: 0.02, 310: 0.15, 330: 0.55, 350: 0.70, 370: 0.78, 390: 0.83, 430: 0.88, 700: 0.87 }) },
  uvcut: { label: 'Kaca + film penahan UV', T: curve({ 300: 0.0, 370: 0.01, 385: 0.05, 400: 0.35, 430: 0.70, 700: 0.72 }) },
};

export const CURTAIN = {
  terbuka: { label: 'Terbuka', tau: 0 },
  tipis: { label: 'Gorden tipis tertutup', tau: 0.35 },
  tebal: { label: 'Gorden tebal tertutup', tau: 0.03 },
};

export const COVER = {
  bening: { label: 'Tanpa pelindung (wadah bening)', T: curve({ 300: 0.10, 310: 0.30, 330: 0.60, 350: 0.75, 370: 0.80, 390: 0.85, 430: 0.90, 700: 0.90 }) },
  amber: { label: 'Kantong pelindung amber', T: curve({ 300: 0.0, 440: 0.01, 470: 0.04, 500: 0.25, 530: 0.55, 560: 0.72, 600: 0.80, 700: 0.85 }) },
  kain: { label: 'Dibungkus kain/handuk', T: curve({ 300: 0.08, 700: 0.12 }) },
  foil: { label: 'Aluminium foil', T: curve({ 300: 0, 700: 0 }) },
};
