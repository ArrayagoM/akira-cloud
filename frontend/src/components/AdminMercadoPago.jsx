import { useState, useEffect, useCallback } from 'react';
import { Loader2, RefreshCw, AlertTriangle, Landmark } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';

// Tu cuenta de Mercado Pago dentro del panel: saldo y lo facturado con las suscripciones de Akira (solo lectura), el estado del cobro
// (credenciales, dirección de avisos) y la revisión de pagos que Mercado Pago cobró y Akira no registró.
const pesos = (n) => '$' + Math.round(n || 0).toLocaleString('es-AR');
const fecha = (f) => (f ? new Date(f).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-');
const NOMBRE_PLAN = { basico: 'Básico', pro: 'Pro', agencia: 'Agencia' };

function Dato({ titulo, valor, nota }) {
  return (
    <div className="card">
      <p className="text-xs text-gray-400">{titulo}</p>
      <p className="text-xl font-semibold text-white mt-1">{valor}</p>
      {nota && <p className="text-[11px] text-gray-500 mt-0.5">{nota}</p>}
    </div>
  );
}

export default function AdminMercadoPago() {
  const [d, setD] = useState(null);
  const [diag, setDiag] = useState(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [revision, setRevision] = useState(null);
  const [revisando, setRevisando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    const [saldo, diagnostico] = await Promise.allSettled([api.get('/admin/pagos/mercadopago'), api.get('/admin/pagos/diagnostico')]);
    if (saldo.status === 'fulfilled') setD(saldo.value.data); else setError(saldo.reason?.response?.data?.error || 'No se pudo consultar Mercado Pago');
    if (diagnostico.status === 'fulfilled') setDiag(diagnostico.value.data);
    setCargando(false);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const revisar = async (aplicar) => {
    if (aplicar && !window.confirm('Se va a activar el plan de cada pago que Mercado Pago cobró y Akira no registró. ¿Seguro?')) return;
    setRevisando(true);
    try {
      const r = await api.post('/admin/pagos/reconciliar', { dias: 90, aplicar });
      setRevision(r.data);
      if (aplicar) { toast.success('Listo: se revisaron y activaron los pagos faltantes'); cargar(); }
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo revisar los pagos'); }
    finally { setRevisando(false); }
  };

  const a = d && d.akira; const s = d && d.saldo;
  const sinRegistrar = a && d.registrado && a.pagos > d.registrado.pagos;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-white flex items-center gap-2"><Landmark size={16} className="text-[var(--accent)]" /> Mi cuenta de Mercado Pago{d?.cuenta?.apodo ? <span className="text-xs text-gray-500 font-normal">· {d.cuenta.apodo}</span> : null}</p>
        <button className="text-xs text-gray-400 hover:text-white flex items-center gap-1" onClick={cargar} disabled={cargando}>
          <RefreshCw size={13} className={cargando ? 'animate-spin' : ''} /> Actualizar
        </button>
      </div>

      {diag && diag.problemas && diag.problemas.length > 0 && (
        <div className="rounded-xl border p-3 text-xs space-y-1" style={{ borderColor: 'rgba(251,191,36,0.4)', background: 'rgba(251,191,36,0.07)' }}>
          {diag.problemas.map((p, k) => <p key={k} className="text-amber-300 flex gap-2"><AlertTriangle size={14} className="shrink-0 mt-px" />{p}</p>)}
        </div>
      )}
      {diag && diag.mercadoPago?.conectado && (!diag.problemas || diag.problemas.length === 0) && (
        <p className="text-[11px] text-emerald-400">Cobro en orden: Mercado Pago acepta las credenciales y los avisos llegan a {diag.configuracion?.backendUrl?.host}. {diag.ultimosAvisos?.length ? `Último aviso: ${fecha(diag.ultimosAvisos[0].cuando)}.` : 'Todavía no llegó ningún aviso de pago.'}</p>
      )}

      {error && <p className="text-sm text-amber-300">{error}</p>}
      {!d && !error && <div className="flex justify-center py-6"><Loader2 className="animate-spin text-gray-500" /></div>}

      {d && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {s.disponible ? (
              <>
                <Dato titulo="Saldo en Mercado Pago" valor={pesos(s.total)} nota="Lo que hay hoy en la cuenta" />
                <Dato titulo="Para retirar" valor={pesos(s.paraRetirar)} nota="Disponible ahora" />
                <Dato titulo="A liberar" valor={pesos(s.aLiberar)} nota="Cobrado, todavía no disponible" />
              </>
            ) : (
              <div className="card col-span-2 md:col-span-3">
                <p className="text-xs text-gray-400">Saldo en Mercado Pago</p>
                <p className="text-sm text-gray-300 mt-1">{s.motivo}</p>
              </div>
            )}
            <Dato titulo={`Facturado con Akira (${a.dias} días)`} valor={pesos(a.bruto)} nota={`${a.pagos} pago(s) de suscripción${a.primerPago ? ` · desde el ${fecha(a.primerPago)}` : ''}`} />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Dato titulo="Comisiones de Mercado Pago" valor={pesos(a.comisiones)} nota="Lo que se queda Mercado Pago" />
            <Dato titulo="Neto de Akira" valor={pesos(a.neto)} nota="Lo que realmente te queda" />
            <Dato titulo="Neto ya liberado" valor={pesos(a.netoLiberado)} />
            <Dato titulo="Neto por liberar" valor={pesos(a.netoALiberar)} nota={a.proximaLiberacion ? `Próxima liberación: ${fecha(a.proximaLiberacion)}` : undefined} />
          </div>
          {a.devueltos > 0 && <p className="text-[11px] text-amber-300">{a.devueltos} pago(s) con devolución no se cuentan.</p>}
          {a.incompleto && <p className="text-[11px] text-amber-300">Hay más de 300 pagos en este período: las cifras pueden estar incompletas.</p>}

          {sinRegistrar && (
            <div className="rounded-xl border p-3 text-xs space-y-2" style={{ borderColor: 'rgba(251,191,36,0.4)', background: 'rgba(251,191,36,0.07)' }}>
              <p className="text-amber-300 flex gap-2"><AlertTriangle size={14} className="shrink-0 mt-px" />Mercado Pago cobró {a.pagos} pago(s) de suscripción y Akira tiene {d.registrado.pagos} registrado(s). Revisá cuáles faltan.</p>
              <button className="btn-primary text-xs" onClick={() => revisar(false)} disabled={revisando}>{revisando ? 'Revisando…' : 'Ver cuáles faltan'}</button>
            </div>
          )}
          {!sinRegistrar && a.pagos > 0 && <p className="text-[11px] text-gray-500">Akira tiene registrados {d.registrado.pagos} pago(s) por {pesos(d.registrado.monto)}; coincide con lo que cobró Mercado Pago.</p>}
          {!sinRegistrar && <button className="text-[11px] text-gray-500 hover:text-white underline" onClick={() => revisar(false)} disabled={revisando}>{revisando ? 'Revisando…' : 'Revisar pagos contra Mercado Pago (últimos 90 días)'}</button>}

          {revision && (
            <div className="card text-xs space-y-1.5">
              <p className="text-sm text-white">Revisión contra Mercado Pago ({revision.dias} días)</p>
              <p className="text-gray-400">{revision.deSuscripcion} pago(s) de suscripción: {revision.registrados} registrado(s), {revision.faltantes} faltante(s).</p>
              {revision.pagos.filter((p) => p.estado === 'faltante').map((p) => (
                <div key={p.pagoId} className="flex justify-between gap-2 text-gray-300">
                  <span className="truncate">{fecha(p.fecha)} · {p.email || 'sin email'} · pago {p.pagoId}</span>
                  <span className="whitespace-nowrap">{NOMBRE_PLAN[p.plan] || p.plan} {p.periodo} · {pesos(p.monto)}{p.resultado ? ` · ${p.resultado}` : ''}</span>
                </div>
              ))}
              {revision.faltantes > 0 && !revision.aplicar && <button className="btn-primary text-xs mt-1" onClick={() => revisar(true)} disabled={revisando}>Activar el plan de los faltantes</button>}
            </div>
          )}
          <p className="text-[11px] text-gray-600">Datos de Mercado Pago leídos en este momento ({new Date(d.consultadoEn).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}). Solo lectura: esta pantalla no mueve plata.</p>
        </>
      )}
    </div>
  );
}
