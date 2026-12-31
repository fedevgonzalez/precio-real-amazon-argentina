import { describe, it, expect } from 'vitest';
import { calc, calcProducto, envioDe } from '../src/core/calc.js';
import { RULES } from './fixtures/test-rules.js';

const RATES = { blue: 1500, eurUsd: 1.1 };
const S = { enviosUsados: 0, ivaReducido: false, unidades: 1 };
const run = (item, settings = {}, rates = RATES) => calc(item, rates, { ...S, ...settings }, RULES);

describe('calc', () => {
  it('dentro de franquicia: solo IVA', () => {
    const r = run({ precio: 100, envio: 10, moneda: 'USD' });
    expect(r.ok).toBe(true);
    expect(r.fobUsd).toBeCloseTo(100);
    expect(r.baseUsd).toBeCloseTo(110);
    expect(r.franquiciaAplicadaUsd).toBeCloseTo(100);
    expect(r.arancelUsd).toBe(0);
    expect(r.ivaUsd).toBeCloseTo(23.1);
    expect(r.totalUsd).toBeCloseTo(133.1);
    expect(r.fuente).toBe('estimado');
    expect(r.blueArs).toBe(199650);
    expect(r.avisos).toEqual([]);
  });

  it('justo en USD 400: sin arancel', () => {
    const r = run({ precio: 400, moneda: 'USD' });
    expect(r.arancelUsd).toBe(0);
    expect(r.ivaUsd).toBeCloseTo(84);
    expect(r.totalUsd).toBeCloseTo(484);
    expect(r.blueArs).toBe(726000);
  });

  it('excedente sobre USD 400 paga arancel e IVA sobre (fob + arancel)', () => {
    const r = run({ precio: 500, moneda: 'USD' });
    expect(r.franquiciaAplicadaUsd).toBe(400);
    expect(r.arancelUsd).toBeCloseTo(35);
    expect(r.ivaUsd).toBeCloseTo(112.35);
    expect(r.totalUsd).toBeCloseTo(647.35);
    expect(r.blueArs).toBe(971025);
  });

  it('cupo agotado: régimen general sobre el total', () => {
    const r = run({ precio: 100, moneda: 'USD' }, { enviosUsados: 5 });
    expect(r.franquiciaAplicadaUsd).toBe(0);
    expect(r.arancelUsd).toBeCloseTo(35);
    expect(r.ivaUsd).toBeCloseTo(28.35);
    expect(r.totalUsd).toBeCloseTo(163.35);
    expect(r.blueArs).toBe(245025);
  });

  it('con 4 envíos usados todavía hay cupo', () => {
    const r = run({ precio: 100, moneda: 'USD' }, { enviosUsados: 4 });
    expect(r.franquiciaAplicadaUsd).toBe(100);
  });

  it('EUR: se descuenta el IVA de España (precio ÷ 1,21) y se convierte con eurUsd', () => {
    const r = run({ precio: 100, envio: 0, moneda: 'EUR' });
    expect(r.fobUsd).toBeCloseTo(100 / 1.21 * 1.1);
    expect(r.totalUsd).toBeCloseTo(110); // (100 ÷ 1,21) × 1,21 = 100 EUR → × 1,1
    expect(r.blueArs).toBe(165000);
  });

  it('expone el total en la moneda del producto (EUR) además del USD', () => {
    const eur = run({ precio: 100, envio: 0, moneda: 'EUR' });
    expect(eur.moneda).toBe('EUR');
    expect(eur.totalMoneda).toBeCloseTo(100); // (100 ÷ 1,21) × 1,21 EUR
    expect(eur.totalUsd).toBeCloseTo(110);
    const usd = run({ precio: 100, envio: 0, moneda: 'USD' });
    expect(usd.totalMoneda).toBeCloseTo(usd.totalUsd);
  });

  it('EUR contra dos checkouts reales de amazon.es (Importe total)', () => {
    const eur = { blue: 1500, eurUsd: 1 };
    const total = (precio, envio) => calc({ precio, envio, moneda: 'EUR' }, eur, S, RULES).totalUsd;
    expect(total(39.99, 30.5)).toBeCloseTo(76.9, 1); // checkout: 33,05 + 30,50 + 13,35 = 76,90 €
    expect(Math.abs(total(89.99, 30.33) / 126.16 - 1)).toBeLessThan(0.01); // checkout: 74,37 + 30,33 + 21,46 = 126,16 € (estimación +0,4 %)
  });

  it('IVA reducido', () => {
    const r = run({ precio: 100, moneda: 'USD' }, { ivaReducido: true });
    expect(r.ivaUsd).toBeCloseTo(10.5);
    expect(r.totalUsd).toBeCloseTo(110.5);
    expect(r.blueArs).toBe(165750);
  });

  it.each([
    [{ precio: 0, moneda: 'USD' }],
    [{ precio: NaN, moneda: 'USD' }],
    [{ precio: -5, moneda: 'USD' }],
    [{ precio: 10, envio: -1, moneda: 'USD' }],
    [{ precio: 10, moneda: 'GBP' }],
    [undefined],
  ])('entrada inválida %j → INVALID_INPUT', (item) => {
    expect(run(item)).toEqual({ ok: false, error: 'INVALID_INPUT' });
  });

  it('sin cotizaciones → NO_RATES', () => {
    expect(run({ precio: 10, moneda: 'EUR' }, {}, { blue: 1500 })).toEqual({ ok: false, error: 'NO_RATES' });
  });

  it('USD no necesita eurUsd', () => {
    expect(run({ precio: 10, moneda: 'USD' }, {}, { blue: 1500 }).ok).toBe(true);
  });

  it('avisa si sale del régimen simplificado', () => {
    expect(run({ precio: 3500, moneda: 'USD' }).avisos).toContain('FUERA_REGIMEN_SIMPLIFICADO');
    expect(run({ precio: 100, moneda: 'USD' }, { unidades: 4 }).avisos).toContain('FUERA_REGIMEN_SIMPLIFICADO');
  });

  it('si la página informa el total de Amazon (USD), se usa ese y no la estimación propia', () => {
    const r = run({ precio: 119.99, moneda: 'USD', amazonTotal: 150.74 });
    expect(r.fuente).toBe('amazon');
    expect(r.totalUsd).toBeCloseTo(150.74);
    expect(r.blueArs).toBe(226110); // 150,74 × 1500
  });

  it('total de Amazon en EUR se convierte con eurUsd; valores inválidos lo ignoran', () => {
    expect(run({ precio: 33.05, envio: 30.5, moneda: 'EUR', amazonTotal: 76.9 }).totalUsd).toBeCloseTo(84.59);
    for (const amazonTotal of [null, undefined, 0, -5, NaN]) {
      expect(run({ precio: 100, moneda: 'USD', amazonTotal }).fuente).toBe('estimado');
    }
  });
});

