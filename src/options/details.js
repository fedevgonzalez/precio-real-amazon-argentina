// Textos de los avisos del cálculo (el bloque de la página solo marca "⚠ Ver detalle").
const NOTE_TEXT = {
  SIN_BLUE: () => 'No se pudo consultar el dólar blue. El resto del total vale igual.',
  STALE_RATES: (n) => `Cotización de hace ${n.minutes} min (no se pudo actualizar).`,
  RATES_DISCREPANCY: () => 'Las fuentes de cotización difieren más de 5 %.',
  ENVIO_POR_UNIDAD: () => 'Amazon informa el envío de una sola unidad: el total va de pagar un envío por todo a pagar uno por cada una.',
  ENVIO_NO_INCLUIDO: () => 'Envío no incluido en el cálculo.',
  ENVIO_CON_IMPORT_FEES: () => 'Amazon combina el envío con "import fees": envío no incluido para no duplicar impuestos.',
  FUERA_REGIMEN_SIMPLIFICADO: () => 'Fuera del régimen simplificado (tope USD 3.000 o más de 3 unidades): el cálculo es orientativo.',
};

function noteText(n) {
  return NOTE_TEXT[n.code] ? NOTE_TEXT[n.code](n) : String(n.code);
}

const ARS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', currencyDisplay: 'code', maximumFractionDigits: 0 });
const USD = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', currencyDisplay: 'code', maximumFractionDigits: 2 });
const NUM = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const EUR_CODE = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'EUR', currencyDisplay: 'code', maximumFractionDigits: 2 });
const EUR2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const EMPTY_TEXT = 'Abrí un producto de amazon.com o amazon.es para ver el detalle.';

// Hay un producto abierto pero no hay total: el motivo.
const ERROR_TEXT = {
  NO_SHIP_TO_AR: 'Este producto no se envía a Argentina.',
  UNEXPECTED_CURRENCY: 'Amazon muestra este precio en otra moneda. Elegí dólares o pesos argentinos en amazon.com, o euros en amazon.es.',
  PRICE_NOT_FOUND: 'Este producto no muestra un precio.',
  NO_RATES: 'No se pudo consultar la cotización. Probá de nuevo en unos minutos.',
};

