import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, LogIn, QrCode, CheckCircle2, ChevronDown, Monitor, Laptop, Smartphone, ArrowRight } from 'lucide-react';
import { obtenerOrigen } from '../utils/origen';

// Servidor de licencias (Vercel): mismo JWT que la plataforma, así que el
// panel web puede preguntarle si esta cuenta ya tiene la app instalada.
const LICENSE_API = import.meta.env.VITE_LICENSE_API_URL || 'https://akira-licencias.vercel.app';

// Ficha de Akira Cloud en Microsoft Store (publicada el 31/10/2026)
const MS_STORE_URL = 'https://apps.microsoft.com/detail/9PM7BL2V6W22';

const PREGUNTAS = [
  {
    q: 'Windows dice "Windows protegió su PC". ¿Es normal?',
    a: 'Si instalás Akira desde Microsoft Store no aparece ningún aviso: la tienda ya lo verificó. El aviso solo puede salir con el instalador directo (.exe); en ese caso tocá "Más información" y después "Ejecutar de todos modos", una sola vez.',
  },
  {
    q: '¿Tengo que dejar la computadora prendida?',
    a: 'Sí. El bot atiende mientras la PC esté prendida y con internet. Si la apagás, deja de responder hasta que la vuelvas a prender.',
  },
  {
    q: '¿Puedo cerrar la ventana de Akira?',
    a: 'Sí. Al cerrarla, Akira sigue funcionando en segundo plano (ícono junto al reloj). Para apagarlo del todo: clic derecho en ese ícono → Salir.',
  },
  {
    q: '¿Por qué hay que instalarlo en mi PC?',
    a: 'Así tu WhatsApp y las conversaciones de tus clientes quedan en tu computadora y no en un servidor ajeno.',
  },
  {
    q: 'Me pide una clave de Groq, ¿qué es?',
    a: 'Es la "inteligencia" del bot y es gratis. Dentro de la app hay un botón que te lleva a conseguirla en 1 minuto.',
  },
];

function Paso({ n, icono: Icono, titulo, texto, hecho, children }) {
  return (
    <div className="flex gap-4 p-4 rounded-xl"
      style={{ background: hecho ? 'rgba(0,232,123,0.05)' : 'var(--surface2)', border: `1px solid ${hecho ? 'rgba(0,232,123,0.25)' : 'var(--border)'}` }}>
      <div className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold"
        style={{ background: hecho ? 'rgba(0,232,123,0.15)' : 'var(--surface3)', color: hecho ? '#00e87b' : 'var(--text2)' }}>
        {hecho ? <CheckCircle2 size={20} /> : n}
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-white flex items-center gap-2"><Icono size={16} style={{ color: '#00e87b' }} />{titulo}</p>
        <p className="text-sm mt-1 leading-relaxed" style={{ color: 'var(--text2)' }}>{texto}</p>
        {children && <div className="mt-3">{children}</div>}
      </div>
    </div>
  );
}

// compacto: versión para el Dashboard (sin preguntas frecuentes) — se
// oculta sola cuando la app ya quedó instalada y activada.
// Marca de dónde viene la descarga (para el contador por canal del panel de administración):
// usa el origen real capturado al llegar al sitio (?r=tiktok, ?r=facebook...), no un valor fijo.
const conOrigen = (url) => (url ? `${url}${url.includes('?') ? '&' : '?'}r=${encodeURIComponent(obtenerOrigen())}` : url);

