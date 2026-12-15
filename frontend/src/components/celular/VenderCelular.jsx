import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScanLine } from 'lucide-react';
import Escaner from './Escaner';
import { useSocket } from '../../hooks/useSocket';

const SUB = { color: 'var(--text2, #9aa8b8)' };

// Pestaña "Vender" del celular: convertís el celular en el lector de código de barras de la caja de tu PC.
// Cada código que se lee se manda por el socket de la nube (evento venta:codigo); la PC, si tiene "Vender"
// abierto, lo agrega a la venta en el momento. No pasa por el servidor local de la PC ni por el control remoto.
export default function VenderCelular({ usuario }) {
  const [escaneando, setEscaneando] = useState(false);
  const [ultimo, setUltimo] = useState('');
  const { socket } = useSocket(usuario?._id || usuario?.id);

  const alLeer = (codigo) => {
    socket?.emit('venta:codigo', { codigo });
    setUltimo(codigo);
  };

  return (
    <div>
      {escaneando && <Escaner alLeer={alLeer} alCerrar={() => setEscaneando(false)} continuo titulo="Escaneá los productos de la venta" />}
      <h2 className="text-xl font-bold">Vender</h2>
      <p className="text-sm mb-4" style={SUB}>Convertí este celular en el lector de código de barras de tu PC: abrí "Vender" en tu PC, tocá "Escanear" acá y apuntá a cada producto.</p>

      <div className="card text-center py-8">
        <button type="button" className="btn-primary w-full justify-center" style={{ minHeight: 48 }} onClick={() => setEscaneando(true)}>
          <ScanLine size={18} />Escanear
        </button>
        {!!ultimo && <p className="text-xs mt-3" style={SUB}>Último código leído: {ultimo}</p>}
      </div>

      <div className="card mt-4">
        <p className="font-bold">¿No pasa nada en la PC?</p>
        <p className="text-sm mt-1.5" style={SUB}>En tu PC, en Akira → Vender, tocá "Nueva venta" y dejá esa pantalla abierta: ahí es donde se van a agregar los productos que escanees. Hace falta estar con la misma cuenta (<Link to="/descargar" style={{ color: '#00e87b' }}>akiracloud.lat/descargar</Link> si todavía no la instalaste) y con internet en el celular y en la PC.</p>
      </div>
    </div>
  );
}
