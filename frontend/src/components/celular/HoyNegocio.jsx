import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../../services/api';
import { hace } from '../../lib/estadoMovil';
import { cajaDeHoy, turnosDeHoy, pesos, lineaServicio } from '../../lib/negocioHoy';

const CADA_MS = 30 * 1000; // casi en vivo mientras la pantalla se ve
const TONO = { ok: '#34d399', aviso: '#fbbf24', neutro: 'var(--text2, #9aa8b8)' };

// "Hoy": cómo viene el día de un vistazo, solo para mirar. La caja de hoy y los turnos de hoy salen de lo que la PC sube cuando el usuario
// activa "Ver los datos de mi negocio en el celular". Si no está activado (o el servidor todavía no lo tiene), no se muestra nada de esto
// y quedan los números de siempre.
export default function HoyNegocio() {
  const [datos, setDatos] = useState(undefined); // undefined = cargando · null = no disponible · { pcs: [...] }
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const cargar = useCallback(async () => {
    const [ag, cj] = await Promise.allSettled([api.get('/mobile/datos', { params: { tipo: 'agenda' } }), api.get('/mobile/datos', { params: { tipo: 'caja' } })]);
    if (!vivo.current) return;
    if (ag.status !== 'fulfilled' && cj.status !== 'fulfilled') { setDatos((d) => (d === undefined ? null : d)); return; } // error o servidor viejo: se conserva lo último que se vio
    const agenda = ag.status === 'fulfilled' ? ag.value.data : { pcs: [] };
    const caja = cj.status === 'fulfilled' ? cj.value.data : { pcs: [] };
    const ids = [...new Set([...(agenda.pcs || []).map((p) => p.deviceId), ...(caja.pcs || []).map((p) => p.deviceId)])];
    setDatos({
      ahora: agenda.ahora || caja.ahora || new Date().toISOString(),
      pcs: ids.map((id) => {
        const a = (agenda.pcs || []).find((p) => p.deviceId === id); const c = (caja.pcs || []).find((p) => p.deviceId === id);
        return { id, nombre: (a || c).nombre, agenda: a ? a.datos : null, caja: c ? c.datos : null, actualizadoEn: [a && a.actualizadoEn, c && c.actualizadoEn].filter(Boolean).sort().pop() };
      }),
    });
  }, []);

  useEffect(() => {
    cargar();
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') cargar(); }, CADA_MS);
    return () => clearInterval(t);
  }, [cargar]);

  if (datos === undefined || datos === null) return null;
  if (datos.pcs.length === 0) {
    return (
      <div className="card mb-4">
        <p className="font-bold">Mirá la caja y los turnos de hoy</p>
        <p className="text-sm mt-1.5" style={{ color: 'var(--text2, #9aa8b8)' }}>En Akira (PC) → Inicio, activá “Ver los datos de mi negocio en el celular”. Es opcional y lo podés apagar cuando quieras.</p>
      </div>
    );
  }
  return datos.pcs.map((pc) => {
    const caja = cajaDeHoy(pc.caja, datos.ahora); const t = turnosDeHoy(pc.agenda, datos.ahora);
    return (
      <div key={pc.id} className="mb-5">
        {datos.pcs.length > 1 && <p className="text-xs font-bold uppercase tracking-wide mb-2" style={{ color: 'var(--text2, #9aa8b8)' }}>{pc.nombre}</p>}
        {caja && (
          <div className="card mb-3">
            <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--text2, #9aa8b8)' }}>Caja de hoy</p>
            <p className="text-3xl font-extrabold mt-1" style={{ color: caja.resultado >= 0 ? '#00e87b' : '#f87171' }}>{(caja.resultado < 0 ? '-' : '') + pesos(Math.abs(caja.resultado))}</p>
            <div className="flex gap-6 mt-2 text-sm">
              <span><span style={{ color: 'var(--text2, #9aa8b8)' }}>Entró </span><b style={{ color: '#34d399' }}>{pesos(caja.ingresos)}</b></span>
              <span><span style={{ color: 'var(--text2, #9aa8b8)' }}>Salió </span><b style={{ color: '#f87171' }}>{pesos(caja.gastos)}</b></span>
            </div>
            <p className="text-xs mt-2" style={{ color: 'var(--text2, #9aa8b8)' }}>En el mes: entró {pesos(caja.mes.ingresos)} · salió {pesos(caja.mes.gastos)}</p>
          </div>
        )}
        {t && (
          <div className="card mb-3">
            <div className="flex items-baseline justify-between">
              <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--text2, #9aa8b8)' }}>Turnos de hoy</p>
              <p className="text-xs" style={{ color: 'var(--text2, #9aa8b8)' }}>{t.cantidad === 0 ? 'Ninguno' : `${t.cantidad} · ${t.cobrados} cobrado${t.cobrados === 1 ? '' : 's'}`}</p>
            </div>
            {t.cantidad === 0 && <p className="text-sm mt-2" style={{ color: 'var(--text2, #9aa8b8)' }}>No hay turnos para hoy.</p>}
            {t.turnos.map((x, i) => (
              <div key={x.id || i} className="flex items-start gap-3 py-3" style={{ borderTop: i === 0 ? 'none' : '1px solid var(--border, #1e2a3a)', opacity: x.terminado ? 0.55 : 1 }}>
                <span className="w-14 shrink-0">
                  <span className="block text-base font-extrabold" style={{ color: x.proximo || x.enCurso ? '#00e87b' : 'inherit' }}>{x.hora}</span>
                  {x.duracion ? <span className="block text-[11px]" style={{ color: 'var(--text2, #9aa8b8)' }}>{x.duracion}</span> : null}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{x.cliente || x.titulo || 'Turno'}</span>
                  {lineaServicio(x, x.cliente) ? <span className="block text-xs" style={{ color: 'var(--text2, #9aa8b8)' }}>{lineaServicio(x, x.cliente)}</span> : null}
                  {x.detalle ? <span className="block text-xs mt-0.5" style={{ color: 'var(--text2, #9aa8b8)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{x.detalle}</span> : null}
                  {x.origenTexto || x.telefono ? (
                    <span className="block text-[11px] mt-1" style={{ color: 'var(--muted, #6b7280)' }}>
                      {x.origenTexto}{x.origenTexto && x.telefono ? ' · ' : ''}
                      {x.telefono ? <a href={`tel:${String(x.telefono).replace(/[^\d+]/g, '')}`} style={{ color: '#7dd3fc' }}>Llamar</a> : null}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-right">
                  {x.monto > 0 ? <span className="block font-extrabold">{pesos(x.monto)}</span> : null}
                  <span className="block text-xs font-bold" style={{ color: TONO[x.estadoTexto.tono] }}>{x.estadoTexto.texto}</span>
                  {x.metodo ? <span className="block text-[11px]" style={{ color: 'var(--text2, #9aa8b8)' }}>{x.metodo}</span> : null}
                  {x.enCurso ? <span className="block text-[11px] font-bold" style={{ color: '#00e87b' }}>En curso</span> : x.proximo ? <span className="block text-[11px] font-bold" style={{ color: '#00e87b' }}>Próximo</span> : null}
                </span>
              </div>
            ))}
            {t.manana > 0 && <p className="text-xs mt-2 pt-2" style={{ color: 'var(--text2, #9aa8b8)', borderTop: '1px solid var(--border, #1e2a3a)' }}>Mañana: {t.manana} turno{t.manana === 1 ? '' : 's'}</p>}
          </div>
        )}
        {pc.actualizadoEn && <p className="text-xs" style={{ color: 'var(--text2, #9aa8b8)' }}>Actualizado {hace(pc.actualizadoEn, new Date(datos.ahora))}</p>}
      </div>
    );
  });
}
