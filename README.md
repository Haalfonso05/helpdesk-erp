# Mesa de Ayuda — Sistema Inteligente de Soporte y Éxito del Cliente (ERP/POS)

Proyecto de aula de **Gestión de Base de Datos (UFPSO)**. Es full-stack:

- **MongoDB** (Atlas o local): modelo híbrido (embebido + referenciado), tickets polimórficos validados con `$jsonSchema` + `oneOf`, índices compuestos, de texto (español), parciales y TTL, reportes con el Framework de Agregación, transacciones multidocumento, **archivos adjuntos en GridFS** y **tiempo real con Change Streams**.
- **Backend (`/backend`)**: API REST con Node.js + Express + driver oficial de MongoDB, JWT con multi-rol, matriz de permisos, bitácora de auditoría y un flujo de eventos en vivo (Server-Sent Events).
- **Frontend (`/frontend`)**: React + Vite, con formularios dinámicos según el módulo del ERP, búsqueda en vivo en la base de conocimientos, gráficas y avisos en tiempo real.

### Novedades de la versión final (2.0)

| Mejora | Qué hace | Tecnología de MongoDB |
|---|---|---|
| Archivos adjuntos | El cliente y el soporte suben capturas, PDF, logs, CSV, Excel, Word o ZIP a cada ticket (máx. 5 MB y 10 por ticket). Soporte puede subir adjuntos internos que el cliente no ve. Las imágenes se previsualizan. | **GridFS** (`adjuntos.files` + `adjuntos.chunks`), resumen embebido en el ticket y validado con `$jsonSchema` |
| Tiempo real | Cuando alguien crea, toma, comenta o adjunta en un ticket, los demás lo ven al instante (aviso flotante y la pantalla se actualiza sola). La bitácora también se actualiza en vivo. | **Change Streams** sobre `tickets`, `clientes`, `usuarios` y `bitacora`, con `fullDocument: 'updateLookup'` y token de reanudación |
| Gráficas | Panel de inicio y reportes con barras, columnas y barras segmentadas, con el dato exacto al pasar el mouse. | Pipelines de agregación (`$group`, `$facet`, `$lookup`…) |
| Correr sin Atlas | `docker compose up` levanta MongoDB local como replica set y la aplicación completa en http://localhost:4000. También funciona con MongoDB Community instalado en el equipo. | Replica set de un nodo (`rs0`) |
| Un solo puerto | Con el frontend compilado, la misma API lo sirve: basta abrir http://localhost:4000. | — |

Requisitos implementados: documento **RQF_Sistema_Soporte_ERP_v2** (roles Cliente, Soporte, Administrador y Auditor).

---

## 1. Requisitos previos

- Node.js 18 o superior (`node -v`)
- Una de estas tres opciones de base de datos (todas funcionan como *replica set*, que es lo que exigen las transacciones y los Change Streams):
  - **MongoDB Atlas** (el clúster gratuito M0 sirve) → sección 2.
  - **Docker** → sección 2B (no hace falta instalar nada más).
  - **MongoDB Community Server** instalado en el equipo → sección 2C.

### Forma rápida (cuando ya está configurado el `.env`)

```bash
npm run instalar      # dependencias de la raíz, el backend y el frontend
npm run compilar      # compila el frontend (queda en frontend/dist)
npm run preparar-bd   # validadores, índices y datos de demostración
npm run iniciar       # todo en http://localhost:4000
```

## 2. Preparar Atlas

1. En Atlas cree un clúster gratuito (o use el del taller).
2. **Database Access** → cree un usuario de base de datos con contraseña.
3. **Network Access** → *Add Current IP Address* (hágalo también el día de la sustentación si cambia de red).
4. **Connect → Drivers** → copie la cadena `mongodb+srv://...`.

## 2B. Sin Atlas: con Docker (lo más fácil)

```bash
docker compose up --build
```

Antes, detenga `npm run iniciar` si lo tiene corriendo (usa el mismo puerto 4000). Abra **http://localhost:4000**. La primera vez descarga las imágenes, crea el replica set `rs0`, los validadores, los índices y los datos de demostración. Los datos quedan en el volumen `datos-mongo` (para empezar de cero: `docker compose down -v`).

Para la sustentación con mongosh desde el equipo:

```bash
mongosh "mongodb://localhost:27018/helpdesk_erp?directConnection=true"
```

MongoDB de Docker se publica en el puerto **27018** para no chocar con un MongoDB que ya esté instalado en el equipo (que usa el 27017).

## 2C. Sin Atlas: con MongoDB instalado en el equipo

