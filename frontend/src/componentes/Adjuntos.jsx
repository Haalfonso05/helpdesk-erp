import { useEffect, useRef, useState } from 'react';
import { api, descargar, obtenerBlob, subirArchivo } from '../api';
import { useApp } from '../contexto';
import { fechaHora } from '../util';

const dec1 = (n) => n.toLocaleString('es-CO', { maximumFractionDigits: 1 });
export const tamanoLegible = (b) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${dec1(b / 1024)} KB` : `${dec1(b / 1024 / 1024)} MB`);

const ICONO = (tipo) => (tipo.startsWith('image/') ? 'IMG' : tipo === 'application/pdf' ? 'PDF' : tipo.includes('zip') ? 'ZIP' : tipo.includes('sheet') || tipo === 'text/csv' ? 'CSV' : tipo.includes('word') ? 'DOC' : 'TXT');

// Revisa en el navegador lo mismo que revisa el backend (extensión, tamaño y cantidad)
export function revisarArchivos(archivos, meta, yaHay = 0) {
  const reglas = meta?.adjuntos || { extensiones: [], maxBytes: 5 * 1024 * 1024, maxPorTicket: 10 };
  const errores = [];
  const validos = [];
  for (const a of archivos) {
    const ext = `.${a.name.split('.').pop().toLowerCase()}`;
    if (reglas.extensiones.length && !reglas.extensiones.includes(ext)) errores.push(`${a.name}: tipo no permitido`);
    else if (a.size > reglas.maxBytes) errores.push(`${a.name}: supera ${tamanoLegible(reglas.maxBytes)}`);
    else if (yaHay + validos.length >= reglas.maxPorTicket) errores.push(`${a.name}: máximo ${reglas.maxPorTicket} adjuntos por ticket`);
    else validos.push(a);
  }
  return { validos, errores };
}

// Miniatura de una imagen protegida: se descarga con el token y se muestra como blob:
function Miniatura({ ruta, nombre, onAbrir }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u;
    let vivo = true;
    obtenerBlob(`${ruta}?ver=1`).then((b) => { u = URL.createObjectURL(b); if (vivo) setUrl(u); }).catch(() => {});
    return () => { vivo = false; if (u) URL.revokeObjectURL(u); };
  }, [ruta]);
  if (!url) return <span className="adj-icono" aria-hidden="true">IMG</span>;
  return (
    <button type="button" className="adj-miniatura" onClick={() => onAbrir(url)} aria-label={`Ver ${nombre}`}>
      <img src={url} alt={nombre} />
    </button>
  );
}

export function SelectorArchivos({ archivos, onCambio, meta, deshabilitado }) {
  const ref = useRef(null);
  const [errores, setErrores] = useState([]);
  const [sobre, setSobre] = useState(false);
  const agregar = (lista) => {
    const { validos, errores: e } = revisarArchivos([...lista], meta, archivos.length);
    setErrores(e);
    onCambio([...archivos, ...validos]);
  };
  return (
    <div className="pila-chica">
      <div
        className={`zona-archivos ${sobre ? 'sobre' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setSobre(true); }}
        onDragLeave={() => setSobre(false)}
        onDrop={(e) => { e.preventDefault(); setSobre(false); if (!deshabilitado) agregar(e.dataTransfer.files); }}
      >
        <span>Arrastre archivos aquí o</span>
        <button type="button" className="btn btn-sec" disabled={deshabilitado} onClick={() => ref.current?.click()}>Elegir archivos</button>
        <input ref={ref} type="file" multiple hidden accept={meta?.adjuntos?.extensiones?.join(',')} onChange={(e) => { agregar(e.target.files); e.target.value = ''; }} />
        <small className="tenue">Capturas, PDF, logs, CSV, Excel, Word o ZIP · máximo {tamanoLegible(meta?.adjuntos?.maxBytes || 5242880)} cada uno</small>
      </div>
      {errores.length > 0 && <div className="aviso aviso-error" role="alert"><ul>{errores.map((e) => <li key={e}>{e}</li>)}</ul></div>}
      {archivos.length > 0 && (
        <ul className="adj-pendientes">
          {archivos.map((a, i) => (
            <li key={`${a.name}-${i}`}>
              <span>{a.name} <span className="tenue">· {tamanoLegible(a.size)}</span></span>
              <button type="button" className="btn-icono" aria-label={`Quitar ${a.name}`} onClick={() => onCambio(archivos.filter((_, j) => j !== i))}>×</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Adjuntos({ t, onCambio, onError, onOk }) {
  const { meta, tiene, yo } = useApp();
  const [pendientes, setPendientes] = useState([]);
  const [interno, setInterno] = useState(false);
  const [subiendo, setSubiendo] = useState(null);
  const [vista, setVista] = useState(null);
  useEffect(() => {
    if (!vista) return undefined;
    const cerrar = (e) => { if (e.key === 'Escape') setVista(null); };
    window.addEventListener('keydown', cerrar);
    return () => window.removeEventListener('keydown', cerrar);
  }, [vista]);
  const staff = tiene('soporte', 'administrador');
  const puedeSubir = tiene('cliente', 'soporte', 'administrador') && t.estado !== 'cerrado';
  const base = `/tickets/${t._id}/adjuntos`;

  const subir = async () => {
    onError(null);
    let hechos = 0;
    try {
      for (const [i, a] of pendientes.entries()) {
        setSubiendo(`Subiendo ${i + 1} de ${pendientes.length}…`);
        await subirArchivo(`${base}${interno ? '?visibilidad=interno' : ''}`, a);
        hechos++;
      }
      setPendientes([]);
      onOk(hechos === 1 ? 'Archivo adjuntado' : `${hechos} archivos adjuntados`);
    } catch (e) {
      setPendientes(pendientes.slice(hechos));
      onError(e);
    } finally {
      setSubiendo(null);
      onCambio();
    }
  };

  const eliminar = async (a) => {
    if (!window.confirm(`¿Eliminar "${a.nombre}"? Se borra también de GridFS.`)) return;
    try {
      await api(`${base}/${a._id}`, { method: 'DELETE' });
      onOk('Adjunto eliminado');
      onCambio();
    } catch (e) { onError(e); }
  };

  return (
    <section className="bloque">
      <div className="bloque-titulo">
        <h2>Archivos adjuntos</h2>
        <span className="tenue">{t.adjuntos.length} de {meta?.adjuntos?.maxPorTicket || 10} · guardados en GridFS</span>
      </div>
      {t.adjuntos.length === 0 ? <p className="tenue">Este ticket no tiene archivos.</p> : (
        <ul className="adjuntos">
          {t.adjuntos.map((a) => (
            <li key={a._id} className={a.visibilidad === 'interno' ? 'interno' : ''}>
              {a.tipo.startsWith('image/') ? <Miniatura ruta={`${base}/${a._id}`} nombre={a.nombre} onAbrir={(url) => setVista({ url, nombre: a.nombre })} /> : <span className="adj-icono" aria-hidden="true">{ICONO(a.tipo)}</span>}
              <div className="adj-datos">
                <button type="button" className="adj-nombre" onClick={() => descargar(`${base}/${a._id}`, a.nombre).catch(onError)}>{a.nombre}</button>
                <span className="tenue">{tamanoLegible(a.tamano)} · {a.autor} · {fechaHora(a.fecha)}</span>
              </div>
              {a.visibilidad === 'interno' && <span className="chip">Interno</span>}
              {puedeSubir && (String(a.usuario_id) === String(yo.usuario._id) || tiene('administrador')) && (
                <button type="button" className="btn-icono" title="Eliminar" aria-label={`Eliminar ${a.nombre}`} onClick={() => eliminar(a)}>×</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {puedeSubir && t.adjuntos.length < (meta?.adjuntos?.maxPorTicket || 10) && (
        <div className="pila-chica adj-subir">
          <SelectorArchivos archivos={pendientes} onCambio={setPendientes} meta={meta} deshabilitado={!!subiendo} />
          {pendientes.length > 0 && (
            <div className="fila-acciones">
              {staff && (
                <label className="campo-linea"><input type="checkbox" checked={interno} onChange={(e) => setInterno(e.target.checked)} /> Solo para el equipo (interno)</label>
              )}
              <button type="button" className="btn" disabled={!!subiendo} onClick={subir}>{subiendo || `Adjuntar ${pendientes.length} archivo(s)`}</button>
            </div>
          )}
        </div>
      )}
      {vista && (
        <div className="visor" role="dialog" aria-modal="true" aria-label={vista.nombre} onClick={() => setVista(null)}>
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={vista.url} alt={vista.nombre} />
            <figcaption>{vista.nombre} <button type="button" className="btn btn-sec" onClick={() => setVista(null)}>Cerrar</button></figcaption>
          </figure>
        </div>
      )}
    </section>
  );
}
