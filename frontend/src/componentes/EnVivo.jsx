import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../contexto';
import { escucharEstado, useEventos } from '../tiempoReal';

const TEXTO_ESTADO = {
  conectado: 'En vivo',
  conectando: 'Conectando…',
  reconectando: 'Reconectando…',
  no_disponible: 'Sin tiempo real',
  desconectado: 'Desconectado',
};
const AYUDA_ESTADO = {
  conectado: 'Los cambios llegan solos gracias a los Change Streams de MongoDB',
  no_disponible: 'MongoDB no está como replica set: los cambios se ven al recargar',
};

export function IndicadorVivo() {
  const [estado, setEstado] = useState('desconectado');
  useEffect(() => escucharEstado(setEstado), []);
  return (
    <span className={`en-vivo en-vivo-${estado}`} title={AYUDA_ESTADO[estado] || ''}>
      <i aria-hidden="true" />{TEXTO_ESTADO[estado]}
    </span>
  );
}

// Avisos flotantes con lo que otros acaban de hacer (no se avisa de lo que hizo uno mismo)
export function AvisosEnVivo() {
  const { yo } = useApp();
  const [avisos, setAvisos] = useState([]);
  const n = useRef(0);

  const quitar = (id) => setAvisos((a) => a.filter((x) => x.id !== id));
  useEventos((ev) => {
    const mio = ev.actor_id && ev.actor_id === yo?.usuario?._id;
    if (!['ticket', 'membresia'].includes(ev.tipo) || ev.silencioso || mio) return;
    const id = ++n.current;
    setAvisos((a) => [...a.slice(-3), { id, ...ev }]);
    setTimeout(() => quitar(id), 7000);
  });

  if (!avisos.length) return null;
  return (
    <div className="avisos-vivo" role="status" aria-live="polite">
      {avisos.map((a) => (
        <div key={a.id} className={`aviso-vivo aviso-vivo-${a.accion}`}>
          <span className="aviso-vivo-tipo">{a.tipo === 'membresia' ? 'Membresía' : a.interno ? 'Interno' : 'Ticket'}</span>
          <p>{a.texto}</p>
          <div className="aviso-vivo-acc">
            {a.ticket && <Link to={`/tickets/${a.ticket._id}`} onClick={() => quitar(a.id)}>Ver ticket</Link>}
            <button type="button" className="btn-icono" aria-label="Cerrar aviso" onClick={() => quitar(a.id)}>×</button>
          </div>
        </div>
      ))}
    </div>
  );
}
