import { useEffect, useState } from 'react';
import { api, descargar, qs } from '../api';
import { useApp } from '../contexto';
import { Aviso, Cargando } from '../componentes/ui';
import { BarraSegmentada, BarrasApiladasH, BarrasH, Columnas } from '../componentes/graficas';
import { texto } from '../util';

const REPORTES = [
  { clave: 'modulosIncidencias', titulo: '¿Qué módulo del ERP falla más?', etiqueta: 'nombre', valor: 'total', columnas: ['nombre', 'total', 'abiertos', 'criticos'] },
  { clave: 'tiempoPorAgente', titulo: 'Tiempo medio de resolución por agente', etiqueta: 'agente', valor: 'horas_promedio', sufijo: ' h', columnas: ['agente', 'tickets', 'horas_promedio'] },
  { clave: 'tiempoPorPlan', titulo: 'Tiempo medio de resolución por plan', etiqueta: 'plan', valor: 'horas_promedio', sufijo: ' h', columnas: ['plan', 'tickets', 'horas_promedio'], global: true },
  { clave: 'cumplimientoSla', titulo: 'Cumplimiento del acuerdo de servicio por prioridad', etiqueta: 'prioridad', valor: 'porcentaje', sufijo: ' %', max: 100, columnas: ['prioridad', 'total', 'cumplidos', 'incumplidos', 'porcentaje'] },
  { clave: 'tasaReapertura', titulo: 'Tasa de reapertura', columnas: ['resueltos', 'reabiertos', 'tasa'] },
  { clave: 'efectividadArticulos', titulo: 'Efectividad de los artículos', etiqueta: 'titulo', valor: 'tickets_resueltos', columnas: ['titulo', 'tickets_resueltos', 'votos_utiles', 'votos_no_utiles', 'utilidad'], global: true },
];

// Cada reporte con la forma de gráfica que mejor cuenta su dato
function Grafica({ clave, datos }) {
  switch (clave) {
    case 'modulosIncidencias':
      return (
        <BarrasApiladasH
          series={[{ nombre: 'Abiertos', clase: 'serie-1' }, { nombre: 'Cerrados o resueltos', clase: 'serie-2' }]}
          filas={datos.map((d) => ({ etiqueta: d.nombre, partes: [d.abiertos, d.total - d.abiertos], rotulo: d.total }))}
        />
      );
    case 'tiempoPorAgente':
      return <BarrasH filas={datos.map((d) => ({ etiqueta: d.agente, valor: d.horas_promedio, detalle: `${d.tickets} tickets resueltos` }))} sufijo=" h" />;
    case 'tiempoPorPlan':
      return <Columnas titulo="Horas promedio de resolución por plan" alto={200} sufijo=" h" filas={datos.map((d) => ({ etiqueta: texto(d.plan), titulo: `Plan ${d.plan} (${d.tickets} tickets)`, valor: d.horas_promedio }))} />;
    case 'cumplimientoSla': {
      const orden = ['critica', 'alta', 'media', 'baja'];
      return (
        <BarrasApiladasH
          porcentual
          series={[{ nombre: 'Cumplidos', clase: 'serie-1' }, { nombre: 'Incumplidos', clase: 'serie-2' }]}
          filas={[...datos].sort((a, b) => orden.indexOf(a.prioridad) - orden.indexOf(b.prioridad))
            .map((d) => ({ etiqueta: `Prioridad ${texto(d.prioridad).toLowerCase()}`, partes: [d.cumplidos, d.incumplidos], rotulo: `${d.porcentaje.toLocaleString('es-CO')} %` }))}
        />
      );
    }
    case 'tasaReapertura': {
      const d = datos[0];
      return (
        <div className="pila-chica">
          <p className="cifra-sola cifra-hero"><strong>{d.tasa.toLocaleString('es-CO')} %</strong></p>
          <p className="tenue">de los tickets resueltos se reabrió ({d.reabiertos} de {d.resueltos})</p>
          <BarraSegmentada partes={[{ nombre: 'Se mantuvieron resueltos', valor: d.resueltos - d.reabiertos, clase: 'serie-1' }, { nombre: 'Reabiertos', valor: d.reabiertos, clase: 'serie-2' }]} />
        </div>
      );
    }
    case 'efectividadArticulos':
      return <BarrasH decimales={0} filas={datos.filter((d) => d.tickets_resueltos > 0).map((d) => ({ etiqueta: d.titulo, valor: d.tickets_resueltos, detalle: `${d.utilidad} % útil` }))} />;
    default:
      return null;
  }
}

function Reporte({ def, filtros }) {
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  const [verPipeline, setVerPipeline] = useState(false);

  useEffect(() => {
    setR(null);
    api(`/reportes/${def.clave}${qs(filtros)}`).then(setR).catch(setError);
  }, [def.clave, filtros]);

  return (
    <section className="bloque reporte">
      <div className="bloque-titulo">
        <h2>{def.titulo}</h2>
        <div className="botonera">
          <button className="btn btn-fantasma" onClick={() => setVerPipeline(!verPipeline)}>{verPipeline ? 'Ocultar pipeline' : 'Ver pipeline'}</button>
          <button className="btn btn-fantasma" onClick={() => descargar(`/reportes/${def.clave}${qs({ ...filtros, formato: 'csv' })}`, `${def.clave}.csv`).catch(setError)}>Exportar CSV</button>
        </div>
      </div>
      <Aviso error={error} />
      {!r ? (!error && <Cargando />) : r.datos.length === 0 ? <p className="tenue">Sin datos en este rango.</p> : (
        <>
          <Grafica clave={def.clave} datos={r.datos} />
          <details>
            <summary>Ver tabla</summary>
            <div className="tabla-envoltura">
              <table className="tabla">
                <thead><tr>{def.columnas.map((c) => <th key={c}>{texto(c)}</th>)}</tr></thead>
                <tbody>{r.datos.map((d, i) => <tr key={i}>{def.columnas.map((c) => <td key={c}>{typeof d[c] === 'number' ? d[c] : texto(d[c])}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
      {verPipeline && r && (
        <pre className="pipeline">{`db.${r.coleccion}.aggregate(${JSON.stringify(r.pipeline, null, 2)})`}</pre>
      )}
    </section>
  );
}

export default function Reportes() {
  const { tiene } = useApp();
  const global = tiene('administrador', 'auditor');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [filtros, setFiltros] = useState({});

  return (
    <div className="pagina">
      <header className="cabecera">
        <h1>Reportes</h1>
        <p className="tenue">{global ? 'Calculados dentro de MongoDB con el Framework de Agregación.' : 'Sus propios indicadores de carga y tiempos de respuesta.'}</p>
      </header>
      <form className="filtros" onSubmit={(e) => { e.preventDefault(); setFiltros({ desde, hasta }); }}>
        <label className="campo-linea">Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="campo-linea">Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <button className="btn btn-sec">Aplicar fechas</button>
      </form>
      <div className="rejilla-reportes">
        {REPORTES.filter((r) => global || !r.global).map((r) => <Reporte key={r.clave} def={r} filtros={filtros} />)}
      </div>
    </div>
  );
}
