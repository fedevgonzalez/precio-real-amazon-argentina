/** Cálculo puro del costo final en ARS. Sin DOM ni red. Ver typedefs en el plan (Tarea 3).
 * `precio` y `amazonTotal` son por unidad; `envio`, por todo el pedido. */
export function calc(item, rates, settings, rules) {
  const { precio, envio = 0, moneda, amazonTotal } = item ?? {};
  const valid =
    Number.isFinite(precio) && precio > 0 &&
    Number.isFinite(envio) && envio >= 0 &&
    ['USD', 'EUR', 'ARS'].includes(moneda);
  if (!valid) return { ok: false, error: 'INVALID_INPUT' };

  const pos = (v) => Number.isFinite(v) && v > 0;
  const blue = pos(rates?.blue) ? rates.blue : undefined;
  const { enviosUsados = 0, ivaReducido = false, unidades = 1 } = settings ?? {};
  const usaAmazon = pos(amazonTotal) && unidades === 1; // Amazon informa el total de una sola unidad
  // Dólares por unidad de la moneda del item. Los pesos se llevan a dólares al blue, la única cotización que se usa.
  const conv = { USD: 1, EUR: pos(rates?.eurUsd) ? rates.eurUsd : undefined, ARS: blue && 1 / blue }[moneda];
  if (!conv) {
    // En pesos y sin blue, el total que informa Amazon vale igual: solo falta su equivalente en dólares.
    if (moneda !== 'ARS' || !usaAmazon) return { ok: false, error: 'NO_RATES' };
    return { ok: true, moneda, fuente: 'amazon', totalMoneda: amazonTotal, totalUsd: null, blueArs: Math.round(amazonTotal), avisos: [] };
  }

  // amazon.es publica el precio con el IVA de España y, al enviar a Argentina, lo descuenta (exportación):
  // el checkout cobra precio ÷ 1,21 + envío + IVA argentino. Sin esto se pagaría el IVA dos veces.
  const neto = unidades * (moneda === 'EUR' ? precio / (1 + rules.ivaEspana) : precio);
  const fobUsd = neto * conv; // la franquicia y el tope se miden sobre el valor FOB: sin el envío internacional
  const baseUsd = (neto + envio) * conv;
  const conCupo = enviosUsados < rules.cupoEnvios;
  const franquiciaAplicadaUsd = conCupo ? Math.min(fobUsd, rules.franquiciaUsd) : 0;
  // Con cupo tributa solo el excedente del FOB; sin cupo, régimen general sobre precio + envío.
  const arancelUsd = (conCupo ? fobUsd - franquiciaAplicadaUsd : baseUsd) * rules.arancelGeneral;
  const ivaUsd = (baseUsd + arancelUsd) * (ivaReducido ? rules.ivaReducido : rules.ivaGeneral);
  // Amazon cobra producto + envío + cargos de importación juntos en el checkout: si la página informa su
  // total (amazonTotal, en la moneda del item), es lo que realmente se paga; si no, la estimación propia.
  const totalUsd = usaAmazon ? amazonTotal * conv : baseUsd + arancelUsd + ivaUsd;

  // Blue = esos USD comprados al blue. Un solo redondeo por total. null sin cotización: el total en USD vale igual.
  const blueArs = blue ? Math.round(totalUsd * blue) : null;

  const avisos = [];
  // Menos de un centavo de más es redondeo al pasar de pesos a dólares.
  if (fobUsd > rules.topeFobUsd + 0.005 || unidades > rules.maxUnidades) avisos.push('FUERA_REGIMEN_SIMPLIFICADO');

  return {
    ok: true,
    fobUsd, baseUsd, franquiciaAplicadaUsd, arancelUsd, ivaUsd, totalUsd,
    moneda,
    totalMoneda: totalUsd / conv, // total en la moneda del producto (EUR en amazon.es, ARS si amazon.com muestra pesos)
    fuente: usaAmazon ? 'amazon' : 'estimado',
    blueArs,
    blue,
    unidades,
    avisos,
  };
}

/**
 * El envío de un producto. Si Amazon lo informa junto con los impuestos y se piden varias unidades, se despeja del
 * total de una: total = (precio + envío) × (1 + IVA). Con más de USD 400 queda de más, porque ahí también hay arancel.
 */
export function envioDe({ precio, envio }, amazonTotal, settings, rules) {
  if (envio !== null || !(amazonTotal > 0) || precio.min !== precio.max || settings.unidades === 1) return envio;
  return Math.max(0, amazonTotal / (1 + (settings.ivaReducido ? rules.ivaReducido : rules.ivaGeneral)) - precio.min);
}

/**
 * Los extremos del total de un producto: uno solo, o [menor, mayor] si hay rango de variantes o más de una unidad.
 * Amazon informa el envío de una sola unidad: por varias va de pagar un envío por todo a pagar uno por cada una.
 */
export function calcProducto({ precio, envio, moneda }, amazonTotal, rates, settings, rules) {
  const unico = precio.min === precio.max;
  const n = settings.unidades;
  const casos = [{ precio: precio.min, envio: envio ?? 0 }];
  if (!unico || (envio && n > 1)) casos.push({ precio: precio.max, envio: (envio ?? 0) * n });
  return casos.map((c) => calc({ ...c, moneda, amazonTotal: unico ? amazonTotal : undefined }, rates, settings, rules));
}
