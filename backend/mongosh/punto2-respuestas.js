// PARCIAL 2 — PUNTO DOS: respuestas (ejecutar cada bloque en mongosh y tomar captura)
use('soporte_erp');

// Pregunta 2: tickets con subdocumento error (solo _id, modulo y error.codigo)
db.tickets.find({ error: { $exists: true } }, { _id: 1, modulo: 1, 'error.codigo': 1 });

// Pregunta 3: requerimientos con horas_estimadas >= 10 y estado distinto de cerrado
db.tickets.find({ tipo: 'requerimiento', horas_estimadas: { $gte: 10 }, estado: { $ne: 'cerrado' } });

// Pregunta 4: abiertos del cliente 101 que sean (incidente de prioridad alta) o (consulta)
db.tickets.find({
  estado: 'abierto',
  cliente_id: 101,
  $or: [{ tipo: 'incidente', prioridad: 'alta' }, { tipo: 'consulta' }],
});

// Pregunta 5: predicción
db.tickets.find({ etiquetas: 'timeout' });

// Pregunta 6: consulta original (con error) y corregida con $type
db.tickets.find({ horas_estimadas: { $exists: true } }, { horas_estimadas: 1 });
db.tickets.find({ horas_estimadas: { $type: 'number' } }, { horas_estimadas: 1 });

// Pregunta 7: $jsonSchema aplicado a la colección existente con collMod
db.runCommand({
  collMod: 'tickets',
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['tipo', 'modulo', 'estado', 'cliente_id'],
      properties: {
        tipo: { enum: ['incidente', 'requerimiento', 'consulta'] },
        modulo: { bsonType: 'string' },
        estado: { bsonType: 'string' },
        cliente_id: { bsonType: ['int', 'long', 'double'] },
      },
      anyOf: [
        { properties: { tipo: { enum: ['requerimiento', 'consulta'] } } },
        { required: ['error'], properties: { error: { bsonType: 'object', required: ['codigo'], properties: { codigo: { bsonType: 'string' } } } } },
      ],
    },
  },
  validationLevel: 'strict',
  validationAction: 'error',
});
// Prueba que debe FALLAR (incidente sin error.codigo):
db.tickets.insertOne({ _id: 10, tipo: 'incidente', modulo: 'Nomina', estado: 'abierto', cliente_id: 102 });
// Prueba que debe FUNCIONAR (consulta sin error):
db.tickets.insertOne({ _id: 11, tipo: 'consulta', modulo: 'Nomina', estado: 'abierto', cliente_id: 102, pregunta: '¿Cómo genero la nómina?' });

// Pregunta 8: clientes con membresía activa y al menos un pago fallido en octubre de 2026 ($lookup)
db.clientes.aggregate([
  { $match: { 'membresia.estado': 'activa' } },
  {
    $lookup: {
      from: 'pagos',
      localField: '_id',
      foreignField: 'cliente_id',
      as: 'pagos_fallidos',
      pipeline: [{ $match: { estado: 'fallido', fecha: { $gte: ISODate('2026-10-01'), $lt: ISODate('2026-11-01') } } }],
    },
  },
  { $match: { 'pagos_fallidos.0': { $exists: true } } },
  { $project: { nombre: 1, 'membresia.plan': 1, 'membresia.estado': 1, pagos_fallidos: { $size: '$pagos_fallidos' } } },
]);

// Pregunta 9: suspender al cliente 101 solo si está activo
db.clientes.updateOne(
  { _id: 101, 'membresia.estado': 'activa' },
  { $set: { 'membresia.estado': 'suspendida', modulos_habilitados: [] } }
);

// Pregunta 10: (la 9 vació el arreglo; se restaura para poder probar $pull)
db.clientes.updateOne({ _id: 101 }, { $set: { modulos_habilitados: ['Facturacion', 'Inventario', 'Contabilidad'] } });
db.clientes.updateOne({ _id: 101 }, { $pull: { modulos_habilitados: 'Facturacion' } });
db.clientes.findOne({ _id: 101 }, { modulos_habilitados: 1 });
// Volver a agregarlo sin duplicar:
db.clientes.updateOne({ _id: 101 }, { $addToSet: { modulos_habilitados: 'Facturacion' } });
db.clientes.updateOne({ _id: 101 }, { $addToSet: { modulos_habilitados: 'Facturacion' } }); // 2.ª vez: modifiedCount 0
db.clientes.findOne({ _id: 101 }, { modulos_habilitados: 1 });
