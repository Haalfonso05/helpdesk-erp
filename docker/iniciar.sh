#!/bin/sh
# Arranque del contenedor: validadores e índices, datos de demo (solo si la base está vacía) y la API
set -e
cd /app/backend
node src/db/setup.js
node src/db/seed.js --demo
exec node src/server.js