describe('franquicia de USD 400: es sobre el valor FOB, sin el envío', () => {
  it('USD 380 con USD 45 de envío no paga arancel', () => {
    const r = run({ precio: 380, envio: 45, moneda: 'USD' });
    expect(r.arancelUsd).toBe(0);
    expect(r.totalUsd).toBeCloseTo(514.25); // (380 + 45) × 1,21
  });
  it('pasado el límite, el arancel va solo sobre el excedente del precio', () => {
    const r = run({ precio: 500, envio: 45, moneda: 'USD' });
    expect(r.arancelUsd).toBeCloseTo(35); // (500 − 400) × 35 %
    expect(r.ivaUsd).toBeCloseTo((545 + 35) * 0.21);
  });
  it('sin cupo, el arancel sigue siendo sobre precio + envío', () => {
    expect(run({ precio: 100, envio: 20, moneda: 'USD' }, { enviosUsados: 5 }).arancelUsd).toBeCloseTo(42);
  });
  it('el tope de USD 3.000 tampoco cuenta el envío', () => {
    expect(run({ precio: 2990, envio: 45, moneda: 'USD' }).avisos).toEqual([]);
  });
});

describe('precios en pesos (amazon.com)', () => {
  it('con el total de Amazon: esos pesos, tal cual, y su equivalente en dólares al blue', () => {
    const r = run({ precio: 16283.41, envio: 43536.53, moneda: 'ARS', amazonTotal: 72387.02 });
    expect(r).toMatchObject({ ok: true, fuente: 'amazon', moneda: 'ARS', blueArs: 72387 });
    expect(r.totalMoneda).toBeCloseTo(72387.02);
    expect(r.totalUsd).toBeCloseTo(72387.02 / 1500);
  });
  it('sin ese total, la estimación aplica la franquicia al precio llevado a dólares al blue', () => {
    const r = run({ precio: 570000, envio: 67500, moneda: 'ARS' }); // USD 380 + USD 45
    expect(r.arancelUsd).toBe(0);
    expect(r.totalUsd).toBeCloseTo(514.25);
    expect(r.blueArs).toBe(771375);
  });
});

describe('sin cotización del blue', () => {
  it('USD: el total en dólares se conoce igual; los pesos no', () => {
    const r = run({ precio: 100, moneda: 'USD' }, {}, {});
    expect(r).toMatchObject({ ok: true, blueArs: null });
    expect(r.totalUsd).toBeCloseTo(121);
  });
  it('EUR: alcanza con el euro', () => {
    expect(run({ precio: 100, moneda: 'EUR' }, {}, { eurUsd: 1.1 })).toMatchObject({ ok: true, blueArs: null });
  });
  it('pesos: vale el total de Amazon, sin inventar los dólares; una estimación no se puede hacer', () => {
    expect(run({ precio: 16283.41, moneda: 'ARS', amazonTotal: 72387.02 }, {}, {})).toMatchObject({ ok: true, blueArs: 72387, totalUsd: null });
    expect(run({ precio: 16283.41, moneda: 'ARS' }, {}, {})).toEqual({ ok: false, error: 'NO_RATES' });
  });
});