export default function InstalarApp({ compacto = false }) {
  const [info, setInfo] = useState(null);
  const [instalada, setInstalada] = useState(null); // null = todavía no sé
  const [abierta, setAbierta] = useState(null);
  const esWindows = /Windows/i.test(navigator.userAgent);
  const esMac = /Macintosh|Mac OS X/i.test(navigator.userAgent) && !/iPhone|iPad/i.test(navigator.userAgent);
  const esCelular = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent);

  const [emailCelular, setEmailCelular] = useState('');
  const [estadoCelular, setEstadoCelular] = useState('idle'); // idle | enviando | enviado | error

  const enviarEnlaceAlEmail = async (e) => {
    e.preventDefault();
    setEstadoCelular('enviando');
    try {
      const r = await fetch(`${LICENSE_API}/api/desktop/enviar-enlace`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailCelular, origen: obtenerOrigen() }),
      });
      setEstadoCelular(r.ok ? 'enviado' : 'error');
    } catch { setEstadoCelular('error'); }
  };

  useEffect(() => {
    fetch(`${LICENSE_API}/api/desktop/latest`).then((r) => r.json()).then(setInfo).catch(() => setInfo({ disponible: false }));
    const token = localStorage.getItem('akira_token');
    if (token) {
      fetch(`${LICENSE_API}/api/licenses/mine`, { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setInstalada(!!d?.devices?.length))
        .catch(() => setInstalada(null));
    } else {
      setInstalada(false);
    }
  }, []);

  if (compacto && instalada) return null;

  const botonStore = (
    <a href={MS_STORE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex items-center gap-2 px-5 py-3 rounded-xl text-base font-semibold">
      <Download size={18} /> Instalar desde Microsoft Store
    </a>
  );
  const botonDescarga = info?.disponible ? (
    <div className="flex flex-col items-start gap-2">
      {botonStore}
      <p className="text-xs" style={{ color: 'var(--text2)' }}>Recomendado: la tienda lo verifica y no aparece ningún aviso de Windows.</p>
      <a href={conOrigen(info.url)} className="text-sm underline" style={{ color: 'var(--text2)' }}>
        O descargá el instalador directo{info.sizeMB ? ` (${info.sizeMB} MB)` : ''} — Windows puede mostrar un aviso la primera vez
      </a>
    </div>
  ) : botonStore;

  return (
    <section className="rounded-2xl p-5 md:p-6 mb-6"
      style={{ background: 'var(--surface)', border: '1px solid rgba(0,232,123,0.2)', boxShadow: '0 0 40px rgba(0,232,123,0.05)' }}>
      {esCelular && (
        <div className="rounded-xl p-4 mb-5" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)' }}>
          <p className="font-semibold text-white flex items-center gap-2"><Smartphone size={16} style={{ color: '#f59e0b' }} />Estás en tu celular</p>
          <p className="text-sm mt-1.5" style={{ color: 'var(--text2)' }}>Akira Cloud se instala en una computadora con Windows, no en el celular. Te mandamos el enlace a tu email para que lo abras ahí.</p>
          {estadoCelular === 'enviado' ? (
            <p className="text-sm mt-3 flex items-center gap-1.5" style={{ color: '#00e87b' }}><CheckCircle2 size={15} /> Listo, te llegó un email con el enlace.</p>
          ) : (
            <form onSubmit={enviarEnlaceAlEmail} className="flex flex-col sm:flex-row gap-2 mt-3">
              <input type="email" required value={emailCelular} onChange={(e) => setEmailCelular(e.target.value)}
                placeholder="tu@email.com" className="input-base flex-1" />
              <button type="submit" disabled={estadoCelular === 'enviando'} className="btn-primary px-4 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap">
                {estadoCelular === 'enviando' ? 'Enviando...' : 'Mandame el enlace'}
              </button>
            </form>
          )}
          {estadoCelular === 'error' && <p className="text-sm mt-2" style={{ color: '#f43f5e' }}>No pudimos enviarlo. Probá de nuevo en un momento.</p>}
        </div>
      )}

      <h2 className="text-xl font-bold text-white">Dejá tu bot funcionando en 3 minutos</h2>
      <p className="text-sm mt-1 mb-5" style={{ color: 'var(--text2)' }}>
        Tu bot corre en tu computadora. Seguí estos 3 pasos y listo — no necesitás saber nada técnico.
      </p>

      <div className="space-y-3">
        <Paso n={1} icono={Download} titulo="Descargá e instalá Akira" hecho={instalada === true}
          texto="Buscalo en Microsoft Store (o tocá el botón), apretá “Obtener” y esperá a que se instale.">
          {instalada === true && (
            <p className="text-sm mb-2" style={{ color: '#00e87b' }}>✓ Ya tenés Akira instalado y vinculado a tu cuenta. ¿Lo necesitás en otra PC o hay que reinstalarlo?</p>
          )}
          {botonDescarga}
          {!esWindows && (
            <p className="text-xs mt-2 flex items-center gap-1" style={{ color: '#f59e0b' }}>
              <Monitor size={12} /> {esMac ? 'Estás en una Mac: más abajo está la versión de prueba para Mac.' : 'La versión estable es para computadoras con Windows 10 u 11.'}
            </p>
          )}
        </Paso>

        <Paso n={2} icono={LogIn} titulo="Abrilo e ingresá con tu cuenta" hecho={instalada === true}
          texto="Tocá “Continuar con Google” (o usá tu email) con la misma cuenta con la que te registraste acá. Tus datos se cargan solos." />

        <Paso n={3} icono={QrCode} titulo="Escaneá el código con tu WhatsApp"
          texto="En la app tocá “Iniciar bot”. Aparece un código QR: en tu celular abrí WhatsApp → Dispositivos vinculados → Vincular un dispositivo, y escaneá. ¡Listo, tu bot ya atiende!" />
      </div>

      {!compacto && (
        <div className="mt-6 grid gap-3 md:grid-cols-2">
          {/* Mac (versión de prueba, sin firma de Apple) */}
          <div className="rounded-xl p-4" style={{ background: 'var(--surface2)', border: `1px solid ${esMac ? 'rgba(0,232,123,0.35)' : 'var(--border)'}` }}>
            <p className="font-semibold text-white flex items-center gap-2"><Laptop size={16} style={{ color: '#00e87b' }} />Akira para Mac <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ background: 'rgba(245,158,11,0.15)', color: '#f59e0b' }}>PRUEBA</span></p>
            {info?.mac?.disponible ? (
              <>
                <p className="text-sm mt-1.5" style={{ color: 'var(--text2)' }}>El mismo programa, con las mismas funciones. Elegí según el chip de tu Mac (menú  → “Acerca de esta Mac”).</p>
                <div className="flex flex-col gap-2 mt-3">
                  {info.mac.arm64 && <a href={conOrigen(info.mac.arm64)} className="btn-primary text-sm inline-flex items-center justify-center gap-2"><Download size={15} /> Mac con chip M1, M2, M3 o M4</a>}
                  {info.mac.x64 && <a href={conOrigen(info.mac.x64)} className="btn-secondary text-sm inline-flex items-center justify-center gap-2"><Download size={15} /> Mac con procesador Intel</a>}
                </div>
                <ol className="text-xs mt-3 space-y-1 list-decimal pl-4" style={{ color: 'var(--text2)' }}>
                  <li>Abrí el archivo y arrastrá Akira a Aplicaciones.</li>
                  <li>La primera vez: clic derecho sobre Akira → <b>Abrir</b> → Abrir (todavía no está firmada por Apple).</li>
                  <li>Si dice que “está dañada”, en Terminal pegá: <code className="px-1 rounded" style={{ background: 'var(--surface3)' }}>xattr -cr /Applications/Akira.app</code></li>
                  <li>No se actualiza sola: para actualizar, instalá el archivo nuevo.</li>
                </ol>
              </>
            ) : (
              <p className="text-sm mt-1.5" style={{ color: 'var(--text2)' }}>Estamos terminando una versión de prueba para Mac. Si querés ser de los primeros en probarla, escribinos a <a href="mailto:soporte@akiracloud.lat" style={{ color: '#00e87b' }}>soporte@akiracloud.lat</a>.</p>
            )}
          </div>

          {/* App del celular (se instala desde la web) */}
          <div className="rounded-xl p-4" style={{ background: 'var(--surface2)', border: '1px solid var(--border)' }}>
            <p className="font-semibold text-white flex items-center gap-2"><Smartphone size={16} style={{ color: '#00e87b' }} />App del celular</p>
            <p className="text-sm mt-1.5" style={{ color: 'var(--text2)' }}>Mirá si tu bot está atendiendo, el resumen del día, pausalo y recibí un aviso si se cae. Funciona en <b>iPhone y Android</b> y se instala desde acá, sin tiendas de apps.</p>
            {info?.android?.disponible && (
              <a href={conOrigen(info.android.url)} className="btn-primary text-sm inline-flex items-center justify-center gap-2 mt-3 w-full">
                <Download size={15} /> Descargar app para Android (.apk){info.android.sizeMB ? <span className="text-xs font-normal opacity-80">({info.android.sizeMB} MB)</span> : null}
              </a>
            )}
            <Link to="/celular" className={`${info?.android?.disponible ? 'btn-secondary' : 'btn-primary'} text-sm inline-flex items-center justify-center gap-2 mt-2 w-full`}>{info?.android?.disponible ? 'O usá la versión web (iPhone y Android)' : 'Abrir la app del celular'} <ArrowRight size={14} /></Link>
            <ul className="text-xs mt-3 space-y-1" style={{ color: 'var(--text2)' }}>
              {info?.android?.disponible && <li><b>Android (app nativa):</b> descargá el archivo y abrilo; el celular te va a pedir permitir instalar desde esta fuente. Es una versión de prueba: para actualizarla, desinstalá la anterior.</li>}
              <li><b>iPhone:</b> abrila en Safari → Compartir → “Agregar a inicio” (queda con su ícono, a pantalla completa).</li>
              {!info?.android?.disponible && <li><b>Android:</b> abrila en Chrome → menú ⋮ → “Instalar app”.</li>}
              <li>Es un control remoto: el bot y tus datos siguen en la PC.</li>
            </ul>
          </div>
        </div>
      )}

      {!compacto && (
        <div className="mt-6">
          <p className="text-sm font-semibold text-white mb-2">Preguntas frecuentes</p>
          <div className="space-y-2">
            {PREGUNTAS.map((p, i) => (
              <div key={i} className="rounded-lg" style={{ background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                <button onClick={() => setAbierta(abierta === i ? null : i)}
                  className="w-full flex items-center justify-between gap-3 text-left px-4 py-3 text-sm text-white">
                  {p.q}
                  <ChevronDown size={16} style={{ transform: abierta === i ? 'rotate(180deg)' : 'none', transition: 'transform .2s', color: 'var(--muted)' }} />
                </button>
                {abierta === i && <p className="px-4 pb-3 text-sm leading-relaxed" style={{ color: 'var(--text2)' }}>{p.a}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
