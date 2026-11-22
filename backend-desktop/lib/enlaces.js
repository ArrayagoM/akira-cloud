// lib/enlaces.js
// "Compartir con otra app" (CAM-027): el dueño de una cuenta de Akira le da a OTRA aplicación (por ejemplo la del lavadero) permiso de SOLO LECTURA
// sobre una parte de lo que ya subió su PC. Esto es lógica pura (sin base de datos ni red) para poder probarla bien:
//   · el código de vínculo (lo que el dueño le pasa a la otra app): corto, de un solo uso, vence en minutos, se guarda solo su huella;
//   · la llave de acceso (lo que la otra app guarda): larga y al azar, se guarda solo su huella, se puede revocar;
//   · el alcance (qué se comparte) y el recorte de datos: la otra app nunca recibe más de lo que el alcance dice.
'use strict';

const crypto = require('crypto');

// Sin letras que se confunden al leerlas o dictarlas (0/O, 1/I/L).
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LARGO_CODIGO = 8;
const VENCE_CODIGO_MS = 10 * 60 * 1000;
const PREFIJO_LLAVE = 'aklink_';

// Alcances posibles. "contable" = la caja del mes (ingresos, gastos y movimientos) y los deudores. NO incluye la lista completa de clientes,
// ni la agenda, ni el catálogo. Más adelante se pueden sumar otros alcances sin tocar los vínculos que ya existen.
const ALCANCES = {
  contable: { etiqueta: 'Contabilidad: caja del mes y deudores', tipos: ['caja', 'deudores'] },
};

const huella = (texto) => crypto.createHash('sha256').update(String(texto)).digest('hex');

function generarCodigo() {
  let s = '';
  for (let i = 0; i < LARGO_CODIGO; i++) s += ALFABETO[crypto.randomInt(ALFABETO.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

// Lo que escribe la persona (minúsculas, espacios, sin guion) → el formato guardado. null si no tiene la forma de un código.
function normalizarCodigo(v) {
  const s = String(v ?? '').toUpperCase().replace(/[\s-]+/g, '');
  if (s.length !== LARGO_CODIGO) return null;
  for (const c of s) if (!ALFABETO.includes(c)) return null;
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

function generarLlave() { return PREFIJO_LLAVE + crypto.randomBytes(32).toString('base64url'); }

// Saca la llave de "Authorization: Bearer …". null si falta o no tiene la forma de una llave de vínculo (no se consulta la base por basura).
function llaveDeCabecera(h) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(h ?? '').trim());
  if (!m) return null;
  const k = m[1];
  return k.startsWith(PREFIJO_LLAVE) && k.length >= PREFIJO_LLAVE.length + 40 && k.length <= 120 && /^[A-Za-z0-9_-]+$/.test(k.slice(PREFIJO_LLAVE.length)) ? k : null;
}

const alcanceValido = (a) => typeof a === 'string' && Object.prototype.hasOwnProperty.call(ALCANCES, a);
const tiposPermitidos = (alcance) => (alcanceValido(alcance) ? ALCANCES[alcance].tipos : []);

// Qué tipo guardado en la nube alimenta cada tipo que se comparte.
const FUENTE = { caja: 'caja', deudores: 'clientes' };

// Recorta lo guardado a lo que el tipo compartido permite. Los deudores salen del tipo "clientes", pero SIN la lista de clientes.
function recortar(tipo, datos) {
  if (!datos || typeof datos !== 'object') return null;
  if (tipo === 'caja') return { mes: datos.mes || '', resumen: datos.resumen || { ingresos: 0, gastos: 0, resultado: 0 }, movimientos: Array.isArray(datos.movimientos) ? datos.movimientos : [] };
  if (tipo === 'deudores') return { deudores: Array.isArray(datos.deudores) ? datos.deudores : [], totalDeben: Number(datos.totalDeben) || 0 };
  return null;
}

module.exports = { ALCANCES, FUENTE, LARGO_CODIGO, VENCE_CODIGO_MS, PREFIJO_LLAVE, huella, generarCodigo, normalizarCodigo, generarLlave, llaveDeCabecera, alcanceValido, tiposPermitidos, recortar };
