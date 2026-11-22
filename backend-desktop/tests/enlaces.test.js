// tests/enlaces.test.js — "Compartir con otra app" (CAM-027): código de vínculo, llave de acceso, recorte de datos y revocación.
// Modelos y base simulados en memoria: nada toca una base ni un servicio real.
'use strict';
process.env.JWT_SECRET = 'secreto-de-prueba-largo-largo-largo-123';
const E = require('../lib/enlaces');
const { assert, inyectar, logCapturado, limiteFalso, servir, fijarIp, consulta } = require('./_ayuda');

inyectar('config/logger.js', logCapturado());
inyectar('models/Limite.js', limiteFalso());

const U1 = 'aaaaaaaaaaaaaaaaaaaaaaaa'; const U2 = 'bbbbbbbbbbbbbbbbbbbbbbbb'; const U3 = 'cccccccccccccccccccccccc';
const SESIONES = { dueno: { _id: U1, status: 'activo' }, otro: { _id: U2, status: 'activo' } };
// requireAuth llama next() dentro del callback: lo resolvemos aparte para no depender de passport
inyectar('middleware/auth.js', {
  requireAuth: (req, res, next) => { const u = SESIONES[req.headers['x-test-sesion']]; if (!u) return res.status(401).json({ error: 'Token inválido o expirado' }); req.user = u; next(); },
  requireAdmin: (_q, _r, n) => n(), generarJWT: () => 't',
});

// ── Enlaces en memoria ──
let enlaces = []; let n = 0;
const hex = () => (++n).toString(16).padStart(24, '0');
const coincide = (e, f) => Object.entries(f).every(([k, v]) => {
  if (k === 'expira') return e.expira && v.$gt ? new Date(e.expira) > v.$gt : false;
  if (k === 'estado' && v && v.$ne !== undefined) return e.estado !== v.$ne;
  if (k === 'userId' || k === '_id') return String(e[k]) === String(v);
  return e[k] === v;
});
class FakeEnlace {
  constructor(d) { Object.assign(this, { estado: 'pendiente', app: '', codigoHash: '', llaveHash: '', vinculadoEn: null, ultimoUso: null, revocadoEn: null, createdAt: new Date() }, d); this._id = hex(); }
  async save() { return this; }
  static async create(d) { const e = new FakeEnlace(d); enlaces.push(e); return e; }
  static find(f) { return consulta(enlaces.filter((e) => coincide(e, f))); }
  static async countDocuments(f) { return enlaces.filter((e) => coincide(e, f)).length; }
  static async deleteMany(f) { const antes = enlaces.length; enlaces = enlaces.filter((e) => !coincide(e, f)); return { deletedCount: antes - enlaces.length }; }
  static async findOne(f) { return enlaces.find((e) => coincide(e, f)) || null; }
  static async findOneAndUpdate(f, upd) { const e = enlaces.find((x) => coincide(x, f)); if (!e) return null; Object.assign(e, upd.$set || {}); for (const k of Object.keys(upd.$unset || {})) delete e[k]; return e; }
  static async updateOne(f, upd) { const e = enlaces.find((x) => coincide(x, f)); if (e) { Object.assign(e, upd.$set || {}); for (const k of Object.keys(upd.$unset || {})) delete e[k]; } return { matchedCount: e ? 1 : 0 }; }
}
inyectar('models/EnlaceApp.js', FakeEnlace);

let usuarios = { [U1]: { nombre: 'brian', status: 'activo', email: 'privado@x.com' }, [U2]: { nombre: 'otro', status: 'activo' }, [U3]: { nombre: 'bloq', status: 'bloqueado' } };
inyectar('models/User.js', { findById: (id) => consulta(usuarios[String(id)] ? { _id: id, ...usuarios[String(id)] } : null) });
const dispositivos = [{ userId: U1, deviceId: 'dev-A', nombre: 'hp-gustavo', activo: true, revocado: false }];
inyectar('models/Device.js', { find: (q) => Promise.resolve(dispositivos.filter((d) => String(d.userId) === String(q.userId) && d.activo === q.activo && d.revocado === q.revocado)) });
const CAJA = { mes: '2026-11', resumen: { ingresos: 100000, gastos: 30000, resultado: 70000 }, movimientos: [{ fecha: '2026-11-10', tipo: 'ingreso', monto: 100000, categoria: 'Lavado', detalle: 'Auto', metodo: 'efectivo', origen: 'manual' }], extraNoPedido: 'x' };
const CLIENTES = { clientes: [{ nombre: 'Cliente Secreto', telefono: '221000' }], deudores: [{ nombre: 'Deudor', telefono: '221111', saldo: 5000, dias: 12 }], totalDeben: 5000 };
let guardados = [{ userId: U1, deviceId: 'dev-A', tipo: 'caja', cifrado: 'enc:' + JSON.stringify(CAJA), actualizadoEn: new Date('2026-11-22T10:00:00Z') }, { userId: U1, deviceId: 'dev-A', tipo: 'clientes', cifrado: 'enc:' + JSON.stringify(CLIENTES), actualizadoEn: new Date('2026-11-22T10:00:00Z') }];
inyectar('models/DatosNegocio.js', { find: (q) => ({ select: () => Promise.resolve(guardados.filter((d) => String(d.userId) === String(q.userId) && d.tipo === q.tipo)) }) });
inyectar('services/crypto.service.js', { decrypt: (s) => String(s).replace(/^enc:/, ''), encrypt: (s) => 'enc:' + s });