function el(doc, tag, cls, text) {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function fila(doc, label, value) {
  const f = el(doc, 'div', 'fila');
  f.append(el(doc, 'dt', '', label), el(doc, 'dd', '', value));
  return f;
}

/**
 * Detalle del producto abierto para el popup. `details` es lo que devuelve el content script
 * ({moneda, precio, envio, amazon, results, rates, fetchedAt, notes}); si no hay, texto de estado vacío.
 * Nunca muestra dólar tarjeta. Solo createElement/textContent.
 */
export function buildDetails(doc, details) {
  const box = doc.createElement('section');
  box.id = 'aar-details';
  if (!details?.results?.length) {
    box.append(el(doc, 'p', 'vacio', ERROR_TEXT[details?.error] ?? EMPTY_TEXT));
    return box;
  }

  const { moneda, precio, envio, amazon, results, rates, fetchedAt, notes = [], unidades = 1 } = details;
  const lo = results[0];
  const hi = results[results.length - 1];
  const delAmazon = hi.fuente === 'amazon';
  const enPesos = moneda === 'ARS';
  const money = moneda === 'EUR' ? (n) => `EUR ${EUR2.format(n)}` : (n) => (enPesos ? ARS : USD).format(n);
  const [fmtTotal, campoTotal] = enPesos ? [ARS, 'blueArs'] : [USD, 'totalUsd'];
  const rango = (fmt, f) => (lo[f] === hi[f] ? fmt.format(lo[f]) : `${fmt.format(lo[f])} – ${fmt.format(hi[f])}`);

  // Total grande: "USD" chico + cifra en serif; un rango de variantes va en una línea más chica.
  box.append(el(doc, 'p', 'etiqueta', unidades > 1 ? `Total por ${unidades} unidades + impuestos` : 'Total + impuestos'));
  const total = el(doc, 'p', 'total');
  if (lo[campoTotal] === hi[campoTotal]) {
    if (!delAmazon) total.append(el(doc, 'span', 'est', '~'));
    const [cur, ...cifra] = fmtTotal.format(hi[campoTotal]).split(/\s/);
    total.append(el(doc, 'span', 'mon', cur), cifra.join(' '));
  } else {
    total.classList.add('rango');
    total.textContent = `${delAmazon ? '' : '~'}${rango(fmtTotal, campoTotal)}`;
  }
  box.append(total);

  if (moneda === 'EUR') {
    const eur = el(doc, 'p', 'eur');
    eur.append(el(doc, 'span', 'k', 'Total en EUR'), el(doc, 'span', 'v', `${delAmazon ? '' : '~'}${rango(EUR_CODE, 'totalMoneda')}`));
    box.append(eur);
  }

  const [rotulo, fmtBlue, campoBlue] = enPesos ? ['Dólares al blue', USD, 'totalUsd'] : ['Blue', ARS, 'blueArs'];
  if (hi[campoBlue] !== null) {
    const blue = el(doc, 'p', 'blue');
    blue.append(el(doc, 'span', 'k', rotulo), el(doc, 'span', 'v', `${delAmazon ? '' : '~'}${rango(fmtBlue, campoBlue)}`));
    box.append(blue);
  }

  const cotizacion = enPesos ? ' Amazon pasa a pesos con su propia cotización, no con el blue.' : '';
  box.append(el(doc, 'p', delAmazon ? 'fuente' : 'fuente estimado',
    (delAmazon ? 'Total informado por Amazon: es lo que cobra en el checkout.'
      : moneda === 'EUR' ? 'Estimación propia: amazon.es descuenta el IVA de España y suma el IVA argentino (21 %) sobre precio neto + envío.'
        : 'Estimación propia: IVA 21 % sobre precio + envío (arancel máximo si el precio pasa de USD 400).') + cotizacion));

  const tramo = (a, b) => (a === b ? money(a) : `${money(a)} – ${money(b)}`);
  const libro = el(doc, 'dl', 'libro');
  libro.append(
    fila(doc, unidades > 1 ? `Precio por ${unidades}` : 'Precio', tramo(precio.min * unidades, precio.max * unidades)),
    fila(doc, 'Envío', envio === null || envio === undefined ? 'no incluido' : tramo(envio, envio * unidades)),
  );
  // En pesos y con el total de Amazon, la estimación en dólares al blue no suma con lo de arriba: no va.
  if (!(enPesos && delAmazon)) libro.append(
    fila(doc, moneda === 'EUR' ? 'Base (precio sin IVA ES + envío)' : 'Base (precio + envío)', rango(USD, 'baseUsd')),
    fila(doc, 'Franquicia aplicada', rango(USD, 'franquiciaAplicadaUsd')),
    fila(doc, 'Arancel estimado', rango(USD, 'arancelUsd')),
    fila(doc, 'IVA estimado', rango(USD, 'ivaUsd')),
  );
  if (amazon?.total != null && unidades === 1) {
    libro.append(fila(doc, 'Amazon cobra', money(amazon.total)));
    if (amazon.importacion != null) libro.append(fila(doc, 'de eso, importación', money(amazon.importacion)));
  }
  box.append(libro);

  const avisos = [...notes.map((n) => noteText(n)), ...results.flatMap((r) => r.avisos.map((code) => noteText({ code })))];
  if (avisos.length) {
    const ul = el(doc, 'ul', 'avisos');
    ul.setAttribute('aria-label', 'Avisos');
    for (const t of new Set(avisos)) ul.append(el(doc, 'li', '', t));
    box.append(ul);
  }

  if (rates?.blue) {
    const hora = fetchedAt ? new Date(fetchedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
    const eur = rates.eurUsd ? ` · EUR/USD ${NUM.format(rates.eurUsd)}` : '';
    box.append(el(doc, 'p', 'tasas', `Blue ${NUM.format(rates.blue)}${eur} · ${hora}`));
  }
  return box;
}
