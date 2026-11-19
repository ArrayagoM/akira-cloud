// lib/negocioHoy.js — "Hoy" en la app del celular: cómo viene el día de un vistazo (solo mirar). Lógica sin pantalla, para poder probarla.
// Usa lo que la PC sube cuando el usuario activa "Ver los datos de mi negocio en el celular" (agenda y caja). Horas en Argentina (UTC-3 fijo).

const AR_MS = 3 * 60 * 60 * 1000;
const dos = (n) => String(n).padStart(2, '0');
const ar = (iso) => { if (iso === null || iso === undefined || iso === '') return null; const t = new Date(iso); return Number.isFinite(t.getTime()) ? new Date(t.getTime() - AR_MS) : null; };

export const diaAR = (iso) => { const d = ar(iso); return d ? d.toISOString().slice(0, 10) : ''; };
export const horaAR = (iso) => { const d = ar(iso); return d ? `${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}` : ''; };

const sumar = (lista, tipo) => Math.round(lista.filter((m) => m.tipo === tipo).reduce((s, m) => s + (Number(m.monto) || 0), 0) * 100) / 100;

// Caja del día de hoy (a partir de los movimientos del mes) y, aparte, la del mes. null si todavía no llegó la caja.
export function cajaDeHoy(caja, ahoraISO) {
  if (!caja || !Array.isArray(caja.movimientos)) return null;
  const hoy = diaAR(ahoraISO);
  const deHoy = caja.movimientos.filter((m) => m.fecha === hoy);
  const ingresos = sumar(deHoy, 'ingreso'); const gastos = sumar(deHoy, 'gasto');
  const r = caja.resumen || {};
  return { ingresos, gastos, resultado: Math.round((ingresos - gastos) * 100) / 100, movimientos: deHoy.length, mes: { ingresos: Number(r.ingresos) || 0, gastos: Number(r.gastos) || 0 } };
}

// Estado que se muestra de cada turno: cobrado, pendiente (de pago, si tiene monto) o confirmado.
export function estadoTurno(t) {
  if (t.cobrado) return { texto: 'Cobrado', tono: 'ok' };
  if (t.estado === 'pendiente') return { texto: Number(t.monto) > 0 ? 'Pendiente de pago' : 'Pendiente', tono: 'aviso' };
  return { texto: 'Confirmado', tono: 'neutro' };
}

// "45 min", "1 h", "1 h 30". Vacío si no se sabe.
export function duracionTexto(min) {
  const m = Math.round(Number(min));
  if (!Number.isFinite(m) || m <= 0) return '';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60); const r = m % 60;
  return r ? `${h} h ${r}` : `${h} h`;
}

const METODOS = { mercadopago: 'Mercado Pago', efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', debito: 'Débito', credito: 'Crédito', qr: 'QR', otro: '' };
// Cómo se pagó (solo si ya se cobró). Vacío si no se sabe.
export const metodoTexto = (m) => (Object.prototype.hasOwnProperty.call(METODOS, m) ? METODOS[m] : '');

// De dónde salió el turno.
export const origenTexto = (o) => (o === 'manual' ? 'Cargado a mano' : o === 'bot' ? 'Reservó por WhatsApp' : '');

// Segunda línea de cada turno: el servicio, el puesto (si no es el general) y con quién.
export function lineaServicio(t, cliente) {
  return [t.titulo && t.titulo !== cliente ? t.titulo : '', t.puesto && t.puesto !== 'General' ? t.puesto : '', t.profesional ? `con ${t.profesional}` : ''].filter(Boolean).join(' · ');
}

// Turnos de hoy en orden, cada uno con la hora, si ya terminó, si está en curso y cuál es el próximo (el primero que todavía no empezó).
// También cuántos hay mañana. null si todavía no llegó la agenda.
export function turnosDeHoy(agenda, ahoraISO) {
  if (!agenda || !Array.isArray(agenda.turnos)) return null;
  const hoy = diaAR(ahoraISO); const ahora = new Date(ahoraISO).getTime();
  const manana = diaAR(new Date(new Date(ahoraISO).getTime() + 24 * 3600 * 1000).toISOString());
  const validos = agenda.turnos.filter((t) => t.estado !== 'cancelado' && diaAR(t.inicio) !== '');
  const lista = validos.filter((t) => diaAR(t.inicio) === hoy).sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));
  const fin = (t) => (t.fin ? new Date(t.fin).getTime() : new Date(t.inicio).getTime() + 60 * 60 * 1000);
  const inicio = (t) => new Date(t.inicio).getTime();
  const idxProximo = lista.findIndex((t) => inicio(t) > ahora);
  return {
    turnos: lista.map((t, i) => ({ ...t, hora: horaAR(t.inicio), duracion: duracionTexto(t.duracionMin), metodo: t.cobrado ? metodoTexto(t.metodo) : '', origenTexto: origenTexto(t.origen), terminado: fin(t) < ahora, enCurso: inicio(t) <= ahora && fin(t) >= ahora, proximo: i === idxProximo, estadoTexto: estadoTurno(t) })),
    cantidad: lista.length,
    cobrados: lista.filter((t) => t.cobrado).length,
    manana: validos.filter((t) => diaAR(t.inicio) === manana).length,
  };
}

export const pesos = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
