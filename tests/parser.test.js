// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { parseAmount, parseProduct, parseSearchCards, parseCarouselCards, amazonTotalFromHtml } from '../src/content/parser.js';

const doc = (html) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
const price = (t, extra = '') => `<span class="a-price"><span class="a-offscreen">${t}</span></span>${extra}`;
const core = (inner) => `<div id="corePrice_feature_div">${inner}</div>`;
const delivery = (t) => `<div id="mir-layout-DELIVERY_BLOCK">${t}</div>`;

describe('parseAmount', () => {
  it('formato en (amazon.com)', () => {
    expect(parseAmount('$1,299.99', 'en')).toBe(1299.99);
    expect(parseAmount('$20', 'en')).toBe(20);
  });
  it('formato es (amazon.es)', () => {
    expect(parseAmount('1.299,99 €', 'es')).toBe(1299.99);
    expect(parseAmount('12,50 €', 'es')).toBe(12.5);
    expect(parseAmount('1.299 €', 'es')).toBe(1299);
  });
  it('sin número → NaN', () => {
    expect(parseAmount('gratis', 'en')).toBeNaN();
  });
});

describe('parseProduct', () => {
  it('amazon.com: precio simple, ignora el precio tachado, envío gratis', () => {
    const d = doc(core(price('$1,299.99') + `<span class="a-price a-text-price"><span class="a-offscreen">$1,499.99</span></span>`) + delivery('FREE delivery Tuesday'));
    expect(parseProduct(d, 'www.amazon.com')).toEqual({
      ok: true, moneda: 'USD', precio: { min: 1299.99, max: 1299.99 }, envio: 0, envioIncluyeImportFees: false,
    });
  });

  it('amazon.com: envío gratis condicional (FREE + monto) → envio null, no 0', () => {
    const d = doc(core(price('$20.00')) + delivery('$12.99 delivery Tuesday. FREE delivery on orders over $49'));
    const r = parseProduct(d, 'www.amazon.com');
    expect(r.envio).toBeNull();
    expect(r.envioIncluyeImportFees).toBe(false);
  });

  it('amazon.es: envío gratis condicional (GRATIS + monto) → envio null, no 0', () => {
    const d = doc(core(price('25,00 €')) + delivery('Envío 5,99 € Entrega el martes. Envío GRATIS en pedidos superiores a 29 €'));
    const r = parseProduct(d, 'www.amazon.es');
    expect(r.envio).toBeNull();
    expect(r.envioIncluyeImportFees).toBe(false);
  });

  it('amazon.com: rango de precios', () => {
    const range = `<span class="a-price-range">${price('$20.00')}${price('$35.50')}</span>`;
    const r = parseProduct(doc(core(range) + delivery('FREE delivery')), 'www.amazon.com');
    expect(r.precio).toEqual({ min: 20, max: 35.5 });
  });

  it('amazon.es: euros con coma decimal y envío con monto', () => {
    const d = doc(core(price('1.299,99 €')) + delivery('Envío: 12,50 € Entrega el martes'));
    expect(parseProduct(d, 'www.amazon.es')).toEqual({
      ok: true, moneda: 'EUR', precio: { min: 1299.99, max: 1299.99 }, envio: 12.5, envioIncluyeImportFees: false,
    });
  });

  it('envío combinado con import fees → envio null y bandera (no duplicar impuestos)', () => {
    const d = doc(core(price('$50.00')) + delivery('$34.20 Shipping & Import Fees Deposit to Argentina'));
    const r = parseProduct(d, 'www.amazon.com');
    expect(r.ok).toBe(true);
    expect(r.envio).toBeNull();
    expect(r.envioIncluyeImportFees).toBe(true);
  });

  it('sin bloque de entrega → envio null sin bandera', () => {
    const r = parseProduct(doc(core(price('$50.00'))), 'www.amazon.com');
    expect(r.envio).toBeNull();
    expect(r.envioIncluyeImportFees).toBe(false);
  });

  it('sin precio → PRICE_NOT_FOUND', () => {
    expect(parseProduct(doc('<div>nada</div>'), 'www.amazon.com')).toEqual({ ok: false, error: 'PRICE_NOT_FOUND' });
  });

  it('moneda inesperada → UNEXPECTED_CURRENCY', () => {
    expect(parseProduct(doc(core(price('£10.00'))), 'www.amazon.com')).toEqual({ ok: false, error: 'UNEXPECTED_CURRENCY' });
  });

  it('no se envía a Argentina → NO_SHIP_TO_AR', () => {
    const d = doc(core(price('$10.00')) + delivery('This item cannot be shipped to your selected delivery location.'));
    expect(parseProduct(d, 'www.amazon.com')).toEqual({ ok: false, error: 'NO_SHIP_TO_AR' });
  });

  it('host no soportado → UNSUPPORTED_HOST', () => {
    expect(parseProduct(doc(core(price('$10.00'))), 'www.amazon.de')).toEqual({ ok: false, error: 'UNSUPPORTED_HOST' });
  });
});

