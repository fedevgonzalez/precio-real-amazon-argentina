import { it, expect, vi, afterEach } from 'vitest';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';

afterEach(() => vi.useRealTimers());

it('la ventana abierta al cambiar el año no pasa los envíos del año viejo al nuevo', async () => {
  const { window } = new JSDOM(readFileSync(new URL('../src/options/options.html', import.meta.url), 'utf8'));
  let guardado = { enviosUsados: 5, anio: 2026, ivaReducido: true, unidades: 1 };
  globalThis.document = window.document;
  globalThis.chrome = {
    storage: { sync: { get: async () => ({ settings: guardado }), set: async (o) => { guardado = o.settings; } } },
    tabs: { query: async () => [], sendMessage: async () => null },
    runtime: { onMessage: { addListener() {} } },
  };
  const campo = (id) => window.document.getElementById(id);
  const cambiar = async (id, value) => {
    campo(id).value = value;
    campo(id).dispatchEvent(new window.Event('change'));
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-01T02:59:59Z')); // 23:59:59 en Argentina
  await import('../src/options/options.js');
  expect(campo('enviosUsados').value).toBe('5');
  vi.setSystemTime(new Date('2027-01-01T03:00:01Z'));
  await cambiar('unidades', '2');
  expect(guardado).toEqual({ enviosUsados: 0, anio: 2027, ivaReducido: true, unidades: 2 });
  await cambiar('enviosUsados', '1');
  expect(guardado).toMatchObject({ enviosUsados: 1, anio: 2027 });

  // Otro año nuevo: se carga un envío y se toca otro ajuste antes de que termine el primer guardado.
  vi.setSystemTime(new Date('2028-01-01T03:00:01Z'));
  campo('enviosUsados').value = '2';
  campo('enviosUsados').dispatchEvent(new window.Event('change'));
  await cambiar('unidades', '3');
  expect(guardado).toMatchObject({ enviosUsados: 2, anio: 2028, unidades: 3 });

  // Al revés: el envío se carga justo antes de medianoche y el otro ajuste se toca justo después.
  vi.setSystemTime(new Date('2029-01-01T02:59:59.950Z'));
  campo('enviosUsados').value = '4';
  campo('enviosUsados').dispatchEvent(new window.Event('change'));
  vi.setSystemTime(new Date('2029-01-01T03:00:00.050Z'));
  await cambiar('unidades', '1');
  expect(guardado).toMatchObject({ enviosUsados: 0, anio: 2029, unidades: 1 });
});
