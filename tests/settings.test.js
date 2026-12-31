import { describe, it, expect, vi, afterEach } from 'vitest';
import { normalizeSettings, loadSettings, saveSettings, DEFAULTS } from '../src/core/settings.js';

const mem = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v) }; };

describe('settings', () => {
  it('defaults', () => expect(normalizeSettings(undefined)).toMatchObject(DEFAULTS));
  it('sanea valores inválidos', () => {
    expect(normalizeSettings({ enviosUsados: -3, unidades: 0, ivaReducido: 'sí' })).toMatchObject({ enviosUsados: 0, ivaReducido: false, unidades: 1 });
    expect(normalizeSettings({ enviosUsados: 'abc', unidades: 500 })).toMatchObject({ enviosUsados: 0, ivaReducido: false, unidades: 99 });
  });
  it('trunca decimales', () => expect(normalizeSettings({ enviosUsados: 2.9, anio: 2027 }, 2027).enviosUsados).toBe(2));
  it('save y load hacen ida y vuelta', async () => {
    const s = mem();
    await saveSettings(s, { enviosUsados: 3, ivaReducido: true, unidades: 2 });
    expect(await loadSettings(s)).toMatchObject({ enviosUsados: 3, ivaReducido: true, unidades: 2 });
  });
  it('load sin nada guardado → defaults', async () => expect(await loadSettings(mem())).toMatchObject(DEFAULTS));
});

describe('los envíos usados valen para el año en que se cargaron', () => {
  afterEach(() => vi.useRealTimers());
  it('el año es el de Argentina, no el de la computadora', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T02:59:00Z')); // 31-dic, 23:59 en Argentina
    expect(normalizeSettings({ enviosUsados: 5 })).toMatchObject({ enviosUsados: 5, anio: 2026 });
    vi.setSystemTime(new Date('2027-01-01T03:00:00Z'));
    expect(normalizeSettings({ enviosUsados: 5 })).toMatchObject({ enviosUsados: 0, anio: 2027 });
  });
  it('el mismo año se conservan; al año siguiente vuelven a cero y lo demás queda', async () => {
    const s = mem();
    await saveSettings(s, { enviosUsados: 4, ivaReducido: true, unidades: 2 }, 2027);
    expect((await loadSettings(s, 2027)).enviosUsados).toBe(4);
    expect(await loadSettings(s, 2028)).toMatchObject({ enviosUsados: 0, ivaReducido: true, unidades: 2 });
  });
  it('lo guardado por versiones anteriores, sin año, es de 2026', async () => {
    const s = mem();
    await s.set('settings', { enviosUsados: 5, ivaReducido: false, unidades: 1 });
    expect((await loadSettings(s, 2026)).enviosUsados).toBe(5);
    expect((await loadSettings(s, 2027)).enviosUsados).toBe(0);
  });
  it('lo que se carga en el año nuevo queda', async () => {
    const s = mem();
    await s.set('settings', { enviosUsados: 5 });
    await saveSettings(s, { enviosUsados: 1, unidades: 1 }, 2027);
    expect((await loadSettings(s, 2027)).enviosUsados).toBe(1);
  });
});
