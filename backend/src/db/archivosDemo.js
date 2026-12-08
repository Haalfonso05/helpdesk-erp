/**
 * Archivos de ejemplo para los adjuntos de la demo (se guardan en GridFS al sembrar).
 * La imagen PNG se dibuja aquí mismo, sin librerías: rectángulos sobre un lienzo RGB
 * comprimido con zlib, que es lo que exige el formato PNG.
 */
const zlib = require('node:zlib');

// ── PNG mínimo ────────────────────────────────────────────────
const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function trozo(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
}
function lienzo(ancho, alto, fondo) {
  const px = Buffer.alloc(ancho * alto * 3);
  for (let i = 0; i < ancho * alto; i++) px.set(fondo, i * 3);
  const rect = (x, y, w, h, color) => {
    for (let fy = Math.max(0, y); fy < Math.min(alto, y + h); fy++) {
      for (let fx = Math.max(0, x); fx < Math.min(ancho, x + w); fx++) px.set(color, (fy * ancho + fx) * 3);
    }
  };
  const png = () => {
    const filas = Buffer.alloc((ancho * 3 + 1) * alto);
    for (let y = 0; y < alto; y++) {
      filas[y * (ancho * 3 + 1)] = 0; // sin filtro
      px.copy(filas, y * (ancho * 3 + 1) + 1, y * ancho * 3, (y + 1) * ancho * 3);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(ancho, 0);
    ihdr.writeUInt32BE(alto, 4);
    ihdr[8] = 8; // bits por canal
    ihdr[9] = 2; // RGB
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      trozo('IHDR', ihdr),
      trozo('IDAT', zlib.deflateSync(filas)),
      trozo('IEND', Buffer.alloc(0)),
    ]);
  };
  return { rect, png };
}

// "Captura" de una pantalla de caja con un diálogo de error (solo formas, sin texto)
function capturaErrorPos() {
  const { rect, png } = lienzo(640, 400, [214, 219, 228]); // fondo oscurecido por el diálogo
  rect(0, 0, 640, 44, [22, 29, 52]); // barra superior
  rect(16, 14, 120, 16, [70, 82, 112]);
  rect(16, 64, 380, 300, [232, 235, 240]); // lista de productos
  for (let i = 0; i < 8; i++) {
    rect(32, 84 + i * 34, 220, 12, [196, 201, 211]);
    rect(300, 84 + i * 34, 80, 12, [178, 185, 197]);
  }
  rect(412, 64, 212, 300, [232, 235, 240]); // total y botones
  rect(428, 84, 180, 40, [56, 124, 129]);
  rect(428, 300, 180, 44, [56, 124, 129]);
  rect(156, 138, 340, 170, [150, 157, 172]); // sombra
  rect(149, 129, 342, 172, [120, 128, 145]); // borde
  rect(150, 130, 340, 170, [255, 255, 255]); // diálogo de error
  rect(150, 130, 340, 36, [184, 55, 47]);
  rect(170, 186, 260, 12, [120, 128, 145]);
  rect(170, 210, 220, 12, [160, 166, 180]);
  rect(170, 234, 240, 12, [160, 166, 180]);
  rect(380, 262, 92, 26, [184, 55, 47]);
  return png();
}

function capturaStock() {
  const { rect, png } = lienzo(560, 320, [255, 255, 255]);
  rect(0, 0, 560, 40, [11, 110, 117]);
  const barras = [180, 120, 60, 210, 30, 150];
  barras.forEach((h, i) => rect(40 + i * 80, 280 - h, 48, h, h < 70 ? [184, 55, 47] : [52, 66, 106]));
  rect(30, 280, 500, 2, [28, 37, 65]);
  rect(30, 210, 500, 1, [168, 109, 0]); // línea de stock mínimo
  return png();
}

const logCheckout = () => Buffer.from([
  '2026-12-05 14:32:08.114 INFO  [checkout] Iniciando pago orden=OV-88412 total=184900 COP',
  '2026-12-05 14:32:08.402 INFO  [pasarela] POST https://api.pasarela.co/v1/transactions',
  '2026-12-05 14:32:18.409 WARN  [pasarela] Tiempo de espera agotado (10000 ms), reintento 1/2',
  '2026-12-05 14:32:28.415 WARN  [pasarela] Tiempo de espera agotado (10000 ms), reintento 2/2',
  '2026-12-05 14:32:28.416 ERROR [checkout] 502 Bad Gateway: la pasarela no respondió',
  '2026-12-05 14:32:28.417 ERROR [checkout] Orden OV-88412 queda en estado PENDIENTE_PAGO',
  '',
].join('\n'), 'utf8');

const csvConteo = () => Buffer.from([
  'codigo_barras,producto,bodega,cantidad_sistema,cantidad_fisica,diferencia',
  '7702004001234,Arroz 500 g,Principal,120,112,-8',
  '7702004005678,Aceite 1 L,Principal,48,48,0',
  '7702004009012,Azúcar 1 kg,Principal,75,69,-6',
  '7702004003456,Café 250 g,Principal,30,31,1',
  '',
].join('\n'), 'utf8');

const csvOrden = () => Buffer.from([
  'item,descripcion,cantidad,valor_unitario,valor_total',
  '1,Harina de trigo x 50 kg,20,98000,1960000',
  '2,Levadura seca x 500 g,40,12500,500000',
  '3,Bolsas kraft x 1000,5,45000,225000',
  '',
].join('\n'), 'utf8');

const notaDiagnostico = () => Buffer.from([
  'Diagnóstico interno (no visible para el cliente)',
  '',
  '- Se revisó el servidor de la empresa: el servicio de facturación se reinició 3 veces hoy.',
  '- Posible causa: certificado de firma digital por vencer.',
  '- Siguiente paso: validar con el equipo de desarrollo antes de responder al cliente.',
  '',
].join('\n'), 'utf8');

// Qué archivo de ejemplo le corresponde a cada módulo
const POR_MODULO = {
  ventas_online: () => ({ nombre: 'log-checkout-pasarela.log', tipo: 'text/plain', buffer: logCheckout() }),
  inventarios: () => ({ nombre: 'conteo-fisico-bodega.csv', tipo: 'text/csv', buffer: csvConteo() }),
  pos: () => ({ nombre: 'captura-error-caja.png', tipo: 'image/png', buffer: capturaErrorPos() }),
  produccion: () => ({ nombre: 'grafica-stock-lote.png', tipo: 'image/png', buffer: capturaStock() }),
  compras: () => ({ nombre: 'detalle-orden-compra.csv', tipo: 'text/csv', buffer: csvOrden() }),
};

module.exports = { POR_MODULO, notaDiagnostico, capturaErrorPos };