1. Instale **MongoDB Community Server** 7 u 8 y **mongosh**.
2. Arránquelo como replica set de un nodo:
   - **Windows**: abra `C:\Program Files\MongoDB\Server\<versión>\bin\mongod.cfg`, agregue al final
     ```yaml
     replication:
       replSetName: rs0
     ```
     y reinicie el servicio *MongoDB Server* (Servicios de Windows).
   - **Linux / macOS**: `mongod --replSet rs0 --dbpath ~/datos-mongo` (cree antes la carpeta).
3. Solo la primera vez: `mongosh --eval "rs.initiate()"`
4. En `backend/.env` use: `MONGO_URI="mongodb://localhost:27017/?replicaSet=rs0"`

Luego siga con la sección 3.

## 3. Backend

```bash
cd backend
npm install
cp .env.example .env        # en Windows: copy .env.example .env
```

Edite `.env`:

- `MONGO_URI`: la cadena de Atlas, **entre comillas**, con su usuario y contraseña.
- `JWT_SECRET`: cualquier cadena larga.
- `ADMIN_*`: datos del administrador inicial. Los valores que tengan `#` deben ir entre comillas.

```bash
npm run db:setup     # crea las colecciones con sus validadores $jsonSchema y todos los índices
npm run seed:demo    # admin inicial + datos de demostración (4 empresas, 12 usuarios, 90 tickets, 13 artículos, adjuntos en GridFS)
npm run dev          # API en http://localhost:4000/api
```

Con la API corriendo, la **documentación interactiva** (Swagger, como el `/docs` de FastAPI) está en **http://localhost:4000/api/docs**. Primero haga login en `POST /auth/login`, copie el `token` y péguelo en **Authorize**.

Otros comandos útiles:

- `npm run seed`: solo crea el administrador inicial. Es idempotente (RQF-04).
- `npm run seed:reset`: borra los datos, pero no los validadores ni los índices, y vuelve a sembrar la demo.
- `npm run seed:adjuntos`: si la base ya tenía la demo de la versión anterior, le agrega los adjuntos de ejemplo en GridFS sin borrar nada.
- `npm test`: 24 pruebas (21 de integración contra MongoDB y 3 unitarias del tiempo real). Usan la base `helpdesk_erp_test`.

## 4. Frontend

```bash
cd frontend
npm install
cp .env.example .env        # VITE_API_URL=http://localhost:4000/api
npm run dev                 # http://localhost:5173 (modo desarrollo)
```

O compílelo (`npm run build`) y la API lo sirve en **http://localhost:4000**, sin necesidad de `npm run dev`.

## 4B. Pantallazos automáticos para el informe

Con la aplicación corriendo y los datos de demostración recién cargados:

```bash
npm install          # en la raíz: instala playwright-core (usa el Chrome/Edge del equipo, no descarga navegadores)
npm run capturas     # guarda 21 pantallazos en herramientas/capturas/
```

El script inicia sesión con cada rol, recorre las pantallas, crea un ticket con adjunto como María y demuestra el tiempo real con Laura. Si no encuentra el navegador: `NAVEGADOR=/ruta/al/chrome npm run capturas`.

## 5. Usuarios de demostración

Todos usan la contraseña `Demo#Helpdesk2026`, excepto el administrador, que usa la del `.env` (por defecto `Admin#Helpdesk2026`). En la pantalla de inicio de sesión, el desplegable **Cuentas de demostración** llena el formulario con un clic.

| Rol | Correo | Para mostrar |
|---|---|---|
| Administrador | admin@helpdesk.local | Todo: usuarios, membresías, pagos con transacción, reportes, índices y explain |
| Soporte | laura.soporte@helpdesk.local | Cola por especialidad (Ventas Online y POS), tomar tickets, notas internas |
| Soporte + Auditor | sofia.soporte@helpdesk.local | Multi-rol; el interruptor "Actuar como auditor" deja todo en solo lectura |
| Auditor | diego.auditor@helpdesk.local | Lectura total, bitácora y exportaciones |
| Cliente (contacto principal, premium) | maria@comercialandina.co | Ve todos los tickets de su empresa y crea tickets con formulario dinámico |
| Cliente con membresía suspendida | natalia@distrinorte.co | No puede crear tickets ni consultar la base de conocimientos (RQF-22) |
| Cliente en periodo de gracia | esteban@textilesocana.co | Aún tiene servicio |
| Cliente sin verificar | valentina@laespiga.co | Inicia sesión pero no crea tickets (RQF-16) |

## 6. Estructura

