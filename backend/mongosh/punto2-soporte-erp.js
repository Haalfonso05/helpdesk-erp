// ─────────────────────────────────────────────────────────────────────────────
// PARCIAL 2 — PUNTO DOS: crea la base "soporte_erp" con el modelo de referencia
// del enunciado. Ejecutar UNA vez antes de resolver las preguntas:
//   mongosh "mongodb+srv://USUARIO:CLAVE@tallermongo.xq4p6oq.mongodb.net/" punto2-soporte-erp.js
// (o copiar y pegar todo en la pestaña Mongosh de Compass / Atlas)
// Si se vuelve a ejecutar, borra y recrea los datos (deja todo como al inicio).
// ─────────────────────────────────────────────────────────────────────────────
use('soporte_erp');
db.dropDatabase();

// Colección tickets (polimórfica): documentos 1, 2 y 3 del enunciado
db.tickets.insertMany([
  { _id: 1, tipo: 'incidente', modulo: 'Facturacion', prioridad: 'alta', estado: 'abierto', cliente_id: 101, fecha: ISODate('2026-09-02'), error: { codigo: 'FAC-500', stack: 'NullPointer...' }, etiquetas: ['sql', 'timeout'] },
  { _id: 2, tipo: 'requerimiento', modulo: 'Nomina', prioridad: 'media', estado: 'cerrado', cliente_id: 102, fecha: ISODate('2026-09-05'), descripcion_cambio: 'Agregar campo de bonificación', horas_estimadas: 16 },
  { _id: 3, tipo: 'consulta', modulo: 'Inventario', prioridad: 'baja', estado: 'abierto', cliente_id: 101, fecha: ISODate('2026-09-10'), pregunta: '¿Cómo ajusto el stock mínimo?' },
  // Datos de prueba adicionales (para que las preguntas 3 y 6 muestren resultados):
  { _id: 4, tipo: 'requerimiento', modulo: 'Inventario', prioridad: 'baja', estado: 'abierto', cliente_id: 103, fecha: ISODate('2026-09-15'), descripcion_cambio: 'Reporte de rotación de inventario', horas_estimadas: '16 horas' },
  { _id: 5, tipo: 'requerimiento', modulo: 'Facturacion', prioridad: 'alta', estado: 'en_proceso', cliente_id: 103, fecha: ISODate('2026-09-20'), descripcion_cambio: 'Factura electrónica en lote', horas_estimadas: 24 },
]);

db.base_conocimiento.insertOne({ _id: 501, titulo: 'Error de timeout al generar facturas masivas', contenido: 'Aumente el tiempo de espera de la conexión y divida el lote...', modulo: 'Facturacion', palabras_clave: ['timeout', 'lote'], votos_utiles: 42 });

db.asistencias_capacitacion.insertOne({ _id: 9001, cliente_id: 101, curso: 'Cierre contable', modulo: 'Contabilidad', fecha: ISODate('2026-08-20'), asistio: true, calificacion: 4.5 });

db.clientes.insertMany([
  { _id: 101, nombre: 'Comercial Andina SAS', membresia: { plan: 'premium', estado: 'activa', vence: ISODate('2026-12-31') }, modulos_habilitados: ['Facturacion', 'Inventario', 'Contabilidad'] },
  // Cliente adicional de prueba: activo pero SIN pagos fallidos (no debe salir en la pregunta 8)
  { _id: 102, nombre: 'Distribuidora del Norte', membresia: { plan: 'basico', estado: 'activa', vence: ISODate('2026-11-30') }, modulos_habilitados: ['Nomina'] },
]);

db.pagos.insertMany([
  { _id: 7001, cliente_id: 101, valor: 1200000, estado: 'fallido', fecha: ISODate('2026-10-01') },
  { _id: 7002, cliente_id: 102, valor: 350000, estado: 'aprobado', fecha: ISODate('2026-10-03') },
]);

print('Base soporte_erp creada:');
printjson({
  tickets: db.tickets.countDocuments(),
  base_conocimiento: db.base_conocimiento.countDocuments(),
  asistencias_capacitacion: db.asistencias_capacitacion.countDocuments(),
  clientes: db.clientes.countDocuments(),
  pagos: db.pagos.countDocuments(),
});