describe('parseSearchCards (página de resultados)', () => {
  const card = (asin, inner) => `<div data-component-type="s-search-result" data-asin="${asin}">${inner}</div>`;
  const priceRecipe = (inner) => `<div data-cy="price-recipe">${inner}</div>`;
  const delivery = (t) => `<div data-cy="delivery-recipe">${t}</div>`;
  const search = (...cards) => doc(cards.join(''));

  it('lee precio (ignorando el tachado) y entrega gratis sin monto → envío 0', () => {
    const d = search(card('A1', priceRecipe(price('US$119.99', '<span class="a-price a-text-price"><span class="a-offscreen">US$149.99</span></span>')) + delivery('Entrega GRATIS el lun, 12 de oct a Argentina')));
    const [c] = parseSearchCards(d, 'www.amazon.com');
    expect(c.card.getAttribute('data-asin')).toBe('A1');
    expect(c.product).toEqual({ ok: true, moneda: 'USD', precio: { min: 119.99, max: 119.99 }, envio: 0, envioIncluyeImportFees: false });
  });

  it('miles con coma en amazon.com (US$3,499.99) y envío real ("Entrega por US$31.27")', () => {
    const d = search(
      card('A2', priceRecipe(price('US$3,499.99')) + delivery('Entrega GRATISSe envía a Argentina')),
      card('A3', priceRecipe(price('US$34.56')) + delivery('Entrega por US$31.27 el jue, 8 de octSe envía a Argentina')),
    );
    const [a, b] = parseSearchCards(d, 'www.amazon.com');
    expect(a.product.precio.min).toBe(3499.99);
    expect(a.product.envio).toBe(0);
    expect(b.product.envio).toBe(31.27);
  });

  it('gratis condicionado a un monto ("en US$99 de artículos elegibles") → envío desconocido (null)', () => {
    const d = search(card('A4', priceRecipe(price('US$39.99')) + delivery('Entrega GRATIS el jue, 8 de oct a Argentina en US$99 de artículos elegibles')));
    expect(parseSearchCards(d, 'www.amazon.com')[0].product.envio).toBeNull();
  });

  it('rango de precios dentro de la tarjeta', () => {
    const range = `<span class="a-price-range">${price('US$20.00')}${price('US$35.50')}</span>`;
    const d = search(card('A5', priceRecipe(range) + delivery('Entrega GRATIS')));
    expect(parseSearchCards(d, 'www.amazon.com')[0].product.precio).toEqual({ min: 20, max: 35.5 });
  });

  it('tarjeta sin precio (agotado / sin oferta) → PRICE_NOT_FOUND; las demás siguen bien', () => {
    const d = search(card('A6', '<div data-cy="title-recipe">Agotado</div>'), card('A7', priceRecipe(price('US$10.00')) + delivery('Entrega GRATIS')));
    const [a, b] = parseSearchCards(d, 'www.amazon.com');
    expect(a.product).toEqual({ ok: false, error: 'PRICE_NOT_FOUND' });
    expect(b.product.ok).toBe(true);
  });

  it('amazon.es: euros con coma decimal', () => {
    const d = search(card('A8', priceRecipe(price('39,99 €')) + delivery('Envío: 30,50 € Entrega el lunes')));
    const [c] = parseSearchCards(d, 'www.amazon.es');
    expect(c.product).toMatchObject({ ok: true, moneda: 'EUR', precio: { min: 39.99, max: 39.99 }, envio: 30.5 });
  });

  it('moneda inesperada y host no soportado', () => {
    const d = search(card('A9', priceRecipe(price('£10.00'))));
    expect(parseSearchCards(d, 'www.amazon.com')[0].product).toEqual({ ok: false, error: 'UNEXPECTED_CURRENCY' });
    expect(parseSearchCards(d, 'www.amazon.de')).toEqual([]);
  });
});

