// tests/negocio-hoy.test.js — pestaña "Hoy" de la app del celular: caja de hoy y turnos de hoy de un vistazo, solo para mirar
// (frontend/src/lib/negocioHoy.js y components/celular/HoyNegocio.jsx).
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

function assert(c, m) { if (!c) throw new Error('FAIL: ' + m); console.log('  ✅ ' + m); }
const leer = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', ...p), 'utf8');

(async () => {
  console.log('\n[negocio-hoy] Tests:');
  const N = await import(pathToFileURL(path.resolve(__dirname, '../../frontend/src/lib/negocioHoy.js')).href);
  const AHORA = '2026-11-19T15:30:00.000Z'; // 12:30 en Argentina

  // ── horas y días en Argentina ──
  assert(N.horaAR('2026-11-19T13:00:00.000Z') === '10:00' && N.horaAR('2026-11-19T02:30:00.000Z') === '23:30' && N.diaAR('2026-11-19T02:30:00.000Z') === '2026-11-18', 'hora y día en Argentina (UTC-3): un turno de las 23:30 es del día anterior');
  assert(N.horaAR(null) === '' && N.diaAR('') === '' && N.diaAR(undefined) === '' && N.horaAR('basura') === '', 'una fecha vacía o inválida no rompe ni se toma por 1970');

  // ── caja de hoy ──
  const caja = { mes: '2026-11', resumen: { ingresos: 250000, gastos: 90000 }, movimientos: [
    { fecha: '2026-11-19', tipo: 'ingreso', monto: 12000 }, { fecha: '2026-11-19', tipo: 'ingreso', monto: 8000 }, { fecha: '2026-11-19', tipo: 'gasto', monto: 3500.5 },
    { fecha: '2026-11-18', tipo: 'ingreso', monto: 999 }, { fecha: '2026-11-03', tipo: 'gasto', monto: 15000 },
  ] };
  const c = N.cajaDeHoy(caja, AHORA);
  assert(c.ingresos === 20000 && c.gastos === 3500.5 && c.resultado === 16499.5 && c.movimientos === 3, 'la caja de hoy suma solo los movimientos de hoy (no los de otros días)');
  assert(c.mes.ingresos === 250000 && c.mes.gastos === 90000, 'y trae aparte lo del mes');
  const c0 = N.cajaDeHoy({ ...caja, movimientos: [{ fecha: '2026-11-03', tipo: 'gasto', monto: 15000 }] }, AHORA);
  assert(c0.ingresos === 0 && c0.gastos === 0 && c0.resultado === 0 && c0.movimientos === 0, 'un día sin movimientos queda en cero');
  assert(N.cajaDeHoy(null, AHORA) === null && N.cajaDeHoy({}, AHORA) === null && N.cajaDeHoy({ movimientos: 'x' }, AHORA) === null, 'sin caja todavía → null (no se muestra nada inventado)');
  assert(N.cajaDeHoy({ movimientos: [{ fecha: '2026-11-19', tipo: 'gasto', monto: 'abc' }] }, AHORA).gastos === 0, 'un monto que no es número cuenta como 0');
  assert(N.cajaDeHoy({ movimientos: [{ fecha: '2026-11-19', tipo: 'gasto', monto: 500 }] }, '2026-11-19T01:00:00.000Z').gastos === 0, 'a la 01:00 UTC todavía es el día anterior en Argentina: un gasto del 19 no cuenta como de hoy');

  // ── turnos de hoy ──
  const T = (h, m, extra) => ({ id: `${h}${m}`, inicio: `2026-11-19T${String(h + 3).padStart(2, '0')}:${m}:00.000Z`, fin: `2026-11-19T${String(h + 4).padStart(2, '0')}:${m}:00.000Z`, cliente: 'C' + h, estado: 'confirmado', cobrado: false, ...extra });
  const agenda = { turnos: [
    T(16, '00', { cliente: 'Lucas' }), T(10, '00', { cliente: 'María', cobrado: true }), T(12, '00', { cliente: 'Juan' }), T(13, '30', { cliente: 'Ana', estado: 'pendiente' }),
    T(9, '00', { cliente: 'Cancelado', estado: 'cancelado' }), { ...T(10, '00', { cliente: 'M1' }), inicio: '2026-11-20T13:00:00.000Z' }, { ...T(10, '00', { cliente: 'M2' }), inicio: '2026-11-20T14:00:00.000Z' },
    { ...T(10, '00', { cliente: 'Ayer' }), inicio: '2026-11-18T13:00:00.000Z' }, { cliente: 'Sin fecha', inicio: 'xx' },
  ] };
  const t = N.turnosDeHoy(agenda, AHORA);
  assert(t.turnos.map((x) => x.cliente).join() === 'María,Juan,Ana,Lucas', 'los turnos de hoy salen en orden de hora, sin cancelados, sin otros días y sin fechas inválidas');
  assert(t.turnos.map((x) => x.hora).join() === '10:00,12:00,13:30,16:00', 'cada turno trae su hora en Argentina');
  assert(t.turnos[0].terminado === true && t.turnos[1].terminado === false, 'el de las 10 ya terminó (son las 12:30) y el de las 12 no');
  assert(t.turnos[1].enCurso === true && t.turnos[0].enCurso === false && t.turnos[2].enCurso === false, 'el de las 12 está en curso');
  assert(t.turnos.filter((x) => x.proximo).map((x) => x.cliente).join() === 'Ana', 'el próximo es el primero que todavía no empezó (Ana, 13:30), no el que está en curso');
  assert(t.cantidad === 4 && t.cobrados === 1 && t.manana === 2, '4 turnos hoy, 1 cobrado y 2 mañana');
  assert(t.turnos[0].estadoTexto.texto === 'Cobrado' && t.turnos[2].estadoTexto.texto === 'Pendiente' && t.turnos[3].estadoTexto.texto === 'Confirmado', 'el estado de cada turno: cobrado, pendiente o confirmado');
  assert(N.estadoTurno({ estado: 'pendiente', monto: 8000 }).texto === 'Pendiente de pago' && N.estadoTurno({ estado: 'pendiente', monto: 0 }).texto === 'Pendiente', 'un turno pendiente con monto se muestra como "Pendiente de pago"');
  assert(N.duracionTexto(45) === '45 min' && N.duracionTexto(60) === '1 h' && N.duracionTexto(90) === '1 h 30' && N.duracionTexto(0) === '' && N.duracionTexto('x') === '' && N.duracionTexto(undefined) === '', 'la duración: 45 min, 1 h, 1 h 30, y vacío si no se sabe');
  assert(N.metodoTexto('mercadopago') === 'Mercado Pago' && N.metodoTexto('efectivo') === 'Efectivo' && N.metodoTexto('otro') === '' && N.metodoTexto('inventado') === '' && N.metodoTexto('constructor') === '' && N.metodoTexto(undefined) === '', 'cómo se pagó: nombre legible; lo desconocido (incluso "constructor") queda vacío');
  assert(N.origenTexto('bot') === 'Reservó por WhatsApp' && N.origenTexto('manual') === 'Cargado a mano' && N.origenTexto('x') === '', 'de dónde salió el turno');
  assert(N.lineaServicio({ titulo: 'Pulido', puesto: 'Box 2', profesional: 'Carlos' }, 'Juan') === 'Pulido · Box 2 · con Carlos' && N.lineaServicio({ titulo: 'Juan', puesto: 'General' }, 'Juan') === '' && N.lineaServicio({ titulo: 'Corte', puesto: 'General' }, 'Ana') === 'Corte', 'la segunda línea: servicio, puesto (si no es el general) y con quién; no repite el nombre del cliente');
  const rico = N.turnosDeHoy({ turnos: [{ inicio: '2026-11-19T13:00:00.000Z', fin: '2026-11-19T14:30:00.000Z', duracionMin: 90, cliente: 'María', cobrado: true, metodo: 'mercadopago', origen: 'bot', monto: 12000, estado: 'confirmado' }, { inicio: '2026-11-19T18:00:00.000Z', cliente: 'Luis', metodo: 'efectivo', origen: 'manual', estado: 'confirmado' }] }, AHORA).turnos;
  assert(rico[0].duracion === '1 h 30' && rico[0].metodo === 'Mercado Pago' && rico[0].origenTexto === 'Reservó por WhatsApp', 'cada turno trae su duración, cómo se pagó y de dónde salió');
  assert(rico[1].metodo === '' && rico[1].origenTexto === 'Cargado a mano', 'el método de pago solo se muestra si el turno ya se cobró');
  const sinTurnos = N.turnosDeHoy({ turnos: [] }, AHORA);
  assert(sinTurnos.cantidad === 0 && sinTurnos.turnos.length === 0 && sinTurnos.manana === 0, 'sin turnos hoy: lista vacía (la pantalla dice "No hay turnos para hoy")');
  assert(N.turnosDeHoy(null, AHORA) === null && N.turnosDeHoy({}, AHORA) === null, 'sin agenda todavía → null');
  const tarde = N.turnosDeHoy(agenda, '2026-11-19T23:00:00.000Z'); // 20:00 AR: ya terminaron todos
  assert(tarde.turnos.every((x) => x.terminado) && tarde.turnos.every((x) => !x.proximo && !x.enCurso), 'cuando ya terminaron todos no queda ni próximo ni en curso');
  const sinFin = N.turnosDeHoy({ turnos: [{ inicio: '2026-11-19T15:00:00.000Z', cliente: 'Sin fin', estado: 'confirmado' }] }, AHORA);
  assert(sinFin.turnos[0].enCurso === true, 'un turno sin hora de fin se toma de una hora');
  assert(!JSON.stringify(agenda).includes('estadoTexto'), 'el cálculo no modifica los datos originales');
  assert(N.pesos(16499.5) === '$' + (16500).toLocaleString('es-AR') && N.pesos('x') === '$0', 'los montos se muestran como pesos enteros');

  // ── pantalla ──
  const comp = leer('frontend', 'src', 'components', 'celular', 'HoyNegocio.jsx');
  assert(/api\.get\('\/mobile\/datos', \{ params: \{ tipo: 'agenda' \} \}\)/.test(comp) && /tipo: 'caja'/.test(comp), 'pide la agenda y la caja a /mobile/datos');
  assert(/Promise\.allSettled/.test(comp) && /if \(datos === undefined \|\| datos === null\) return null;/.test(comp), 'si el servidor todavía no tiene esto (o falla), no muestra nada y quedan los números de siempre');
  assert(/Mirá la caja y los turnos de hoy/.test(comp) && /Ver los datos de mi negocio en el celular/.test(comp), 'si la función no está activada en la PC, lo explica en una línea');
  assert(/setInterval/.test(comp) && /document\.visibilityState/.test(comp) && /30 \* 1000/.test(comp), 'se actualiza cada 30 segundos solo mientras la pantalla se ve');
  assert(!/api\.(put|post|delete|patch)/.test(comp) && !/onClick/.test(comp), 'es solo para mirar: no tiene ninguna acción que cambie algo');
  assert(/x\.detalle/.test(comp) && /pesos\(x\.monto\)/.test(comp) && /x\.duracion/.test(comp) && /lineaServicio/.test(comp) && /tel:/.test(comp), 'cada turno muestra descripción, precio, duración, servicio y un enlace para llamar');
  const cel = leer('frontend', 'src', 'pages', 'CelularPage.jsx');
  assert(/texto: 'Hoy'/.test(cel) && /<HoyNegocio \/>/.test(cel), 'la pestaña "Hoy" de la app del celular muestra la vista nueva, antes de los números');
  console.log('✅ negocio-hoy: OK');
})().catch((e) => { console.error(e.message); process.exit(1); });