(async () => {
  console.log('\n[enlaces] Tests:');

  // ── lógica pura ──
  const c = E.generarCodigo();
  assert(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(c), 'el código tiene 8 letras/números sin caracteres confusos (0/O, 1/I/L), con guion');
  assert(new Set(Array.from({ length: 50 }, E.generarCodigo)).size === 50, 'los códigos son distintos entre sí');
  assert(E.normalizarCodigo(c.toLowerCase().replace('-', ' ')) === c && E.normalizarCodigo(` ${c} `) === c, 'acepta el código en minúsculas, con espacio o sin guion');
  assert(E.normalizarCodigo('ABC') === null && E.normalizarCodigo('0000-1111') === null && E.normalizarCodigo(undefined) === null && E.normalizarCodigo({}) === null, 'rechaza lo que no tiene forma de código');
  const k = E.generarLlave();
  assert(k.startsWith('aklink_') && k.length > 45 && E.llaveDeCabecera(`Bearer ${k}`) === k, 'la llave es larga y se lee de "Authorization: Bearer"');
  assert(E.llaveDeCabecera('Bearer eyJhbGciOi.JWT.comun') === null && E.llaveDeCabecera('Bearer aklink_corta') === null && E.llaveDeCabecera('') === null && E.llaveDeCabecera(`Basic ${k}`) === null, 'una sesión común (JWT), una llave corta o sin Bearer no se aceptan como llave');
  assert(E.huella('a') === E.huella('a') && E.huella('a') !== E.huella('b') && E.huella('a').length === 64, 'la huella es estable y de 64 caracteres');
  assert(E.tiposPermitidos('contable').join() === 'caja,deudores' && E.tiposPermitidos('agenda').length === 0 && E.alcanceValido('constructor') === false && E.alcanceValido('contable'), 'alcance contable = caja + deudores; un alcance inventado (o "constructor") no existe');
  assert(!('extraNoPedido' in E.recortar('caja', CAJA)) && E.recortar('deudores', CLIENTES).deudores.length === 1 && !('clientes' in E.recortar('deudores', CLIENTES)), 'recortar: la caja sin campos de más; los deudores sin la lista de clientes');
  assert(E.recortar('agenda', CAJA) === null && E.recortar('caja', null) === null, 'recortar: tipo no permitido o sin datos → null');

  const api = await servir('/api/enlaces', require('../routes/enlaces.routes'), { antes: [fijarIp] });
  const dueno = { 'x-test-sesion': 'dueno' };

  // ── lado del dueño ──
  for (const [metodo, ruta] of [['GET', '/'], ['POST', '/codigo'], ['DELETE', '/' + 'a'.repeat(24)]]) {
    const r = await api.llamar(ruta, { metodo, cuerpo: metodo === 'POST' ? {} : undefined });
    assert(r.status === 401, `${metodo} ${ruta === '/' ? '/' : ruta.slice(0, 8)}… sin sesión: 401`);
  }
  let r = await api.llamar('/codigo', { metodo: 'POST', cuerpo: { alcance: 'agenda' }, headers: dueno });
  assert(r.status === 400, 'pedir un alcance que no existe: 400');
  r = await api.llamar('/codigo', { metodo: 'POST', cuerpo: {}, headers: dueno });
  assert(r.status === 201 && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(r.body.codigo) && r.body.alcance === 'contable' && new Date(r.body.venceEn) > new Date(), 'el dueño pide un código: 201, alcance contable por defecto y fecha de vencimiento');
  const codigo1 = r.body.codigo;
  assert(enlaces.length === 1 && enlaces[0].codigoHash === E.huella(codigo1) && JSON.stringify(enlaces[0]).indexOf(codigo1) === -1, 'en la base queda la huella del código, nunca el código');
  const vence = new Date(enlaces[0].expira).getTime() - Date.now();
  assert(vence > 9 * 60e3 && vence <= 10 * 60e3, 'el código vence a los 10 minutos');
  r = await api.llamar('/codigo', { metodo: 'POST', cuerpo: {}, headers: dueno });
  assert(r.status === 201 && enlaces.filter((e) => e.estado === 'pendiente').length === 1 && enlaces[0].codigoHash !== E.huella(codigo1), 'un código nuevo reemplaza al anterior sin usar (no se acumulan)');
  const codigo = r.body.codigo;

  // ── canje ──
  r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo: 'ABCD-EFGH', app: 'x' } });
  assert(r.status === 400 && r.body.error === 'Código inválido o vencido', 'un código que no existe: 400 con mensaje genérico');
  r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo: 'basura' } });
  assert(r.status === 400, 'algo que no tiene forma de código: 400');
  r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo: codigo.toLowerCase(), app: '  Protección\u0000 Detailing  ' } });
  assert(r.status === 200 && r.body.llave.startsWith('aklink_') && r.body.alcance === 'contable' && r.body.tipos.join() === 'caja,deudores' && r.body.cuenta.nombre === 'brian', 'canjear el código: devuelve la llave, el alcance y el nombre de la cuenta');
  assert(!('email' in r.body.cuenta) && !JSON.stringify(r.body).includes('privado@x.com'), 'no se le da a la otra app el email del dueño');
  const llave = r.body.llave; const id = r.body.enlaceId;
  const act = enlaces.find((e) => e.estado === 'activo');
  assert(act.llaveHash === E.huella(llave) && act.codigoHash === '' && act.expira === undefined && act.app === 'Protección Detailing' && JSON.stringify(enlaces).indexOf(llave) === -1, 'queda solo la huella de la llave, el código se invalida, el vencimiento se quita y el nombre de la app se limpia');
  r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo } });
  assert(r.status === 400, 'un código se usa una sola vez');
  // vencido
  r = await api.llamar('/codigo', { metodo: 'POST', cuerpo: {}, headers: dueno });
  const vencido = r.body.codigo; enlaces.find((e) => e.estado === 'pendiente').expira = new Date(Date.now() - 1000);
  r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo: vencido } });
  assert(r.status === 400, 'un código vencido no sirve');

  // ── lectura con la llave ──
  const conLlave = { Authorization: `Bearer ${llave}` };
  r = await api.llamar('/datos?tipo=caja');
  assert(r.status === 401, 'leer datos sin llave: 401');
  r = await api.llamar('/datos?tipo=caja', { headers: { Authorization: 'Bearer aklink_' + 'x'.repeat(43) } });
  assert(r.status === 401, 'leer con una llave que no existe: 401');
  r = await api.llamar('/estado', { headers: conLlave });
  assert(r.status === 200 && r.body.ok && r.body.tipos.join() === 'caja,deudores', 'estado del vínculo: vivo y qué comparte');
  r = await api.llamar('/datos?tipo=caja', { headers: conLlave });
  assert(r.status === 200 && r.body.pcs.length === 1 && r.body.pcs[0].nombre === 'hp-gustavo' && r.body.pcs[0].datos.resumen.resultado === 70000 && r.body.pcs[0].datos.movimientos.length === 1, 'la caja del mes llega con el resumen y los movimientos');
  assert(!('extraNoPedido' in r.body.pcs[0].datos) && !JSON.stringify(r.body).includes('dev-A') && r.body.pcs[0].pcId.length === 12, 'no salen campos de más ni el identificador interno de la PC');
  r = await api.llamar('/datos?tipo=deudores', { headers: conLlave });
  assert(r.status === 200 && r.body.pcs[0].datos.deudores[0].saldo === 5000 && r.body.pcs[0].datos.totalDeben === 5000, 'los deudores llegan con su saldo');
  assert(!JSON.stringify(r.body).includes('Cliente Secreto') && !('clientes' in r.body.pcs[0].datos), 'la lista completa de clientes NO se comparte');
  for (const t of ['clientes', 'agenda', 'catalogo', '', 'caja,deudores']) { r = await api.llamar('/datos?tipo=' + encodeURIComponent(t), { headers: conLlave }); assert(r.status === 400, `tipo "${t}" fuera del alcance: 400`); }
  guardados = [];
  r = await api.llamar('/datos?tipo=caja', { headers: conLlave });
  assert(r.status === 200 && r.body.pcs.length === 0, 'si la PC no subió la caja: lista vacía (no falla)');
  guardados = [{ userId: U1, deviceId: 'dev-A', tipo: 'caja', cifrado: 'enc:{roto', actualizadoEn: new Date() }];
  r = await api.llamar('/datos?tipo=caja', { headers: conLlave });
  assert(r.status === 200 && r.body.pcs.length === 0, 'un dato ilegible se ignora sin romper');

  // ── la sesión común no sirve como llave, y la llave no sirve como sesión ──
  r = await api.llamar('/datos?tipo=caja', { headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.firma' } });
  assert(r.status === 401, 'un JWT de sesión no sirve para leer datos compartidos');
  r = await api.llamar('/', { headers: conLlave });
  assert(r.status === 401, 'la llave del vínculo no sirve como sesión del dueño');

  // ── listar y revocar ──
  r = await api.llamar('/', { headers: dueno });
  assert(r.status === 200 && r.body.vinculos.some((v) => v.id === id && v.estado === 'activo' && v.app === 'Protección Detailing') && !JSON.stringify(r.body).includes('Hash') && r.body.alcances[0].clave === 'contable', 'el dueño ve sus vínculos (sin huellas) y los alcances disponibles');
  r = await api.llamar('/' + id, { metodo: 'DELETE', headers: { 'x-test-sesion': 'otro' } });
  assert(r.status === 404 && enlaces.find((e) => String(e._id) === id).estado === 'activo', 'otro usuario no puede revocar el vínculo ajeno');
  r = await api.llamar('/nada', { metodo: 'DELETE', headers: dueno });
  assert(r.status === 401 || r.status === 404, 'un id con mala forma no llega a la base');
  r = await api.llamar('/' + id, { metodo: 'DELETE', headers: dueno });
  assert(r.status === 200, 'el dueño revoca su vínculo');
  r = await api.llamar('/datos?tipo=caja', { headers: conLlave });
  assert(r.status === 401, 'revocado: la llave deja de funcionar en el acto');
  r = await api.llamar('/', { headers: dueno });
  assert(!r.body.vinculos.some((v) => v.id === id), 'el vínculo revocado ya no se lista');
  r = await api.llamar('/' + id, { metodo: 'DELETE', headers: dueno });
  assert(r.status === 404, 'revocar dos veces: 404');

  // ── la otra app se desvincula sola ──
  r = await api.llamar('/codigo', { metodo: 'POST', cuerpo: {}, headers: dueno });
  r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo: r.body.codigo, app: 'Otra' } });
  const llave2 = { Authorization: `Bearer ${r.body.llave}` };
  r = await api.llamar('/yo', { metodo: 'DELETE', headers: llave2 });
  assert(r.status === 200, 'la otra app puede desvincularse');
  r = await api.llamar('/estado', { headers: llave2 });
  assert(r.status === 401, 'después de desvincularse, la llave no sirve');

  // ── cuenta bloqueada ──
  enlaces.push(Object.assign(new FakeEnlace({ userId: U3, alcance: 'contable', estado: 'activo', llaveHash: E.huella('aklink_' + 'b'.repeat(43)) })));
  r = await api.llamar('/datos?tipo=caja', { headers: { Authorization: 'Bearer aklink_' + 'b'.repeat(43) } });
  assert(r.status === 403, 'si la cuenta de Akira está bloqueada, no se entregan datos');

  // ── topes ──
  enlaces = [];
  for (let i = 0; i < 5; i++) enlaces.push(new FakeEnlace({ userId: U2, alcance: 'contable', estado: 'activo', llaveHash: 'h' + i }));
  r = await api.llamar('/codigo', { metodo: 'POST', cuerpo: {}, headers: { 'x-test-sesion': 'otro' } });
  assert(r.status === 409, 'tope de 5 vínculos activos por cuenta: 409');
  let ultimo = 0;
  for (let i = 0; i < 20; i++) { r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo: 'ABCD-EFGH' }, headers: { 'x-test-ip': '7.7.7.7' } }); ultimo = r.status; }
  assert(ultimo === 429 && r.body.error && /Demasiados intentos/.test(r.body.error), 'probar muchos códigos desde la misma IP: 429 (no se puede adivinar un código)');
  r = await api.llamar('/canjear', { metodo: 'POST', cuerpo: { codigo: 'ABCD-EFGH' }, headers: { 'x-test-ip': '8.8.8.8' } });
  assert(r.status === 400, 'otra IP no queda bloqueada por la anterior');

  await api.cerrar();
  console.log('✅ enlaces: OK');
})().catch((e) => { console.error(e); process.exit(1); });
