import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

// Conexión propia a la nube para recibir el código que escanea el celular durante una venta (CAM-028).
// No reutiliza useSocket.js: adentro del escritorio, ese hook apunta al servidor local de la PC
// (loopback, ver desktop/scripts/build-renderer.js), así que nunca vería lo que manda el celular.
const VENTA_SOCKET_URL = 'https://akira-cloud.onrender.com';

export function useVentaEscaneo(userId, alCodigo) {
  const callback = useRef(alCodigo);
  callback.current = alCodigo;

  useEffect(() => {
    if (!userId) return undefined;
    const socket = io(VENTA_SOCKET_URL, {
      auth: (cb) => cb({ token: localStorage.getItem('akira_token') }),
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionAttempts: 10,
      path: '/socket.io',
    });
    const onCodigo = (payload) => {
      const codigo = String(payload?.codigo ?? '').trim();
      if (codigo) callback.current?.(codigo);
    };
    socket.on('venta:codigo', onCodigo);
    return () => { socket.off('venta:codigo', onCodigo); socket.disconnect(); };
  }, [userId]);
}
