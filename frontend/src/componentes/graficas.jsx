// Gráficas hechas a mano (HTML + SVG, sin librerías). Reglas que siguen:
//  - Marcas delgadas (≤ 24 px), extremo de dato redondeado 4 px y base recta.
//  - Una sola serie usa el color de acento; dos series usan el par azul/naranja (validado para daltonismo).
//  - Leyenda cuando hay 2 o más series; el texto nunca va en el color de la serie.
//  - Cada marca muestra un globo con el dato exacto al pasar el mouse o enfocarla con el teclado.
import { useEffect, useRef, useState } from 'react';

const numero = (n, dec = 0) => (typeof n === 'number' ? n.toLocaleString('es-CO', { maximumFractionDigits: dec }) : n);

// Globo de ayuda compartido: se posiciona dentro del contenedor de la gráfica
function useGlobo() {
  const ref = useRef(null);
  const [globo, setGlobo] = useState(null);
  const mostrar = (e, contenido) => {
    const caja = ref.current?.getBoundingClientRect();
    if (!caja) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX ? e.clientX - caja.left : r.left + r.width / 2 - caja.left;
    const y = e.clientY ? e.clientY - caja.top : r.top - caja.top;
    setGlobo({ x: Math.min(Math.max(x, 60), caja.width - 60), y, contenido });
  };
  const props = (contenido) => ({
    tabIndex: 0,
    onMouseMove: (e) => mostrar(e, contenido),
    onMouseLeave: () => setGlobo(null),
    onFocus: (e) => mostrar(e, contenido),
    onBlur: () => setGlobo(null),
    'aria-label': typeof contenido === 'string' ? contenido : undefined,
  });
  const nodo = globo && (
    <div className="globo" style={{ left: globo.x, top: globo.y }} role="tooltip">{globo.contenido}</div>
  );
  return { ref, props, nodo };
}

export function Leyenda({ series }) {
  return (
    <ul className="leyenda">
      {series.map((s) => <li key={s.nombre}><i className={`muestra ${s.clase}`} aria-hidden="true" />{s.nombre}</li>)}
    </ul>
  );
}

/**
 * Barras horizontales de una serie (magnitud por categoría, ya ordenadas por quien llama).
 * filas: [{ etiqueta, valor, detalle? }]
 */
export function BarrasH({ filas, sufijo = '', max, decimales = 1 }) {
  const { ref, props, nodo } = useGlobo();
  const tope = max || Math.max(1, ...filas.map((f) => f.valor || 0));
  return (
    <div className="grafica barras-h" ref={ref}>
      {filas.map((f) => {
        const texto = `${f.etiqueta}: ${numero(f.valor, decimales)}${sufijo}${f.detalle ? ` · ${f.detalle}` : ''}`;
        return (
          <div className="bh-fila" key={f.etiqueta}>
            <span className="bh-etq" title={f.etiqueta}>{f.etiqueta}</span>
            <span className="bh-pista">
              <span className="bh-barra serie-acento" style={{ width: `${Math.max(0.5, ((f.valor || 0) / tope) * 100)}%` }} {...props(texto)} />
            </span>
            <span className="bh-val">{numero(f.valor, decimales)}{sufijo}</span>
          </div>
        );
      })}
      {nodo}
    </div>
  );
}

/**
 * Barras horizontales apiladas (dos o más partes de un total por fila).
 * filas: [{ etiqueta, partes: [n1, n2], rotulo }]   series: [{ nombre, clase }]
 * porcentual: cada fila ocupa el 100 % (compara proporciones, no tamaños)
 */
export function BarrasApiladasH({ filas, series, porcentual = false }) {
  const { ref, props, nodo } = useGlobo();
  const suma = (f) => f.partes.reduce((a, b) => a + b, 0);
  const tope = Math.max(1, ...filas.map(suma));
  return (
    <div className="grafica" ref={ref}>
      <Leyenda series={series} />
      <div className="barras-h">
        {filas.map((f) => {
          const total = suma(f);
          const ancho = porcentual ? 100 : Math.max(1, (total / tope) * 100);
          return (
            <div className="bh-fila" key={f.etiqueta}>
              <span className="bh-etq" title={f.etiqueta}>{f.etiqueta}</span>
              <span className="bh-pista">
                <span className="bh-apilada" style={{ width: `${ancho}%` }}>
                  {f.partes.map((p, i) => p > 0 && (
                    <span
                      key={series[i].nombre}
                      className={`bh-seg ${series[i].clase}`}
                      style={{ flexGrow: p }}
                      {...props(`${f.etiqueta} · ${series[i].nombre}: ${numero(p)} de ${numero(total)} (${numero((p / total) * 100, 1)} %)`)}
                    />
                  ))}
                </span>
              </span>
              <span className="bh-val">{f.rotulo ?? numero(total)}</span>
            </div>
          );
        })}
      </div>
      {nodo}
    </div>
  );
}