describe('envío exacto desde el desglose de AmazonGlobal', () => {
  const panel = (rows, resumen = 'US$37.13 de cargos de envío e importación a Argentina') => `<div id="amazonGlobal_feature_div"><span>${resumen}</span> <div>Detalles de envío y tarifa ${rows}</div></div>`;
  const ROWS = 'Precio US$23.98 Envío de AmazonGlobal US$26.52 Cargos estimados de importación US$10.61 Total US$61.11';

  it('lee el envío real (no null) y lo que Amazon estima; no duplica impuestos', () => {
    const d = doc(core(price('US$23.98')) + delivery('Entrega GRATIS el martes a Argentina en pedidos elegibles de más de $99') + panel(ROWS));
    expect(parseProduct(d, 'www.amazon.com')).toEqual({
      ok: true, moneda: 'USD', precio: { min: 23.98, max: 23.98 },
      envio: 26.52, envioIncluyeImportFees: false, amazon: { importacion: 10.61, total: 61.11 },
    });
  });

  it('miles con coma (US$1,026.52) y envío 0 gratis', () => {
    const d = doc(core(price('US$899.00')) + panel('Precio US$899.00 Envío de AmazonGlobal US$0.00 Cargos estimados de importación US$189.00 Total US$1,088.00', 'US$189.00 de cargos de importación y envío gratis a Argentina'));
    const r = parseProduct(d, 'www.amazon.com');
    expect(r.envio).toBe(0);
    expect(r.amazon.total).toBe(1088);
  });

  it('amazon.es: coma decimal', () => {
    const d = doc(core(price('33,05 €')) + panel('Precio 33,05 € Envío de AmazonGlobal 30,50 € Cargos estimados de importación 13,35 € Total 76,90 €', '43,85 € de cargos de envío e importación a Argentina'));
    const r = parseProduct(d, 'www.amazon.es');
    expect(r).toMatchObject({ envio: 30.5, amazon: { importacion: 13.35, total: 76.9 } });
  });

  it('solo la línea resumen sin el desglose: envío suelto desconocido, pero el total de Amazon sí', () => {
    const d = doc(core(price('US$23.98')) + delivery('$37.13 Shipping & Import Fees Deposit to Argentina') + '<div id="amazonGlobal_feature_div"><span>US$37.13 de cargos de envío e importación a Argentina</span></div>');
    const r = parseProduct(d, 'www.amazon.com');
    expect(r.envio).toBeNull();
    expect(r.envioIncluyeImportFees).toBe(true);
    expect(r.amazon.total).toBeCloseTo(61.11);
  });
});

describe('panel de AmazonGlobal con scripts inline', () => {
  it('ignora el código del <script> y lee el total y el envío gratis de un producto caro', () => {
    const html = core(price('US$3,499.99')) + '<div id="amazonGlobal_feature_div"><script>var x = "Total 999"; function f() { return 1; }</script>'
      + '<span>US$1,410.20 de cargos de importación y envío gratis a Argentina</span> <div>Detalles de envío y tarifa Precio US$3,499.99 Envío de AmazonGlobal US$0.00 Cargos estimados de importación US$1,410.20 Total US$4,910.19</div></div>';
    const r = parseProduct(doc(html), 'www.amazon.com');
    expect(r.envio).toBe(0);
    expect(r.amazon).toEqual({ importacion: 1410.2, total: 4910.19 });
  });
});

