/**
 * Pruebas unitarias del despachador de tiempo real (no necesitan MongoDB):
 * simulan eventos de Change Stream y revisan quién recibe qué por SSE.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const { puedeVerTicket, describirTicket, despachar, agregarConexion, conexiones } = require('../src/services/tiempoReal');

const ids = { maria: new ObjectId(), julian: new ObjectId(), laura: new ObjectId(), andres: new ObjectId(), empresa: new ObjectId(), otra: new ObjectId() };

// Respuesta HTTP falsa que guarda lo que se escribe
function resFalsa() {
  return { escrito: [], writableEnded: false, write(t) { this.escrito.push(t); }, end() { this.writableEnded = true; } };
}
const eventos = (res) => res.escrito.filter((e) => e.startsWith('event:')).map((e) => {
  const [l1, l2] = e.split('\n');
  return { tipo: l1.slice(7), datos: JSON.parse(l2.slice(6)) };
});

const perfiles = {
  maria: { uid: String(ids.maria), roles: ['cliente'], especialidades: [], clienteId: String(ids.empresa), principal: true },
  julian: { uid: String(ids.julian), roles: ['cliente'], especialidades: [], clienteId: String(ids.empresa), principal: false },
  laura: { uid: String(ids.laura), roles: ['soporte'], especialidades: ['ventas_online', 'pos'], clienteId: null, principal: false },
  andres: { uid: String(ids.andres), roles: ['soporte'], especialidades: ['inventarios', 'compras'], clienteId: null, principal: false },
  admin: { uid: String(new ObjectId()), roles: ['administrador'], especialidades: [], clienteId: null, principal: false },
  otra: { uid: String(new ObjectId()), roles: ['cliente'], especialidades: [], clienteId: String(ids.otra), principal: true },
};

const ticket = (extra = {}) => ({
  _id: new ObjectId(), codigo: 'TK-000101', asunto: 'Pago rechazado', estado: 'nuevo', prioridad: 'alta', modulo: 'ventas_online',
  cliente_id: ids.empresa, usuario_id: ids.maria, responsable_id: null, historial_estados: [], comentarios: [], ...extra,
});

test('visibilidad: misma regla que GET /tickets', () => {
  const t = ticket();
  assert.equal(puedeVerTicket(perfiles.maria, t), true, 'contacto principal ve toda su empresa');
  assert.equal(puedeVerTicket(perfiles.julian, t), false, 'un cliente normal solo ve los suyos');
  assert.equal(puedeVerTicket(perfiles.laura, t), true, 'cola de su especialidad');
  assert.equal(puedeVerTicket(perfiles.andres, t), false, 'no es de su especialidad');
  assert.equal(puedeVerTicket(perfiles.admin, t), true);
  assert.equal(puedeVerTicket(perfiles.otra, t), false, 'otra empresa');
  assert.equal(puedeVerTicket(perfiles.laura, ticket({ responsable_id: ids.andres })), false, 'asignado a otro agente');
  assert.equal(puedeVerTicket(perfiles.andres, ticket({ responsable_id: ids.andres })), true, 'asignado a él');
});

test('describe los cambios a partir del updateDescription', () => {
  const t = ticket({ estado: 'en_proceso', historial_estados: [{ de: 'asignado', a: 'en_proceso', usuario_id: ids.laura }] });
  const ev = describirTicket({ operationType: 'update', fullDocument: t, updateDescription: { updatedFields: { estado: 'en_proceso' } } });
  assert.equal(ev.accion, 'estado');
  assert.equal(ev.actor_id, String(ids.laura));
  assert.match(ev.texto, /en proceso/);

  const c = { _id: new ObjectId(), usuario_id: ids.laura, autor: 'Laura', texto: 'ok', visibilidad: 'interno' };
  const ev2 = describirTicket({ operationType: 'update', fullDocument: { ...t, comentarios: [c] }, updateDescription: { updatedFields: { 'comentarios.0': c } } });
  assert.equal(ev2.accion, 'comentario');
  assert.equal(ev2.interno, true);

  const a = { _id: new ObjectId(), nombre: 'log.txt', autor: 'María', usuario_id: ids.maria, visibilidad: 'publico' };
  const ev3 = describirTicket({ operationType: 'update', fullDocument: { ...t, adjuntos: [a] }, updateDescription: { updatedFields: { adjuntos: [a] } } });
  assert.equal(ev3.accion, 'adjunto');
  assert.match(ev3.texto, /log\.txt/);
});

test('despacha solo a quien puede ver y oculta lo interno al cliente', () => {
  conexiones.clear();
  const res = Object.fromEntries(Object.keys(perfiles).map((k) => [k, resFalsa()]));
  for (const [k, p] of Object.entries(perfiles)) agregarConexion(res[k], p);
  for (const r of Object.values(res)) r.escrito.length = 0; // se descarta el evento "estado" inicial

  const t = ticket();
  despachar({ ns: { coll: 'tickets' }, operationType: 'insert', fullDocument: t });
  const recibieron = Object.keys(res).filter((k) => eventos(res[k]).some((e) => e.tipo === 'ticket'));
  assert.deepEqual(recibieron.sort(), ['admin', 'laura', 'maria']);

  for (const r of Object.values(res)) r.escrito.length = 0;
  const nota = { _id: new ObjectId(), usuario_id: ids.laura, autor: 'Laura', texto: 'revisar', visibilidad: 'interno' };
  despachar({ ns: { coll: 'tickets' }, operationType: 'update', fullDocument: { ...t, comentarios: [nota] }, updateDescription: { updatedFields: { 'comentarios.0': nota } } });
  assert.equal(eventos(res.maria).length, 0, 'el cliente no se entera de notas internas');
  assert.equal(eventos(res.laura).length, 1);

  // Andrés tomó un ticket de inventarios: Laura no lo veía; otro agente de inventarios recibe "refrescar"
  for (const r of Object.values(res)) r.escrito.length = 0;
  const inv = ticket({ modulo: 'inventarios', responsable_id: ids.laura, estado: 'asignado', historial_estados: [{ usuario_id: ids.laura }] });
  despachar({ ns: { coll: 'tickets' }, operationType: 'update', fullDocument: inv, updateDescription: { updatedFields: { estado: 'asignado', responsable_id: ids.laura } } });
  assert.deepEqual(eventos(res.andres).map((e) => e.tipo), ['refrescar']);

  // Cambio de membresía: solo su empresa y administración
  for (const r of Object.values(res)) r.escrito.length = 0;
  despachar({ ns: { coll: 'clientes' }, operationType: 'update', fullDocument: { _id: ids.empresa, razon_social: 'Comercial Andina SAS' }, updateDescription: { updatedFields: { 'membresia.estado': 'suspendida' } } });
  const membresia = Object.keys(res).filter((k) => eventos(res[k]).some((e) => e.tipo === 'membresia'));
  assert.deepEqual(membresia.sort(), ['admin', 'julian', 'maria']);

  // Cerrar sesión (token_version) corta la conexión en vivo de ese usuario
  despachar({ ns: { coll: 'usuarios' }, operationType: 'update', documentKey: { _id: ids.maria }, updateDescription: { updatedFields: { token_version: 3 } } });
  assert.equal(res.maria.writableEnded, true);
  assert.equal([...conexiones].some((c) => c.uid === String(ids.maria)), false);
  conexiones.clear();
});
