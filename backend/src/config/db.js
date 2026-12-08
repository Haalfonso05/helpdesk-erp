const dns = require('node:dns');
const { MongoClient } = require('mongodb');

// Algunas redes (routers caseros) no resuelven los registros SRV de "mongodb+srv://" y sale
// "querySrv ENOTFOUND". Con MONGO_DNS=1.1.1.1,8.8.8.8 en el .env se usan otros servidores DNS.
if (process.env.MONGO_DNS) dns.setServers(process.env.MONGO_DNS.split(',').map((s) => s.trim()).filter(Boolean));

let client;
let db;

async function conectarDB(uri = process.env.MONGO_URI, nombre = process.env.MONGO_DB || 'helpdesk_erp') {
  if (db) return db;
  client = new MongoClient(uri);
  await client.connect();
  db = client.db(nombre);
  console.log(`Conectado a MongoDB: ${db.databaseName}`);
  return db;
}

function getDb() {
  if (!db) throw new Error('La base de datos no está conectada');
  return db;
}

function getClient() {
  if (!client) throw new Error('La base de datos no está conectada');
  return client;
}

async function cerrarDB() {
  if (client) await client.close();
  client = undefined;
  db = undefined;
}

// Atajo: col('tickets') → colección
const col = (nombre) => getDb().collection(nombre);

module.exports = { conectarDB, getDb, getClient, cerrarDB, col };