describe('unidades', () => {
  const producto = { precio: { min: 9.99, max: 9.99 }, envio: 26.71, moneda: 'USD' };
  const de = (n, p = producto, amazonTotal = 44.41, rates = RATES) => calcProducto(p, amazonTotal, rates, { ...S, unidades: n }, RULES);

  it('una: el total de Amazon, sin rango', () => {
    const r = de(1);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fuente: 'amazon', unidades: 1 });
    expect(r[0].totalUsd).toBeCloseTo(44.41);
  });
  it('dos: de un envío por todo a uno por unidad, y no el total de Amazon, que es por una', () => {
    const r = de(2);
    expect(r.map((x) => x.fuente)).toEqual(['estimado', 'estimado']);
    expect(r[0].totalUsd).toBeCloseTo((19.98 + 26.71) * 1.21);
    expect(r[1].totalUsd).toBeCloseTo((19.98 + 53.42) * 1.21);
    expect(r[1].unidades).toBe(2);
  });
  it('dos con envío gratis o desconocido: un solo número', () => {
    for (const envio of [0, null]) {
      const r = de(2, { ...producto, envio });
      expect(r).toHaveLength(1);
      expect(r[0].totalUsd).toBeCloseTo(19.98 * 1.21);
    }
  });
  it('la franquicia de USD 400 es por envío: dos de USD 300 pagan arancel sobre USD 200', () => {
    expect(de(2, { precio: { min: 300, max: 300 }, envio: 0, moneda: 'USD' }, undefined)[0].arancelUsd).toBeCloseTo(70);
  });
  it('el tope de USD 3.000 cuenta todas las unidades', () => {
    expect(de(2, { precio: { min: 1600, max: 1600 }, envio: 0, moneda: 'USD' }, undefined)[0].avisos).toContain('FUERA_REGIMEN_SIMPLIFICADO');
  });
  it('rango de variantes: del precio menor al mayor, por las dos unidades', () => {
    const r = de(2, { precio: { min: 10, max: 20 }, envio: 5, moneda: 'USD' });
    expect(r[0].totalUsd).toBeCloseTo((20 + 5) * 1.21);
    expect(r[1].totalUsd).toBeCloseTo((40 + 10) * 1.21);
  });
  it('en pesos y sin blue, dos unidades no se pueden estimar', () => {
    expect(de(2, { precio: { min: 16283, max: 16283 }, envio: 43536, moneda: 'ARS' }, 72387, {})[0]).toEqual({ ok: false, error: 'NO_RATES' });
  });
});

describe('envío y cargos informados juntos', () => {
  const junto = { precio: { min: 23.98, max: 23.98 }, envio: null, moneda: 'USD' };
  const por = (n, p = junto, total = 61.11) => {
    const s = { ...S, unidades: n };
    return calcProducto({ ...p, envio: envioDe(p, total, s, RULES) }, total, RATES, s, RULES);
  };

  it('una unidad: el total es el de Amazon', () => {
    const r = por(1);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fuente: 'amazon', totalUsd: 61.11 });
  });
  it('dos unidades: de un envío por todo a dos veces el total de una, nunca menos que una', () => {
    const r = por(2);
    expect(r.map((x) => x.fuente)).toEqual(['estimado', 'estimado']);
    expect(r[0].totalUsd).toBeCloseTo(90.13, 1);
    expect(r[1].totalUsd).toBeCloseTo(122.22, 2);
  });
  it('si los cargos no llegan a cubrir el IVA, el envío es cero y el total no baja', () => {
    expect(por(2, junto, 25)[0].totalUsd).toBeGreaterThan(25);
  });
  it('un envío conocido o sin total de Amazon no se toca', () => {
    const s = { ...S, unidades: 2 };
    expect(envioDe({ ...junto, envio: 10 }, 61.11, s, RULES)).toBe(10);
    expect(envioDe(junto, undefined, s, RULES)).toBeNull();
  });
});

it('tope de USD 3.000 justo, en pesos: sin aviso', () => {
  expect(run({ precio: 4980000, envio: 40000, moneda: 'ARS' }, {}, { blue: 1660 }).avisos).toEqual([]);
  expect(run({ precio: 4990000, envio: 0, moneda: 'ARS' }, {}, { blue: 1660 }).avisos).toEqual(['FUERA_REGIMEN_SIMPLIFICADO']);
});