```
backend/
  src/config/catalogo.js     Módulos del ERP y campos de cada tipo de ticket (fuente única del polimorfismo)
  src/config/permisos.js     Anexo A: matriz de permisos por rol
  src/db/esquemas.js         Validadores $jsonSchema (tickets con oneOf por módulo)
  src/db/indices.js          Índices (Anexo B)
  src/db/setup.js            Crea colecciones, validadores e índices (idempotente)
  src/db/seed.js             Admin inicial + datos de demo
  src/middlewares/auth.js    JWT, invalidación de sesiones, permisos, solo lectura del auditor
  src/routes/                auth, usuarios, clientes (membresías y pagos), tickets, articulos, reportes, bitacora, admin
  src/services/membresias.js Transacciones multidocumento (pago + membresía + bitácora)
  src/services/adjuntos.js   GridFS: validación de tipo/tamaño/firma, subida, descarga en streaming y borrado
  src/services/tiempoReal.js Change Streams → eventos SSE filtrados por la visibilidad de cada rol
  src/routes/eventos.js      GET /api/eventos (Server-Sent Events)
  src/db/archivosDemo.js     Archivos de ejemplo (PNG, log, CSV) para los adjuntos de la demo
  src/services/reportes.js   Pipelines de agregación (RQF-A6)
  src/services/tareas.js     Tareas programadas (gracia/suspensión, cierre automático, SLA, cola de correos)
  mongosh/                   Consultas listas para la sustentación y rol de solo anexado para la bitácora
  test/api.test.js           Pruebas de integración (incluye adjuntos y tiempo real)
  test/tiempoReal.test.js    Pruebas unitarias del despachador de eventos (no necesitan MongoDB)
frontend/
  src/paginas/               Inicio, Tickets, NuevoTicket (formulario dinámico), TicketDetalle, Conocimiento,
                             Clientes, Usuarios, Reportes, Bitacora, Indices (explain), Perfil, Acceso
  src/componentes/graficas.jsx  Gráficas en HTML/SVG sin librerías (barras, columnas, segmentadas)
  src/componentes/Adjuntos.jsx  Lista, previsualización, subida y borrado de adjuntos
  src/componentes/EnVivo.jsx    Indicador "En vivo" y avisos flotantes
  src/tiempoReal.js             Conexión SSE con reconexión automática
docker-compose.yml           MongoDB local (replica set rs0) + la aplicación
herramientas/capturas.mjs    Pantallazos automáticos para el informe
```

## 7. Decisiones de modelado (embeber o referenciar)

| Colección | Embebido | Referenciado | Por qué |
|---|---|---|---|
| `clientes` | `membresia` (plan, estado, módulos, fechas) | — | Es 1 a 1, siempre se lee con la empresa y no crece |
| `usuarios` | `roles[]`, `especialidades[]`, preferencias | `cliente_id` | Los roles son pocos y se leen en cada petición; una empresa tiene muchos usuarios |
| `tickets` | `detalle` (polimórfico), `historial_estados[]`, `comentarios[]`, `sla`, resumen de `adjuntos[]` | `cliente_id`, `usuario_id`, `responsable_id`, `articulo_solucion_id`, binario del adjunto (GridFS) | El historial y los comentarios se leen siempre con el ticket y crecen poco; las personas y artículos se comparten entre muchos tickets |
| `adjuntos.files` / `adjuntos.chunks` | `metadata` (ticket, usuario, tipo, sha256) | `files_id` en cada trozo | Un archivo puede superar el límite de 16 MB de un documento y no conviene inflar el ticket: GridFS lo parte en trozos de 255 KB |
| `pagos` | — | `cliente_id` | Crecen sin límite (uno por mes por cliente) |
| `bitacora` | `antes` / `despues` | `usuario_id`, `documento_id` | Solo anexado; crece sin límite |
| `articulos` | `etiquetas[]` | `autor_id`, `revisor_id` | — |

## 8. Dónde está cada requisito clave

| Requisito | Implementación |
|---|---|
| Polimorfismo (RQF-15) | `esquemas.js` genera un `oneOf` con una rama por módulo; el front pide `/api/meta` y dibuja los campos |
| Transacciones (RQF-23) | `services/membresias.js` → `session.withTransaction(...)`. En la pantalla del cliente está la opción **Simular un error** para mostrar el rollback |
| Índices (Anexo B) | `db/indices.js`. La pantalla **Índices y explain** ejecuta `.explain("executionStats")` y muestra IXSCAN o COLLSCAN |
| Búsqueda en lenguaje natural (RQF-29) | Índice de texto `busqueda_texto_es` con pesos; resultados ordenados por `textScore`; sugerencias al redactar un ticket |
| Máquina de estados (RQF-24) | `catalogo.js` → `TRANSICIONES`; `routes/tickets.js` → `transicionar()` con control de concurrencia |
| SLA (RQF-25) | La prioridad sale de la severidad y el plan; se pausa en `en_espera_cliente` |
| Roles y JWT (RQF-06/07/18/19) | `middlewares/auth.js` + `config/permisos.js`. Cambiar roles o contraseña invalida los tokens (`token_version`) |
| Seguridad (RQF-03/17) | bcrypt con costo 12, política de contraseñas, bloqueo tras 5 intentos, límite por IP, mensajes genéricos |
| Bitácora (RQF-34/35/36) | `services/bitacora.js` (solo `insertOne`), consulta con filtros y exportación CSV/JSON auditada |
| Reportes (RQF-A6) | `services/reportes.js`. En la pantalla **Reportes**, el botón **Ver pipeline** muestra el `aggregate` exacto, ahora con gráficas |
| Adjuntos (RQF-26) | `services/adjuntos.js` + `routes/tickets.js` (`POST/GET/DELETE /tickets/:id/adjuntos`). Lista blanca de extensiones, firma del archivo, 5 MB, 10 por ticket, adjuntos internos |
| Tiempo real | `services/tiempoReal.js`: un Change Stream sobre la base; cada evento se envía por SSE solo a quien puede ver el ticket (misma regla de RQF-14). Cerrar sesión corta la conexión en vivo |

