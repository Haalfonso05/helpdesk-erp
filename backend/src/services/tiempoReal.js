/**
 * Tiempo real con Change Streams de MongoDB.
 *
 * Un solo Change Stream sobre la base de datos escucha los cambios de tickets, clientes,
 * usuarios y bitácora. Cada cambio se traduce a un evento corto y se envía por
 * Server-Sent Events (SSE) SOLO a las conexiones que pueden ver ese documento,
 * aplicando las mismas reglas de visibilidad de GET /api/tickets (RQF-14).
 *
 * Requisito: MongoDB como replica set (Atlas lo es). Si no, la app sigue funcionando
 * y la interfaz muestra que el tiempo real no está disponible.
 */
const { getDb } = require('../config/db');

const COLECCIONES = ['tickets', 'clientes', 'usuarios', 'bitacora'];
const MAX_CONEXIONES_POR_USUARIO = 5;
const conexiones = new Set();
let ultimoToken = null;
let reintento = null;
let estado = { disponible: false, motivo: 'El tiempo real aún no ha iniciado' };

const ultimo = (arr) => (Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null);
const str = (v) => (v == null ? null : String(v));
const tiene = (con, rol) => con.roles.includes(rol);
const veTodo = (con) => tiene(con, 'administrador') || tiene(con, 'auditor');
const veInternos = (con) => veTodo(con) || tiene(con, 'soporte');

// ───────────────────────── Visibilidad (misma regla que filtroVisibilidad) ─────────────────────────

function puedeVerTicket(con, t) {
  if (veTodo(con)) return true;
  if (tiene(con, 'soporte')) {
    if (t.responsable_id && str(t.responsable_id) === con.uid) return true;
    if (!t.responsable_id && (!con.especialidades.length || con.especialidades.includes(t.modulo))) return true;
  }
  if (tiene(con, 'cliente')) {
    if (con.principal ? str(t.cliente_id) === con.clienteId : str(t.usuario_id) === con.uid) return true;
  }
  return false;
}

// Un agente veía el ticket en la cola de su especialidad aunque ahora lo tomó otro: solo se le pide refrescar
const estabaEnSuCola = (con, t) => tiene(con, 'soporte') && (!con.especialidades.length || con.especialidades.includes(t.modulo));

// ───────────────────────── Traducción del cambio a un evento ─────────────────────────

function describirTicket(cambio) {
  const t = cambio.fullDocument;
  if (!t) return null;
  const cambios = cambio.updateDescription?.updatedFields || {};
  const campos = Object.keys(cambios);
  const toca = (p) => campos.some((c) => c === p || c.startsWith(`${p}.`));
  // En un $push el evento trae la ruta con el índice ("comentarios.3"); si el arreglo se creó, trae el arreglo
  const agregado = (p) => {
    const k = campos.find((c) => new RegExp(`^${p}\\.\\d+$`).test(c));
    if (k) return cambios[k];
    if (Array.isArray(cambios[p]) && cambios[p].length === 1) return cambios[p][0];
    return null;
  };
  const ev = { accion: 'actualizado', texto: `${t.codigo} se actualizó`, actor_id: null, interno: false, silencioso: false };

  if (cambio.operationType === 'insert') {
    Object.assign(ev, { accion: 'creado', texto: `Nuevo ticket ${t.codigo}: ${t.asunto}`, actor_id: str(t.usuario_id) });
  } else if (toca('estado')) {
    const h = ultimo(t.historial_estados);
    Object.assign(ev, { accion: 'estado', texto: `${t.codigo} pasó a «${t.estado.replace(/_/g, ' ')}»${h?.nota ? `: ${h.nota}` : ''}`, actor_id: str(h?.usuario_id) });
  } else if (toca('responsable_id')) {
    const h = ultimo(t.historial_estados);
    Object.assign(ev, { accion: 'asignado', texto: `${t.codigo}: ${h?.nota || 'cambió el responsable'}`, actor_id: str(h?.usuario_id) });
  } else if (toca('comentarios')) {
    const c = agregado('comentarios') || ultimo(t.comentarios);
    const interno = c?.visibilidad === 'interno';
    Object.assign(ev, { accion: 'comentario', interno, texto: interno ? `Nota interna de ${c.autor} en ${t.codigo}` : `${c?.autor || 'Alguien'} escribió en ${t.codigo}`, actor_id: str(c?.usuario_id) });
  } else if (toca('adjuntos')) {
    const a = agregado('adjuntos');
    if (a) Object.assign(ev, { accion: 'adjunto', interno: a.visibilidad === 'interno', texto: `${a.autor} adjuntó «${a.nombre}» en ${t.codigo}`, actor_id: str(a.usuario_id) });
    else Object.assign(ev, { accion: 'adjunto', texto: `Cambiaron los adjuntos de ${t.codigo}`, silencioso: true });
  } else if (toca('calificacion')) {
    Object.assign(ev, { accion: 'calificacion', texto: `${t.codigo} recibió ${t.calificacion?.puntaje} de 5 estrellas`, actor_id: str(t.usuario_id) });
  } else if (toca('articulo_solucion_id')) {
    Object.assign(ev, { accion: 'articulo', texto: `${t.codigo} quedó vinculado a un artículo de solución` });
  } else if (cambios['sla.notificado_incumplimiento'] === true) {
    Object.assign(ev, { accion: 'sla', texto: `${t.codigo} incumplió el acuerdo de servicio` });
  } else {
    ev.silencioso = true;
  }
  return {
    ...ev,
    ticket: {
      _id: str(t._id), codigo: t.codigo, asunto: t.asunto, estado: t.estado, prioridad: t.prioridad, modulo: t.modulo,
      cliente_id: str(t.cliente_id), usuario_id: str(t.usuario_id), responsable_id: str(t.responsable_id),
    },
  };
}