describe('total de Amazon desde la línea resumen (sin el popover cargado)', () => {
  const resumen = (t) => `<div id="amazonGlobal_feature_div"><script>var t = "Total 999";</script><span>${t}</span> <a>Detalles</a></div>`;

  it('precio + cargos de envío e importación = total de Amazon (US$23.98 + US$37.13 = 61.11)', () => {
    const d = doc(core(price('US$23.98')) + resumen('US$37.13 de cargos de envío e importación a Argentina'));
    const r = parseProduct(d, 'www.amazon.com');
    expect(r.amazon.total).toBeCloseTo(61.11);
    expect(r.envio).toBeNull(); // el envío suelto no se conoce, pero el total sí
  });

  it('"cargos de importación y envío gratis" (producto caro): US$3,499.99 + US$1,410.20', () => {
    const d = doc(core(price('US$3,499.99')) + resumen('US$1,410.20 de cargos de importación y envío gratis a Argentina'));
    expect(parseProduct(d, 'www.amazon.com').amazon.total).toBeCloseTo(4910.19);
  });

  it('con un rango de precios no hay total de Amazon', () => {
    const range = `<span class="a-price-range">${price('US$20.00')}${price('US$35.00')}</span>`;
    const d = doc(core(range) + resumen('US$10.00 de cargos de envío e importación a Argentina'));
    expect(parseProduct(d, 'www.amazon.com').amazon).toBeUndefined();
  });

  it('el resultado es el mismo con o sin el desglose del popover cargado', () => {
    const base = core(price('US$23.98'));
    const linea = 'US$37.13 de cargos de envío e importación a Argentina';
    const sin = parseProduct(doc(base + resumen(linea)), 'www.amazon.com');
    const con = parseProduct(doc(base + `<div id="amazonGlobal_feature_div"><span>${linea}</span> Detalles de envío y tarifa Precio US$23.98 Envío de AmazonGlobal US$26.52 Cargos estimados de importación US$10.61 Total US$61.11</div>`), 'www.amazon.com');
    expect(con.amazon.total).toBeCloseTo(sin.amazon.total);
  });
});

describe('amazonTotalFromHtml (lista → página del producto)', () => {
  const page = (precio, cargos) => `<body>${core(price(precio))}<div id="amazonGlobal_feature_div"><span>${cargos}</span></div></body>`;

  it('devuelve el total real si el precio de la página coincide con el de la tarjeta (US$139.99 + 35.11 = 175.10)', () => {
    expect(amazonTotalFromHtml(page('US$139.99', 'US$35.11 de cargos de importación y envío gratis a Argentina'), 'www.amazon.com', 139.99)).toBeCloseTo(175.1);
  });

  it('null si el precio difiere (otra variante o cupón) o si no hay panel', () => {
    expect(amazonTotalFromHtml(page('US$149.99', 'US$35.11 de cargos de importación y envío gratis a Argentina'), 'www.amazon.com', 139.99)).toBeNull();
    expect(amazonTotalFromHtml(`<body>${core(price('US$139.99'))}</body>`, 'www.amazon.com', 139.99)).toBeNull();
  });
});

