/**
 * GET /api/eventos → Server-Sent Events con los cambios en vivo (alimentados por Change Streams).
 * La conexión queda abierta; el navegador recibe un evento cada vez que cambia algo que puede ver.
 */
const { Router } = require('express');
const { col } = require('../config/db');
const { asyncHandler } = require('../utils/errores');
const { agregarConexion, estadoTiempoReal } = require('../services/tiempoReal');

const router = Router();

router.get('/estado', (_req, res) => res.json(estadoTiempoReal()));

router.get('/', asyncHandler(async (req, res) => {
  const u = req.usuario;
  const cliente = u.cliente_id ? await col('clientes').findOne({ _id: u.cliente_id }, { projection: { contacto_principal_id: 1 } }) : null;
  const perfil = {
    uid: String(u._id),
    roles: req.roles,
    especialidades: u.especialidades || [],
    clienteId: u.cliente_id ? String(u.cliente_id) : null,
    principal: !!cliente && String(cliente.contacto_principal_id) === String(u._id),
  };

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // que un proxy (nginx) no acumule los eventos
  });
  res.write('retry: 5000\n\n');
  const quitar = agregarConexion(res, perfil);
  // Comentario SSE cada 25 s para que ningún proxy cierre la conexión por inactividad
  const latido = setInterval(() => res.write(': latido\n\n'), 25000);
  req.on('close', () => {
    clearInterval(latido);
    quitar();
  });
}));

module.exports = router;
