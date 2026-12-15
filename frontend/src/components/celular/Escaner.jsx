import { useState, useEffect, useRef, useId } from 'react';
import { X, Flashlight, FlashlightOff } from 'lucide-react';
import { iniciarEscaner } from '../../lib/productoCelular';
import useDialogo from './useDialogo';

// Ventana de la cámara: es un diálogo (role=dialog, aria-modal), el foco entra solo, Tab queda adentro y Escape lo cierra.
// continuo=true (pantalla de Vender): no se cierra solo al leer un código, sigue escaneando hasta que el dueño la cierra.
export default function Escaner({ alLeer, alCerrar, continuo = false, titulo = 'Apuntá al código de barras' }) {
  const video = useRef(null);
  const ref = useDialogo(alCerrar);
  const idTitulo = useId();
  const [error, setError] = useState(null); // { texto, motivo }
  const [intento, setIntento] = useState(0);
  const [linterna, setLinterna] = useState({ disponible: false, encendida: false, alternar: null, aviso: '' });
  useEffect(() => {
    let detener = null; let vivo = true;
    setError(null); setLinterna({ disponible: false, encendida: false, alternar: null, aviso: '' });
    iniciarEscaner(video.current, (c) => { if (vivo) alLeer(c); }, (m, motivo) => { if (vivo) setError({ texto: m, motivo }); }, (l) => { if (vivo) setLinterna({ disponible: !!l.linterna, encendida: false, alternar: l.alternarLinterna, aviso: '' }); }, { continuo })
      .then((d) => { detener = d; if (!vivo && d) d(); });
    return () => { vivo = false; if (detener) detener(); };
  }, [intento]); // eslint-disable-line react-hooks/exhaustive-deps
  const alternarLinterna = async () => {
    const quiere = !linterna.encendida;
    try { await linterna.alternar(quiere); setLinterna((l) => ({ ...l, encendida: quiere, aviso: '' })); }
    catch { setLinterna((l) => ({ ...l, aviso: 'No se pudo manejar la linterna en este celular.' })); }
  };
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={idTitulo} tabIndex={-1} className="fixed inset-0 z-50 flex flex-col" style={{ background: '#000' }}>
      <div className="flex items-center justify-between px-5 py-3" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <p id={idTitulo} className="font-bold text-white">{titulo}</p>
        <button type="button" onClick={alCerrar} aria-label="Cerrar la cámara" className="w-11 h-11 -mr-3 flex items-center justify-center text-white"><X size={22} /></button>
      </div>
      <div className="flex-1 relative flex items-center justify-center overflow-hidden">
        <video ref={video} playsInline muted className="w-full h-full object-cover" />
        <div className="absolute rounded-xl pointer-events-none" style={{ width: '78%', height: 130, border: '3px solid #00e87b', boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)' }} />
      </div>
      <div className="px-5 py-4 text-center" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
        {error ? <p className="text-sm" style={{ color: '#f87171' }} role="alert">{error.texto}</p> : <p className="text-sm text-white/80" role="status">Se lee solo: no hace falta tocar nada. Con poca luz cuesta más.</p>}
        {!!linterna.aviso && <p className="text-xs mt-2" style={{ color: '#fbbf24' }} role="status">{linterna.aviso}</p>}
        {linterna.disponible && !error && (
          <button type="button" className="btn-secondary mt-3 w-full justify-center" style={{ minHeight: 44 }} aria-pressed={linterna.encendida} onClick={alternarLinterna}>
            {linterna.encendida ? <FlashlightOff size={16} /> : <Flashlight size={16} />}{linterna.encendida ? 'Apagar la linterna' : 'Encender la linterna'}
          </button>
        )}
        {!!error && error.motivo !== 'sin-camara' && <button type="button" className="btn-primary mt-3 w-full justify-center" style={{ minHeight: 44 }} onClick={() => setIntento((n) => n + 1)}>Probar de nuevo</button>}
        <button type="button" data-foco-inicial className="btn-secondary mt-3 w-full justify-center" style={{ minHeight: 44 }} onClick={alCerrar}>{continuo ? 'Terminar de escanear' : 'Escribir el código a mano'}</button>
      </div>
    </div>
  );
}