describe('parseCarouselCards (recomendaciones)', () => {
  const car = (asin, inner) => `<ul><li class="a-carousel-card"${asin ? ` data-asin="${asin}"` : ''}>${inner}</li></ul>`;
  const precio = (t) => `<a class="a-link-normal" href="/dp/B0AAAAAAAA?ref=x"><span class="a-price"><span class="a-offscreen">${t}</span></span></a>`;
  const parse = (html, host = 'www.amazon.com') => parseCarouselCards(doc(html), host);

  it('gratis condicionado ("en US$99 de artículos elegibles") → envío desconocido (null) y lee el ASIN', () => {
    const [c] = parse(car('B0DD41G2NZ', precio('US$26.55') + '<span class="a-price a-text-price"><span class="a-offscreen">US$39.99</span></span><div>Entrega GRATIS el mié, 14 de oct a Argentina en US$99 de artículos elegibles</div>'));
    expect(c.asin).toBe('B0DD41G2NZ');
    expect(c.product).toEqual({ ok: true, moneda: 'USD', precio: { min: 26.55, max: 26.55 }, envio: null, envioIncluyeImportFees: false });
  });

  it('envío con monto ("US$50.03 de envío") → ese envío', () => {
    const [c] = parse(car('B0AAAAAAAA', precio('US$129.95') + '<div>US$50.03 de envío</div>'));
    expect(c.product.envio).toBe(50.03);
  });

  it('envío gratis sin condición ("Envío GRATIS por Amazon") → 0', () => {
    const [c] = parse(car(null, precio('US$99.98') + '<div>Recíbelo el viernes, 9 de octubreEnvío GRATIS por Amazon</div>'));
    expect(c.asin).toBe('B0AAAAAAAA'); // sin data-asin: sale del enlace /dp/ASIN
    expect(c.product.envio).toBe(0);
  });

  it('texto oculto sin decimal ("US$7491") → usa entero + fracción visibles', () => {
    const html = car('B0DDDDDDDD', '<span class="a-price"><span class="a-offscreen">US$7491</span><span aria-hidden="true"><span class="a-price-symbol">US$</span><span class="a-price-whole">74<span class="a-price-decimal"></span></span><span class="a-price-fraction">91</span></span></span>');
    expect(parse(html)[0].product.precio.min).toBe(74.91);
  });

  it('amazon.es: importe pegado a las reseñas ("1.751" + "32,07 € de envío") no se fusiona', () => {
    const html = car('B0EEEEEEEE', precio('76,49 €') + '<span>(1.751)</span>32,07 € de envío');
    expect(parse(html, 'www.amazon.es')[0].product).toMatchObject({ precio: { min: 76.49 }, envio: 32.07 });
  });

  it('tarjeta sin precio o sin disponibilidad → PRICE_NOT_FOUND; miles con coma y amazon.es', () => {
    expect(parse(car('B0BBBBBBBB', '<div>No disponible por el momento.</div>'))[0].product).toEqual({ ok: false, error: 'PRICE_NOT_FOUND' });
    expect(parse(car('B0CCCCCCCC', precio('US$5,999.99')))[0].product.precio.min).toBe(5999.99);
    expect(parse(car('B07MLFBJG3', precio('8,99 €')), 'www.amazon.es')[0].product).toMatchObject({ ok: true, moneda: 'EUR', precio: { min: 8.99 } });
  });
});

describe('carrusel: re-lectura con nuestro renglón', () => {
  it('ignora el texto de .aar-card y no fusiona importes ("ARS 116.519" + "32,35 € de envío")', () => {
    const d = doc('<ul><li class="a-carousel-card" data-asin="B0FFFFFFFF"><span class="a-price"><span class="a-offscreen">39,90 €</span></span><span class="aar-card">Blue: ~ARS 116.519</span><div>32,35 € de envío</div></li></ul>');
    expect(parseCarouselCards(d, 'www.amazon.es')[0].product).toMatchObject({ precio: { min: 39.9 }, envio: 32.35 });
  });
});

describe('grilla de ofertas (/deals)', () => {
  it('toma la tarjeta product-card con su ASIN y el precio "Precio de la oferta: US$15.96"', () => {
    const d = doc('<div data-testid="product-card" data-asin="B07F2QF1P4"><div data-testid="price-section"><span class="a-price"><span class="a-offscreen">Precio de la oferta: US$15.96</span></span></div></div>');
    const [c] = parseCarouselCards(d, 'www.amazon.com');
    expect(c.asin).toBe('B07F2QF1P4');
    expect(c.product).toMatchObject({ ok: true, precio: { min: 15.96 } });
  });
});

describe('grilla de envío gratis (/fmc)', () => {
  it('toma la tarjeta gridElement-ASIN y lee el ASIN del enlace', () => {
    const d = doc('<div class="a-cardui" id="gridElement-B0FSRR5K9J"><a href="/x/dp/B0FSRR5K9J?ref=1">img</a><div class="a-row"><span class="a-price"><span class="a-offscreen">US$15.90</span></span></div></div>');
    const [c] = parseCarouselCards(d, 'www.amazon.com');
    expect(c.asin).toBe('B0FSRR5K9J');
    expect(c.product).toMatchObject({ ok: true, precio: { min: 15.9 } });
  });
});