### Agregaciones usadas (punto 1 del parcial)

| Etapa | Dónde se usa |
|---|---|
| `$match` | Todos los reportes (rango de fechas, tipo de ticket); detalle de ticket y de cliente |
| `$group` | Tickets por módulo, tiempo por agente y por plan, tasa de reapertura, SLA por prioridad, tablero |
| `$project` | Forma de salida de cada reporte; proyecciones en los `$lookup` |
| `$sort` | Ranking de módulos, agentes y artículos; pagos recientes |
| `$lookup` | Ticket → cliente, creador, responsable y artículo; cliente → usuarios y pagos; agente → usuarios; plan → clientes; artículos → tickets |
| Además | `$unwind`, `$facet` (tablero), `$addFields`/`$switch` (SLA), `$indexStats` |

## 9. Guion sugerido para la sustentación

**Nuevo en la versión final**

- **Adjuntos (GridFS)**: como María, crear un ticket con una captura; abrir la imagen en el visor. En mongosh: `db.adjuntos.files.find({}, { filename: 1, length: 1, "metadata.codigo": 1 })` y `db.adjuntos.chunks.countDocuments()`. Como Laura, subir un adjunto *interno* y mostrar que María no lo ve.
- **Tiempo real (Change Streams)**: abrir dos navegadores (uno normal y uno en incógnito), María en su ticket y Laura en la cola. Cuando Laura toma el ticket, a María le aparece el aviso y la pantalla cambia sola. En mongosh se puede ver el mismo mecanismo: `const cs = db.tickets.watch([], { fullDocument: 'updateLookup' }); while (!cs.isClosed()) { const e = cs.tryNext(); if (e) printjson(e) }` (y en otra ventana hacer un cambio).
- **Gráficas**: el panel de inicio del administrador y la pantalla de Reportes.

**Lo que ya estaba**


1. **Polimorfismo**: entrar como María y crear un ticket. Al cambiar el módulo, el formulario cambia. Luego, en mongosh, mostrar `db.getCollectionInfos({name:'tickets'})` y el `oneOf`.
2. **Validación**: intentar un `insertOne` inválido en mongosh (archivo `backend/mongosh/consultas-sustentacion.js`).
3. **Búsqueda**: en la Base de conocimientos escribir "la factura sale rechazada" y comentar el orden por relevancia.
4. **Flujo de soporte**: entrar como Laura, tomar el ticket, dejar una nota interna, pasarlo a "en espera" (el SLA se pausa), resolverlo y vincular un artículo. Volver como María, confirmar y calificar.
5. **Transacción**: entrar como admin, abrir *Clientes → Comercial Andina* y registrar un pago fallido. La membresía queda suspendida y María ya no puede crear tickets. Después marcar *Simular error* y mostrar que no cambió nada.
6. **Índices**: en *Índices y explain*, ejecutar todos y comparar el COLLSCAN con los IXSCAN.
7. **Reportes**: en *Reportes*, usar **Ver pipeline** y correr el mismo pipeline en mongosh.
8. **Auditoría**: entrar como Diego y revisar la *Bitácora* (cambios de rol, pagos, exportaciones).

## 10. Simplificaciones conocidas

- **Correos**: se encolan en la colección `notificaciones` (pendiente → enviada, con reintentos) y el "envío" se imprime en la consola del backend. Para enviarlos de verdad basta cambiar `enviarCorreo` en `services/notificaciones.js` por nodemailer.
- **Desarrollo**: con `MOSTRAR_TOKENS_DEV=true` los códigos de verificación y recuperación también se devuelven en la respuesta. En producción se pone en `false`.
- **Tareas programadas**: corren dentro del proceso de la API cada hora. También se pueden lanzar desde *Índices y explain → Ejecutar ahora*.
