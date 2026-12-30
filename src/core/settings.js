export const DEFAULTS = { enviosUsados: 0, ivaReducido: false, unidades: 1 };

const clampInt = (v, min, max, fallback) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const esteAnio = () => new Date().getFullYear();
// Las versiones sin año guardado son todas de 2026.
const ANIO_SIN_DATO = 2026;

/** El cupo de envíos es por año calendario: lo cargado en otro año vuelve a cero. */
export function normalizeSettings(raw, anio = esteAnio()) {
  const r = raw ?? {};
  const vigente = (r.anio ?? ANIO_SIN_DATO) === anio;
  return {
    enviosUsados: vigente ? clampInt(r.enviosUsados, 0, 99, DEFAULTS.enviosUsados) : DEFAULTS.enviosUsados,
    anio,
    ivaReducido: r.ivaReducido === true,
    unidades: clampInt(r.unidades, 1, 99, DEFAULTS.unidades),
  };
}

export async function loadSettings(storage, anio) {
  return normalizeSettings(await storage.get('settings'), anio);
}

export async function saveSettings(storage, raw, anio = esteAnio()) {
  const s = normalizeSettings({ ...raw, anio }, anio);
  await storage.set('settings', s);
  return s;
}