describe('amazon.com en pesos (textos reales del 30-dic-2026)', () => {
  const GLOBAL = '<div id="amazonGlobal_feature_div">ARS 56,103.61 de cargos de envío e importación a Argentina Detalles Detalles de envío y tarifa Precio ARS 16,283.41 Envío de AmazonGlobal ARS 43,536.53 Cargos estimados de importación ARS 12,567.08 Total ARS 72,387.02</div>';
  it('precio, envío y total en pesos', () => {
    const r = parseProduct(doc(core(price('ARS 16,283.41')) + GLOBAL + delivery('Entrega el miércoles, 13 de enero a Argentina')), 'www.amazon.com');
    expect(r).toMatchObject({ ok: true, moneda: 'ARS', precio: { min: 16283.41, max: 16283.41 }, envio: 43536.53 });
    expect(r.amazon.total).toBeCloseTo(72387.02);
    expect(r.amazon.importacion).toBeCloseTo(12567.08);
  });
  it('"GRATIS en pedidos de más de ARS 161,367.15" no es envío gratis', () => {
    const d = doc(core(price('ARS 35,174.78')) + delivery('Entrega GRATIS el miércoles, 13 de enero a Argentina en pedidos elegibles de más de ARS 161,367.15'));
    expect(parseProduct(d, 'www.amazon.com').envio).toBeNull();
  });
  it('lista y carrusel leen el precio en pesos', () => {
    const lista = doc(`<div data-component-type="s-search-result" data-asin="B0C69HB8PM"><div data-cy="price-recipe">${price('ARS 16,283.41')}</div><div data-cy="delivery-recipe">Entrega el mié, 13 de ene a Argentina</div></div>`);
    expect(parseSearchCards(lista, 'www.amazon.com')[0].product).toMatchObject({ ok: true, moneda: 'ARS', precio: { min: 16283.41 }, envio: null });
    const car = doc(`<div class="a-carousel-card" data-asin="B0C69HB8PM"><a>${price('ARS 16,283.41')}</a> ARS 43,536.53 de envío</div>`);
    expect(parseCarouselCards(car, 'www.amazon.com')[0].product).toMatchObject({ ok: true, moneda: 'ARS', precio: { min: 16283.41 }, envio: 43536.53 });
  });
  it('otra moneda, o pesos en amazon.es, no se adivina', () => {
    expect(parseProduct(doc(core(price('GBP 9.99'))), 'www.amazon.com').error).toBe('UNEXPECTED_CURRENCY');
    expect(parseProduct(doc(core(price('ARS 9.999,00'))), 'www.amazon.es').error).toBe('UNEXPECTED_CURRENCY');
  });
});

it('"No puede enviarse…" en la disponibilidad, sin precio en la página → NO_SHIP_TO_AR', () => {
  const d = doc('<div id="outOfStock"><div id="availability">No puede enviarse este producto al punto de entrega seleccionado. Selecciona un punto de entrega diferente.</div></div>');
  expect(parseProduct(d, 'www.amazon.com')).toEqual({ ok: false, error: 'NO_SHIP_TO_AR' });
});

describe('formato y moneda de los precios de amazon.com', () => {
  const leer = (p, extra = '') => parseProduct(doc(core(price(p)) + extra), 'www.amazon.com');
  it('pesos con formato inglés o español: el mismo importe', () => {
    for (const t of ['ARS 16,283.41', 'ARS 16.283,41', 'ARS16.283,41']) expect(leer(t)).toMatchObject({ moneda: 'ARS', precio: { min: 16283.41 } });
    for (const t of ['ARS 16,283', 'ARS 16.283']) expect(leer(t).precio.min).toBe(16283);
    expect(leer('ARS 1.016.283,41').precio.min).toBe(1016283.41);
  });
  it('los cargos se leen con el mismo formato que el precio', () => {
    const r = leer('ARS 16.283,41', '<div id="amazonGlobal_feature_div"><span>ARS 56.103,61 de cargos de envío e importación a Argentina</span></div>');
    expect(r.amazon.total).toBeCloseTo(72387.02);
  });
  it('otros dólares no son dólares estadounidenses', () => {
    for (const t of ['CA$49.99', 'A$49.99', 'MX$49.99']) expect(leer(t).error).toBe('UNEXPECTED_CURRENCY');
    for (const t of ['$49.99', 'US$49.99']) expect(leer(t)).toMatchObject({ moneda: 'USD', precio: { min: 49.99 } });
  });
});