// ───────────────────────── Envío por SSE ─────────────────────────

function enviar(con, tipo, datos) {
  if (con.res.writableEnded) return;
  con.res.write(`event: ${tipo}\ndata: ${JSON.stringify({ ...datos, fecha: new Date() })}\n\n`);
}

function cerrarDeUsuario(uid) {
  for (const con of conexiones) {
    if (con.uid === uid) {
      enviar(con, 'sesion', { mensaje: 'La sesión cambió; vuelva a conectarse' });
      con.res.end();
      conexiones.delete(con);
    }
  }
}

function despachar(cambio) {
  const coleccion = cambio.ns?.coll;
  if (coleccion === 'tickets') {
    const ev = describirTicket(cambio);
    if (!ev) return;
    for (const con of conexiones) {
      if (ev.interno && !veInternos(con)) continue;
      if (puedeVerTicket(con, cambio.fullDocument)) enviar(con, 'ticket', ev);
      else if (estabaEnSuCola(con, cambio.fullDocument)) enviar(con, 'refrescar', { motivo: 'cola' });
    }
  } else if (coleccion === 'clientes') {
    const cambios = cambio.updateDescription?.updatedFields || {};
    const nuevo = cambios['membresia.estado'] || cambios.membresia?.estado;
    const c = cambio.fullDocument;
    if (!nuevo || !c) return;
    const ev = { accion: 'membresia', cliente_id: str(c._id), estado: nuevo, texto: `La membresía de ${c.razon_social} ahora está «${nuevo.replace(/_/g, ' ')}»` };
    for (const con of conexiones) {
      if (veTodo(con) || con.clienteId === ev.cliente_id) enviar(con, 'membresia', ev);
    }
  } else if (coleccion === 'usuarios') {
    // Cerrar sesión, cambiar contraseña o roles sube token_version: se corta su conexión en vivo
    const cambios = cambio.updateDescription?.updatedFields || {};
    if ('token_version' in cambios || cambios.estado === 'inactivo') cerrarDeUsuario(str(cambio.documentKey._id));
  } else if (coleccion === 'bitacora' && cambio.operationType === 'insert') {
    const b = cambio.fullDocument;
    const ev = { accion: b.accion, entidad: b.entidad, correo: b.correo, resultado: b.resultado };
    for (const con of conexiones) if (veTodo(con)) enviar(con, 'bitacora', ev);
  }
}

