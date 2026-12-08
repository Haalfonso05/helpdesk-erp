/**
 * Adjuntos de los tickets (RQF-26) guardados DENTRO de MongoDB con GridFS.
 *
 * GridFS parte cada archivo en trozos de 255 KB y usa dos colecciones:
 *   - adjuntos.files  → un documento por archivo (nombre, tamaño, fecha y "metadata")
 *   - adjuntos.chunks → los trozos binarios, con índice único { files_id: 1, n: 1 }
 *
 * Además, en el ticket se EMBEBE un resumen de cada adjunto (nombre, tipo, tamaño, quién y cuándo)
 * para listarlos sin consultar GridFS: el binario se REFERENCIA por su _id.
 */
const crypto = require('node:crypto');
const path = require('node:path');
const { GridFSBucket, ObjectId } = require('mongodb');
const { getDb } = require('../config/db');
const { HttpError } = require('../utils/errores');

const BUCKET = 'adjuntos';
const MAX_BYTES = Number(process.env.ADJUNTO_MAX_MB || 5) * 1024 * 1024;
const MAX_POR_TICKET = 10;

// Lista blanca por extensión: el tipo MIME se decide en el servidor, no se confía en el navegador
const TIPOS = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// Firmas mágicas: un .png que no empieza como PNG se rechaza (evita archivos disfrazados)
const FIRMAS = {
  '.png': [0x89, 0x50, 0x4e, 0x47],
  '.jpg': [0xff, 0xd8, 0xff],
  '.jpeg': [0xff, 0xd8, 0xff],
  '.gif': [0x47, 0x49, 0x46, 0x38],
  '.webp': [0x52, 0x49, 0x46, 0x46],
  '.pdf': [0x25, 0x50, 0x44, 0x46],
  '.zip': [0x50, 0x4b],
  '.xlsx': [0x50, 0x4b],
  '.docx': [0x50, 0x4b],
};

const bucket = () => new GridFSBucket(getDb(), { bucketName: BUCKET });

// Quita rutas y caracteres raros del nombre que manda el navegador
function limpiarNombre(nombre) {
  const base = path.basename(String(nombre || '').replace(/\\/g, '/')).normalize('NFC');
  const limpio = base.replace(/[^\p{L}\p{N} ._()-]/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 120);
  return limpio || 'archivo';
}

function validarArchivo(nombre, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new HttpError(400, 'No se recibió ningún archivo');
  if (buffer.length > MAX_BYTES) throw new HttpError(413, `El archivo supera el máximo de ${MAX_BYTES / 1024 / 1024} MB`);
  const ext = path.extname(nombre).toLowerCase();
  const tipo = TIPOS[ext];
  if (!tipo) throw new HttpError(415, `Tipo de archivo no permitido (${ext || 'sin extensión'}). Permitidos: ${Object.keys(TIPOS).join(' ')}`);
  const firma = FIRMAS[ext];
  if (firma && !firma.every((b, i) => buffer[i] === b)) throw new HttpError(415, `El contenido no corresponde a un archivo ${ext}`);
  return tipo;
}

/**
 * Sube el binario a GridFS y devuelve el resumen que se embebe en el ticket.
 * El sha256 queda en la metadata para comprobar la integridad al descargar.
 */
async function guardar({ ticket, nombre, buffer, usuario, visibilidad }) {
  const limpio = limpiarNombre(nombre);
  const tipo = validarArchivo(limpio, buffer);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const _id = new ObjectId();
  await new Promise((resolve, reject) => {
    const subida = bucket().openUploadStreamWithId(_id, limpio, {
      metadata: { ticket_id: ticket._id, codigo: ticket.codigo, usuario_id: usuario._id, tipo, visibilidad, sha256 },
    });
    subida.once('finish', resolve);
    subida.once('error', reject);
    subida.end(buffer);
  });
  return { _id, nombre: limpio, tipo, tamano: buffer.length, usuario_id: usuario._id, autor: usuario.nombre, visibilidad, fecha: new Date() };
}

const abrirDescarga = (id) => bucket().openDownloadStream(id);

async function eliminar(id) {
  try {
    await bucket().delete(id); // borra el documento de adjuntos.files y todos sus chunks
  } catch (e) {
    if (!/FileNotFound|not found/i.test(e.message)) throw e;
  }
}

module.exports = { guardar, abrirDescarga, eliminar, limpiarNombre, validarArchivo, TIPOS, MAX_BYTES, MAX_POR_TICKET, BUCKET };