// Marcas "limpias" para el eje Y: 0, 5, 10, 15…
function marcasEje(max) {
  const crudo = max / 4;
  const potencia = 10 ** Math.floor(Math.log10(crudo || 1));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * potencia).find((p) => p >= crudo) || potencia * 10;
  const tope = Math.max(paso, Math.ceil(max / paso) * paso);
  return { tope, marcas: Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => i * paso) };
}

/**
 * Columnas verticales (una serie en el tiempo o por categoría).
 * filas: [{ etiqueta, valor, titulo? }]
 */
// Ancho real del contenedor: el SVG se dibuja a escala 1:1 y el texto no crece ni se encoge
function useAncho(ref, inicial = 480) {
  const [ancho, setAncho] = useState(inicial);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setAncho(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return ancho;
}

export function Columnas({ filas, sufijo = '', alto = 220, titulo }) {
  const { ref, props, nodo } = useGlobo();
  const ancho = useAncho(ref);
  const m = { arriba: 22, abajo: 28, izq: 40, der: 8 };
  const { tope, marcas } = marcasEje(Math.max(1, ...filas.map((f) => f.valor)));
  const h = alto - m.arriba - m.abajo;
  const banda = (ancho - m.izq - m.der) / filas.length;
  const grosor = Math.min(24, banda * 0.6);
  const y = (v) => m.arriba + h - (v / tope) * h;
  const iMax = filas.reduce((im, f, i, arr) => (f.valor > arr[im].valor ? i : im), 0);
  return (
    <div className="grafica columnas" ref={ref}>
      <svg viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={titulo}>
        {marcas.map((v) => (
          <g key={v}>
            <line className="rejilla" x1={m.izq} x2={ancho - m.der} y1={y(v)} y2={y(v)} />
            <text className="eje" x={m.izq - 8} y={y(v) + 4} textAnchor="end">{numero(v)}</text>
          </g>
        ))}
        {filas.map((f, i) => {
          const x = m.izq + banda * i + (banda - grosor) / 2;
          const altoBarra = Math.max(0, y(0) - y(f.valor));
          const r = Math.min(4, altoBarra);
          // Rectángulo con las dos esquinas de arriba redondeadas y la base recta
          const d = `M${x},${y(0)} V${y(f.valor) + r} Q${x},${y(f.valor)} ${x + r},${y(f.valor)} H${x + grosor - r} Q${x + grosor},${y(f.valor)} ${x + grosor},${y(f.valor) + r} V${y(0)} Z`;
          const rotular = i === iMax || i === filas.length - 1;
          return (
            <g key={f.etiqueta}>
              <rect className="zona-toque" x={m.izq + banda * i} y={m.arriba} width={banda} height={h} {...props(`${f.titulo || f.etiqueta}: ${numero(f.valor, 1)}${sufijo}`)} />
              {altoBarra > 0 && <path className="col serie-acento-svg" d={d} pointerEvents="none" />}
              {rotular && <text className="valor" x={x + grosor / 2} y={y(f.valor) - 6} textAnchor="middle">{numero(f.valor, 1)}{sufijo}</text>}
              <text className="eje" x={x + grosor / 2} y={alto - 8} textAnchor="middle">{f.etiqueta}</text>
            </g>
          );
        })}
        <line className="base" x1={m.izq} x2={ancho - m.der} y1={y(0)} y2={y(0)} />
      </svg>
      {nodo}
    </div>
  );
}

/**
 * Barra segmentada alta: un todo dividido en partes (≤ 6), con el porcentaje dentro si cabe.
 * partes: [{ nombre, valor, clase }]
 */
export function BarraSegmentada({ partes, unidad = '' }) {
  const { ref, props, nodo } = useGlobo();
  const total = partes.reduce((a, p) => a + p.valor, 0);
  if (!total) return <p className="tenue">Sin datos.</p>;
  return (
    <div className="grafica" ref={ref}>
      <div className="segmentada">
        {partes.filter((p) => p.valor > 0).map((p) => {
          const pct = (p.valor / total) * 100;
          return (
            <span key={p.nombre} className={`seg ${p.clase}`} style={{ flexGrow: p.valor }} {...props(`${p.nombre}: ${numero(p.valor)}${unidad} (${numero(pct, 1)} %)`)}>
              {pct >= 9 && <b>{Math.round(pct)} %</b>}
            </span>
          );
        })}
      </div>
      <ul className="leyenda">
        {partes.map((p) => <li key={p.nombre}><i className={`muestra ${p.clase}`} aria-hidden="true" />{p.nombre} <span className="tenue">{numero(p.valor)}{unidad}</span></li>)}
      </ul>
      {nodo}
    </div>
  );
}
