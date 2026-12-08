// Conexión en vivo con el backend (Server-Sent Events alimentados por Change Streams de MongoDB).
// Se usa fetch y no EventSource porque EventSource no permite enviar el encabezado Authorization.
import { useEffect, useRef } from 'react';
import { BASE, sesion } from './api';

const oyentes = new Set();
const oyentesEstado = new Set();
let control = null;
let reintento = null;
let estadoActual = 'desconectado';

function cambiarEstado(e) {
  estadoActual = e;
  oyentesEstado.forEach((fn) => fn(e));
}

function procesarBloque(bloque) {
  const tipo = bloque.match(/^event: (.+)$/m)?.[1];
  const datos = bloque.match(/^data: (.+)$/m)?.[1];
  if (!tipo || !datos) return;
  let d;
  try { d = JSON.parse(datos); } catch { return; }
  if (tipo === 'estado') return cambiarEstado(d.disponible ? 'conectado' : 'no_disponible');
  oyentes.forEach((fn) => fn({ tipo, ...d }));
}

export async function conectar() {
  desconectar();
  if (!sesion.token) return;
  const miControl = new AbortController();
  control = miControl;
  cambiarEstado('conectando');
  try {
    const h = { Authorization: `Bearer ${sesion.token}` };
    if (sesion.contexto) h['X-Contexto'] = sesion.contexto;
    const r = await fetch(`${BASE}/eventos`, { headers: h, signal: miControl.signal });
    if (r.status === 401) {
      // La sesión ya no es válida: no se insiste, el resto de la app pedirá iniciar sesión
      control = null;
      cambiarEstado('desconectado');
      window.dispatchEvent(new Event('sesion-expirada'));
      return;
    }
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    const lector = r.body.getReader();
    const dec = new TextDecoder();
    let resto = '';
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      resto += dec.decode(value, { stream: true });
      const bloques = resto.split('\n\n');
      resto = bloques.pop();
      bloques.forEach(procesarBloque);
    }
  } catch {
    if (miControl.signal.aborted) return; // se cerró a propósito
  }
  if (control !== miControl) return;
  // Se cayó la conexión: se reintenta en 5 s mientras haya sesión
  cambiarEstado('reconectando');
  reintento = setTimeout(conectar, 5000);
}

export function desconectar() {
  clearTimeout(reintento);
  control?.abort();
  control = null;
  cambiarEstado('desconectado');
}

// Hook: ejecuta "fn" con cada evento en vivo (la función más reciente, sin reconectar)
export function useEventos(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const oyente = (ev) => ref.current(ev);
    oyentes.add(oyente);
    return () => oyentes.delete(oyente);
  }, []);
}

export function escucharEstado(fn) {
  oyentesEstado.add(fn);
  fn(estadoActual);
  return () => oyentesEstado.delete(fn);
}

// Agrupa varias señales seguidas en una sola recarga (p. ej. 3 cambios en 1 segundo → 1 petición)
export function useRecargaEnVivo(recargar, debeRecargar = () => true, ms = 700) {
  const t = useRef(null);
  useEffect(() => () => clearTimeout(t.current), []);
  useEventos((ev) => {
    if (!debeRecargar(ev)) return;
    clearTimeout(t.current);
    t.current = setTimeout(recargar, ms);
  });
}
