import { useEffect, useState, useCallback } from 'react';
import { Link2, Copy, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';

// "Compartir con otra app" (CAM-027): el dueño de la cuenta le da a OTRA aplicación (por ejemplo la de su negocio) permiso de SOLO LECTURA
// sobre la parte contable que su PC ya sube. Se hace con un código corto de un solo uso que se pega en la otra app. Se puede quitar cuando quiera.
const fechaHora = (f) => (f ? new Date(f).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export default function CompartirConOtraApp() {
  const [datos, setDatos] = useState(null); // { vinculos, alcances }
  const [error, setError] = useState('');
  const [creando, setCreando] = useState(false);
  const [codigoNuevo, setCodigoNuevo] = useState(null); // { id, codigo, venceEn }
  const [ahora, setAhora] = useState(Date.now());
  const [quitando, setQuitando] = useState(null); // id del vínculo que se está por quitar (pide confirmación en la misma pantalla)

  const cargar = useCallback(async () => {
    try { const r = await api.get('/enlaces'); setDatos(r.data); setError(''); }
    catch (e) { setError(e.response?.status === 404 ? '' : 'No se pudieron leer tus vínculos'); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  // Mientras hay un código a la vista: cuenta regresiva y, cada pocos segundos, mira si la otra app ya lo usó.
  useEffect(() => {
    if (!codigoNuevo) return undefined;
    const t1 = setInterval(() => setAhora(Date.now()), 1000);
    const t2 = setInterval(cargar, 4000);
    return () => { clearInterval(t1); clearInterval(t2); };
  }, [codigoNuevo, cargar]);
  useEffect(() => {
    if (!codigoNuevo || !datos) return;
    const v = datos.vinculos.find((x) => x.id === codigoNuevo.id);
    if (v && v.estado === 'activo') { setCodigoNuevo(null); toast.success(`Listo: quedó vinculada${v.app ? ` ${v.app}` : ' la otra app'}.`); }
    else if (new Date(codigoNuevo.venceEn).getTime() <= ahora) { setCodigoNuevo(null); cargar(); }
  }, [datos, codigoNuevo, ahora, cargar]);

  if (!datos && !error) return null;
  if (!datos) return null; // un servidor sin esta función (404) no muestra nada

  const crear = async () => {
    setCreando(true);
    try { const r = await api.post('/enlaces/codigo', {}); setCodigoNuevo(r.data); setAhora(Date.now()); await cargar(); }
    catch (e) { toast.error(e.response?.data?.error || 'No se pudo crear el código'); }
    finally { setCreando(false); }
  };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(codigoNuevo.codigo); toast.success('Código copiado'); } catch { toast('Copialo a mano: ' + codigoNuevo.codigo); }
  };
  const quitar = async (id) => {
    try { await api.delete(`/enlaces/${id}`); setQuitando(null); if (codigoNuevo && codigoNuevo.id === id) setCodigoNuevo(null); toast.success('Vínculo quitado: la otra app ya no puede ver nada.'); await cargar(); }
    catch (e) { toast.error(e.response?.data?.error || 'No se pudo quitar el vínculo'); }
  };

  const lista = datos.vinculos;
  const etiqueta = (datos.alcances[0] || {}).etiqueta || 'Contabilidad: caja del mes y deudores';

  return (
    <div className="card">
      <p className="text-sm font-semibold text-white flex items-center gap-2 mb-1"><Link2 size={15} style={{ color: '#00e87b' }} />Compartir con otra app</p>
      <p className="text-xs mb-3" style={{ color: 'var(--text2)' }}>
        Si tenés otra aplicación (por ejemplo la de tu negocio), podés darle permiso de <b>solo lectura</b> para que vea tu contabilidad: la caja del mes (ingresos, gastos y movimientos) y los deudores.
        No ve la lista de tus clientes, la agenda ni el catálogo, y no puede cambiar nada. Lo quitás cuando quieras.
      </p>

      {codigoNuevo ? (
        <div className="rounded-lg border border-white/10 p-3 mb-3">
          <p className="text-[11px]" style={{ color: 'var(--text2)' }}>Pegá este código en la otra app. Sirve una sola vez.</p>
          <div className="flex items-center gap-3 flex-wrap mt-1.5">
            <span className="text-2xl font-bold tracking-widest" style={{ color: '#00e87b' }} aria-label="Código de vínculo">{codigoNuevo.codigo}</span>
            <button type="button" onClick={copiar} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-white/10 hover:bg-white/5" style={{ color: 'var(--text2)' }}><Copy size={12} />Copiar</button>
            <span className="text-xs" style={{ color: 'var(--muted)' }}>Vence en {mmss(new Date(codigoNuevo.venceEn).getTime() - ahora)}</span>
          </div>
        </div>
      ) : (
        <button type="button" onClick={crear} disabled={creando} className="btn-primary text-sm disabled:opacity-60">{creando ? 'Creando…' : 'Crear código de vínculo'}</button>
      )}

      {lista.length > 0 && (
        <div className="divide-y divide-white/5 mt-3">
          {lista.map((v) => (
            <div key={v.id} className="flex items-center gap-3 py-2.5 flex-wrap">
              <div className="flex-1 min-w-[180px]">
                <p className="text-sm text-white">{v.estado === 'activo' ? (v.app || 'Otra app') : 'Código sin usar'}</p>
                <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
                  {etiqueta}{v.estado === 'activo' ? ` · vinculada el ${fechaHora(v.vinculadoEn)} · último uso ${v.ultimoUso ? fechaHora(v.ultimoUso) : 'todavía ninguno'}` : ''}
                </p>
              </div>
              {quitando === v.id ? (
                <span className="flex items-center gap-2 text-xs">
                  <button type="button" className="px-2.5 py-1.5 rounded-lg" style={{ background: '#f87171', color: '#000' }} onClick={() => quitar(v.id)}>Sí, quitar</button>
                  <button type="button" className="px-2.5 py-1.5 rounded-lg border border-white/10" style={{ color: 'var(--text2)' }} onClick={() => setQuitando(null)}>Cancelar</button>
                </span>
              ) : (
                <button type="button" className="text-xs px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 hover:bg-red-500/10" style={{ color: '#f87171' }} onClick={() => setQuitando(v.id)}><Trash2 size={12} />{v.estado === 'activo' ? 'Quitar vínculo' : 'Cancelar código'}</button>
              )}
            </div>
          ))}
        </div>
      )}
      {!!error && <p className="text-xs mt-2" style={{ color: '#fbbf24' }}>{error}</p>}
      <p className="text-[11px] mt-3" style={{ color: 'var(--muted)' }}>
        Para que haya algo para ver, en Akira (PC) → Inicio activá "Ver los datos de mi negocio en el celular" con <b>Caja</b> y <b>Clientes y deudores</b> tildados. Las llaves no se guardan en Akira: solo una huella, y no las ve nadie del equipo de Akira.
      </p>
    </div>
  );
}