// ───────────────────────── Ciclo de vida del Change Stream ─────────────────────────

// Modo "base": un solo Change Stream sobre toda la base. Si el servidor no lo permite
// (algunos planes compartidos de Atlas), se pasa a "colecciones": uno por colección.
let modo = 'base';
let flujos = [];

function alCambiar(cambio) {
  ultimoToken = modo === 'base' ? cambio._id : null; // token de reanudación (solo con un único flujo)
  try { despachar(cambio); } catch (e) { console.error('Tiempo real: error al despachar', e.message); }
}

function alFallar(e) {
  const noSoportado = /not (allowed|supported)|unsupported|Unauthorized|AtlasError/i.test(e.message) || [13, 115, 8000].includes(e.code);
  cerrarFlujos();
  if (modo === 'base' && noSoportado) {
    console.warn('Tiempo real: el Change Stream sobre la base no está permitido; se usa uno por colección');
    modo = 'colecciones';
    return abrir();
  }
  console.error('Tiempo real: el Change Stream se cerró:', e.message);
  estado = { disponible: false, motivo: 'Reconectando con MongoDB…' };
  if (e.code === 286 || e.code === 280) ultimoToken = null; // el token ya no sirve (oplog rotado)
  reintento = setTimeout(abrir, 5000);
}

function cerrarFlujos() {
  flujos.forEach((f) => {
    f.removeAllListeners();
    f.on('error', () => {}); // un error tardío del flujo viejo no debe tumbar el proceso
    f.close().catch(() => {});
  });
  flujos = [];
}

function abrir() {
  const opciones = { fullDocument: 'updateLookup' };
  const tipos = { operationType: { $in: ['insert', 'update', 'replace'] } };
  // No hace falta que la contraseña viaje dentro del evento
  const sinClave = { $project: { 'fullDocument.password_hash': 0 } };
  try {
    if (modo === 'base') {
      flujos = [getDb().watch([{ $match: { 'ns.coll': { $in: COLECCIONES }, ...tipos } }, sinClave], { ...opciones, ...(ultimoToken ? { resumeAfter: ultimoToken } : {}) })];
    } else {
      flujos = COLECCIONES.map((c) => getDb().collection(c).watch([{ $match: tipos }, sinClave], opciones));
    }
  } catch (e) {
    return alFallar(e);
  }
  flujos.forEach((f) => {
    f.on('change', alCambiar);
    f.once('error', alFallar);
  });
  estado = { disponible: true };
}

async function iniciarTiempoReal(db = getDb()) {
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    estado = { disponible: false, motivo: 'MongoDB no está corriendo como replica set: los Change Streams no están disponibles' };
    console.warn(`Aviso: ${estado.motivo}`);
    return false;
  }
  abrir();
  console.log('Tiempo real activo (Change Streams sobre tickets, clientes, usuarios y bitácora)');
  return true;
}

async function detenerTiempoReal() {
  clearTimeout(reintento);
  for (const con of conexiones) con.res.end();
  conexiones.clear();
  await Promise.all(flujos.map((f) => f.close().catch(() => {})));
  flujos = [];
  ultimoToken = null;
  modo = 'base';
  estado = { disponible: false, motivo: 'Detenido' };
}

/**
 * Registra una conexión SSE. "perfil" trae lo necesario para filtrar sin volver a la base:
 * uid, roles efectivos, especialidades, cliente y si es contacto principal.
 */
function agregarConexion(res, perfil) {
  const propias = [...conexiones].filter((c) => c.uid === perfil.uid);
  if (propias.length >= MAX_CONEXIONES_POR_USUARIO) {
    propias[0].res.end();
    conexiones.delete(propias[0]);
  }
  const con = { res, ...perfil };
  conexiones.add(con);
  enviar(con, 'estado', estado);
  return () => conexiones.delete(con);
}

const estadoTiempoReal = () => ({ ...estado, conexiones: conexiones.size });

module.exports = { iniciarTiempoReal, detenerTiempoReal, agregarConexion, estadoTiempoReal, puedeVerTicket, describirTicket, despachar, conexiones };
