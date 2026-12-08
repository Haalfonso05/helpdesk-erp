/**
 * Saca automáticamente los pantallazos del informe (los guarda en herramientas/capturas/).
 *
 * Requisitos:
 *   1. La aplicación corriendo con los datos de demostración:
 *        npm run compilar && npm run iniciar      → http://localhost:4000
 *      (o el frontend en modo desarrollo: APP_URL=http://localhost:5173 npm run capturas)
 *   2. Google Chrome, Chromium o Microsoft Edge instalado (se usa el del equipo; no se descarga nada).
 *      Si no lo encuentra solo:  NAVEGADOR=/ruta/al/navegador npm run capturas
 *
 * Uso: npm run capturas
 * Ojo: crea un ticket nuevo de María y lo toma Laura (para mostrar el tiempo real).
 *      Para volver a los datos originales: npm --prefix backend run seed:reset
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const APP = (process.env.APP_URL || 'http://localhost:4000').replace(/\/$/, '');
const API = (process.env.API_URL || (APP.endsWith(':5173') ? 'http://localhost:4000/api' : `${APP}/api`)).replace(/\/$/, '');
const SALIDA = path.join(RAIZ, 'herramientas', 'capturas');
const DEMO = 'Demo#Helpdesk2026';

// Credenciales del administrador: las del backend/.env (o las de ejemplo)
function leerEnv() {
  const archivo = path.join(RAIZ, 'backend', '.env');
  const env = {};
  if (fs.existsSync(archivo)) {
    for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return { correo: env.ADMIN_CORREO || 'admin@helpdesk.local', clave: env.ADMIN_PASSWORD || 'Admin#Helpdesk2026' };
}

function buscarNavegador() {
  if (process.env.NAVEGADOR) return process.env.NAVEGADOR;
  const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
  const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const candidatos = [
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge', '/usr/bin/brave', '/usr/bin/brave-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    `${pf}\\Google\\Chrome\\Application\\chrome.exe`, `${pf86}\\Google\\Chrome\\Application\\chrome.exe`, `${local}\\Google\\Chrome\\Application\\chrome.exe`,
    `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`, `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`,
  ];
  return candidatos.find((c) => c && fs.existsSync(c));
}

const hechas = [];
const fallidas = [];
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function captura(pagina, nombre, opciones = {}) {
  const archivo = path.join(SALIDA, `${nombre}.png`);
  if (opciones.clip) await pagina.screenshot({ path: archivo, clip: opciones.clip });
  else if (opciones.elemento) await pagina.locator(opciones.elemento).first().screenshot({ path: archivo });
  else await pagina.screenshot({ path: archivo, fullPage: opciones.completa !== false });
  hechas.push(nombre);
  console.log(`  ✓ ${nombre}.png`);
}

// Ejecuta un paso; si falla, lo anota y sigue con los demás
async function paso(nombre, fn) {
  try {
    await fn();
  } catch (e) {
    fallidas.push(`${nombre}: ${e.message.split('\n')[0]}`);
    console.log(`  ✗ ${nombre} (${e.message.split('\n')[0]})`);
  }
}

async function entrar(pagina, correo, clave = DEMO) {
  await pagina.goto(`${APP}/`);
  await pagina.evaluate(() => localStorage.clear());
  await pagina.goto(`${APP}/`);
  await pagina.fill('input[type=email]', correo);
  await pagina.fill('input[type=password]', clave);
  await pagina.click('button:has-text("Entrar")');
  await pagina.waitForSelector('.lateral', { timeout: 15000 });
  await pagina.waitForTimeout(800);
  return pagina.evaluate(() => localStorage.getItem('hd_token'));
}

// Ojo: no se usa "networkidle" porque la conexión en vivo (SSE) nunca deja la red quieta
async function ir(pagina, ruta, espera = 1500) {
  await pagina.goto(`${APP}${ruta}`, { waitUntil: 'domcontentloaded' });
  await pagina.waitForSelector('.pagina, .acceso', { timeout: 15000 }).catch(() => {});
  await pagina.waitForFunction(() => !document.querySelector('.cargando'), null, { timeout: 10000 }).catch(() => {});
  await pagina.waitForTimeout(espera);
}

async function apiGet(token, ruta) {
  const r = await fetch(`${API}${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`GET ${ruta} → ${r.status}`);
  return r.json();
}

async function main() {
  const exe = buscarNavegador();
  if (!exe) {
    console.error('No se encontró Chrome, Chromium ni Edge. Indique la ruta: NAVEGADOR=/ruta/al/navegador npm run capturas');
    process.exit(1);
  }
  try {
    await fetch(`${API}/meta`);
  } catch {
    console.error(`La API no responde en ${API}. Arranque primero la aplicación (npm run iniciar).`);
    process.exit(1);
  }
  fs.mkdirSync(SALIDA, { recursive: true });
  console.log(`Navegador: ${exe}\nAplicación: ${APP}\nGuardando en: ${SALIDA}\n`);

  const navegador = await chromium.launch({ executablePath: exe, headless: true });
  const nuevoContexto = () => navegador.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, locale: 'es-CO', colorScheme: 'light' });

  // ───────────── Administrador ─────────────
  const ctxAdmin = await nuevoContexto();
  const admin = await ctxAdmin.newPage();
  const { correo, clave } = leerEnv();
  let tokenAdmin;

  await paso('inicio de sesión', async () => {
    await ir(admin, '/', 1200);
    await admin.evaluate(() => localStorage.clear());
    await ir(admin, '/', 1200);
    // Se abre la lista de cuentas de demostración y se recorta alrededor de la tarjeta
    await admin.click('summary:has-text("Cuentas de demostración")').catch(() => {});
    await admin.waitForTimeout(400);
    const a = await admin.locator('.acceso-tiquete').boundingBox();
    const b = (await admin.locator('.demo').boundingBox()) || a;
    const margen = 48;
    const clip = { x: Math.max(0, Math.min(a.x, b.x) - margen), y: Math.max(0, a.y - margen), width: Math.max(a.width, b.width) + 2 * margen, height: b.y + b.height - a.y + 2 * margen };
    await captura(admin, '01-inicio-de-sesion', { clip });
  });
  await paso('panel del administrador', async () => {
    tokenAdmin = await entrar(admin, correo, clave);
    await ir(admin, '/', 2500);
    await captura(admin, '02-panel-administrador');
  });
  await paso('lista de tickets', async () => {
    await ir(admin, '/tickets', 2000);
    await captura(admin, '03-lista-de-tickets', { completa: false });
  });
  await paso('detalle de ticket con adjuntos', async () => {
    // Un ticket de Caja/POS de la demo trae una captura PNG guardada en GridFS
    const lista = await apiGet(tokenAdmin, '/tickets?limite=100&modulo=pos&orden=-fecha_actualizacion');
    let elegido = null;
    for (const t of lista.datos) {
      const d = await apiGet(tokenAdmin, `/tickets/${t._id}`);
      if (d.adjuntos?.some((a) => a.tipo.startsWith('image/')) && d.responsable_id) { elegido = d; break; }
    }
    if (!elegido) throw new Error('no hay tickets con imagen adjunta (¿corrió npm run seed:demo?)');
    await ir(admin, `/tickets/${elegido._id}`, 2500);
    await captura(admin, '04-detalle-ticket-con-adjuntos');
    await admin.locator('.adj-miniatura').first().click();
    await admin.waitForTimeout(800);
    await captura(admin, '05-visor-de-imagen-adjunta', { completa: false });
    await admin.keyboard.press('Escape');
  });
  await paso('reportes', async () => {
    await ir(admin, '/reportes', 3500);
    await captura(admin, '06-reportes-con-graficas');
    await admin.locator('.reporte button:has-text("Ver pipeline")').first().click();
    await admin.waitForTimeout(600);
    await captura(admin, '07-pipeline-de-agregacion', { elemento: '.reporte' });
  });
  await paso('índices y explain', async () => {
    await ir(admin, '/indices', 2000);
    const botones = admin.locator('button:has-text("Ejecutar explain")');
    for (let i = 0; i < await botones.count(); i++) {
      await botones.nth(i).click();
      await admin.waitForTimeout(700);
    }
    await captura(admin, '08-indices-y-explain');
  });
  await paso('bitácora', async () => {
    await ir(admin, '/bitacora', 2000);
    await captura(admin, '09-bitacora', { completa: false });
  });
  await paso('clientes', async () => {
    await ir(admin, '/clientes', 2000);
    await captura(admin, '10-clientes-y-membresias', { completa: false });
    await admin.click('text=Comercial Andina SAS');
    await admin.waitForTimeout(2000);
    await captura(admin, '11-detalle-cliente-y-pagos');
  });
  await paso('usuarios', async () => {
    await ir(admin, '/usuarios', 2000);
    await captura(admin, '12-usuarios-y-roles', { completa: false });
  });
  await paso('base de conocimientos', async () => {
    await ir(admin, '/conocimiento', 1200);
    await admin.fill('input[type=search]', 'la factura sale rechazada');
    await admin.waitForTimeout(2000);
    await captura(admin, '13-busqueda-base-de-conocimientos', { completa: false });
  });
  await paso('documentación de la API', async () => {
    await admin.goto(`${API}/docs`);
    await admin.waitForTimeout(2500);
    await captura(admin, '14-documentacion-swagger', { completa: false });
  });

  // ───────────── Soporte (Laura) esperando en la cola ─────────────
  const ctxLaura = await nuevoContexto();
  const laura = await ctxLaura.newPage();
  await paso('Laura en la cola', async () => {
    await entrar(laura, 'laura.soporte@helpdesk.local');
    await ir(laura, '/tickets', 1500);
    await laura.click('button:has-text("Cola sin asignar")');
    await laura.waitForTimeout(1500);
  });

  // ───────────── Cliente (María) crea un ticket con adjunto ─────────────
  const ctxMaria = await nuevoContexto();
  const maria = await ctxMaria.newPage();
  let ticketNuevo = null;
  await paso('panel del cliente', async () => {
    await entrar(maria, 'maria@comercialandina.co');
    await ir(maria, '/', 2000);
    await captura(maria, '15-panel-cliente', { completa: false });
  });
  await paso('formulario dinámico con adjunto', async () => {
    const { capturaErrorPos } = require(path.join(RAIZ, 'backend', 'src', 'db', 'archivosDemo.js'));
    const imagen = path.join(os.tmpdir(), 'captura-error-checkout.png');
    fs.writeFileSync(imagen, capturaErrorPos());
    await ir(maria, '/tickets/nuevo', 1500);
    const campo = (etiqueta) => maria.locator('label.campo', { hasText: etiqueta });
    await campo('Módulo afectado').locator('select').selectOption('ventas_online');
    await maria.fill('input[placeholder^="Ej.: La factura"]', 'El pago con tarjeta queda pendiente en la tienda en línea');
    await maria.fill('textarea[placeholder^="¿Qué pasó"]', 'Desde esta mañana los pagos con tarjeta quedan en estado pendiente y el cliente ve un error 502 al finalizar la compra.');
    await campo('Severidad').locator('select').selectOption('alta');
    await maria.fill('input[type=url]', 'https://tienda.comercialandina.co/checkout');
    await maria.locator('.detalle-modulo input').first().fill('WOMPI-77812');
    await maria.selectOption('.detalle-modulo select', 'Chrome');
    await maria.locator('input[type=file]').setInputFiles(imagen);
    await maria.waitForTimeout(1500);
    await captura(maria, '16-formulario-dinamico-con-adjunto');
    await maria.click('button:has-text("Crear ticket")');
    await maria.waitForURL(/\/tickets\/[0-9a-f]{24}$/, { timeout: 15000 });
    await maria.waitForTimeout(2500);
    ticketNuevo = maria.url().split('/').pop();
    await captura(maria, '17-ticket-creado-con-adjunto');
  });

  // ───────────── Tiempo real (Change Streams) ─────────────
  await paso('tiempo real: Laura recibe el ticket nuevo', async () => {
    await laura.waitForSelector('.aviso-vivo', { timeout: 8000 });
    await laura.waitForTimeout(1200);
    await captura(laura, '18-tiempo-real-nuevo-ticket-en-la-cola', { completa: false });
  });
  await paso('tiempo real: María ve que Laura tomó su ticket', async () => {
    if (!ticketNuevo) throw new Error('no se creó el ticket de María');
    await ir(laura, `/tickets/${ticketNuevo}`, 1500);
    await laura.click('button:has-text("Tomar este ticket")');
    await maria.waitForSelector('.aviso-vivo', { timeout: 8000 });
    await maria.waitForTimeout(1500);
    await captura(maria, '19-tiempo-real-cambio-de-estado', { completa: false });
  });
  await paso('vista del agente de soporte', async () => {
    await ir(laura, `/tickets/${ticketNuevo}`, 2000);
    await captura(laura, '20-ticket-desde-soporte');
  });

  // ───────────── Cliente con membresía suspendida ─────────────
  await paso('membresía suspendida', async () => {
    const ctx = await nuevoContexto();
    const natalia = await ctx.newPage();
    await entrar(natalia, 'natalia@distrinorte.co');
    await ir(natalia, '/', 1500);
    await captura(natalia, '21-membresia-suspendida', { completa: false });
    await ctx.close();
  });

  await navegador.close();
  console.log(`\nListo: ${hechas.length} capturas en ${SALIDA}`);
  if (fallidas.length) {
    console.log(`\nNo se pudieron sacar ${fallidas.length}:`);
    fallidas.forEach((f) => console.log(`  - ${f}`));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
