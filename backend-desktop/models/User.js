// models/User.js
'use strict';

const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');

const UserSchema = new mongoose.Schema(
  {
    nombre:    { type: String, required: true, trim: true, maxlength: 100 },
    apellido:  { type: String, trim: true, maxlength: 100, default: '' },
    email:     {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Email inválido'],
    },
    password: {
      type: String,
      minlength: 8,
      select: false, // nunca retornar password en queries
    },
    celular:  { type: String, trim: true, default: '' },
    pais:     { type: String, trim: true, default: 'Argentina' },
    direccion: { type: String, trim: true, default: '' },
    // De dónde vino el registro (tiktok, facebook, web, etc.), tomado del `?r=` del enlace que trajo a la persona. 'directo' = sin parámetro.
    origen:   { type: String, trim: true, maxlength: 30, default: 'directo' },

    auth_provider: {
      type: String,
      enum: ['local', 'google', 'facebook'],
      default: 'local',
    },
    googleId:   { type: String, sparse: true },
    facebookId: { type: String, sparse: true },
    avatar:     { type: String, default: '' },

    rol: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },

    // Verificación del email (ver lib/seguridad-cuentas.js). Sin default a propósito: las cuentas anteriores (campo ausente) se consideran
    // verificadas; las nuevas por email y contraseña nacen con false y se confirman con un código de 6 dígitos que llega al mail.
    emailVerificado:   { type: Boolean },
    emailVerificadoEn: { type: Date },
    verifCodigoHash:   { type: String, select: false },   // hash del código (nunca el código)
    verifExpira:       { type: Date, select: false },
    verifIntentos:     { type: Number, default: 0, select: false },
    verifEnviadoEn:    { type: Date, select: false },
    verifPedidoEn:     { type: Date, select: false },      // cuándo se envió el formulario de registro (para no pisar un alta reciente)

    status: {
      type: String,
      enum: ['activo', 'bloqueado', 'pendiente'],
      default: 'activo',
    },

    // Suscripción
    plan: {
      type: String,
      enum: ['trial', 'basico', 'pro', 'agencia', 'admin'],
      default: 'trial',
    },
    planPeriodo: {
      type: String,
      enum: ['mensual', 'anual', null],
      default: null,
    },
    // Prueba gratis por USO (ver lib/prueba.js): 7 días de uso real; trialExpira es el TOPE por calendario (60 días desde el alta).
    // Las cuentas viejas (sin trialModeloUso) siguen con la regla de calendario hasta que se las migra.
    trialExpira: { type: Date, default: () => new Date(Date.now() + 60 * 24 * 60 * 60 * 1000) },
    // Sin default a propósito: Mongoose rellena los defaults al leer, y las cuentas viejas NO deben pasar solas al modelo nuevo.
    // Las cuentas nuevas lo reciben en el pre('validate') de más abajo; las viejas, al migrarlas (POST /api/admin/prueba/migrar).
    trialModeloUso:    { type: Boolean },
    trialDiasUso:      { type: Number, default: 0 },
    trialUltimoDiaUso: { type: String, default: '' },
    trialReactivado:   { type: Date, default: null },
    planExpira:  { type: Date },

    // Cupo de mensajes/mes (ver config/planes.js + services/bot/quota.service.js).
    // mesContadorMensajes en formato "YYYY-MM" — al cambiar de mes, el contador
    // se resetea solo la primera vez que llega un mensaje ese mes nuevo.
    mensajesMes:         { type: Number, default: 0 },
    mesContadorMensajes: { type: String, default: '' },

    // Estado del bot (slot 0 — backward compat)
    botActivo:    { type: Boolean, default: false },
    botConectado: { type: Boolean, default: false },

    // Cuentas WhatsApp múltiples (plan Agencia: hasta 5 slots)
    cuentasWA: {
      type: [{
        slot:      { type: Number, required: true, min: 0, max: 4 },
        nombre:    { type: String, default: '' },
        activo:    { type: Boolean, default: false },
        conectado: { type: Boolean, default: false },
      }],
      default: [],
    },

    // Metadatos
    ultimoLogin: { type: Date },
    ipUltimoLogin: { type: String },
    loginCount:  { type: Number, default: 0 },
    loginFailedCount:    { type: Number, default: 0 },
    loginLockedUntil:    { type: Date,   default: null },
    tokenVersion:        { type: Number, default: 0 },
    bloqueadoPor: { type: String }, // motivo del bloqueo

    resetPasswordToken:   { type: String,  select: false },
    resetPasswordExpires: { type: Date,    select: false },

    // Testers
    esTester: { type: Boolean, default: false },

    // Alertas operativas por email (el bot se cayó / volvió). Se pueden apagar desde la app.
    alertas: {
      email: { type: Boolean, default: true },
      push:  { type: Boolean, default: true }, // notificaciones al celular (app móvil)
    },

    // Qué números del resumen del negocio quiere VER (ids de lib/resumen-negocio.js GRUPOS). Sin definir = todos.
    resumenVer: { type: [String], default: undefined },

    // Emails de novedades (instalador, actualizaciones). false = pidió la baja.
    novedadesActivas: { type: Boolean, default: true },
    novedadesEnviadas: { type: Object, default: undefined }, // campaña → fecha de envío (evita duplicados)

    // Sistema de referidos
    codigoReferido:      { type: String, unique: true, sparse: true }, // código propio para compartir
    codigoReferidoUsado: { type: String, default: '' },                // código que usó al registrarse
    creditoReferidos:    { type: Number, default: 0 },                 // ARS acumulados por referidos
    descuentoReferido:   { type: Number, default: 0 },                 // descuento pendiente por haber sido referido (5000)
    // Dónde cobra sus comisiones de afiliado: alias o CVU/CBU que carga él mismo (lib/referidos.js lo valida)
    cuentaCobro: {
      tipo:         { type: String, enum: ['alias', 'cvu', ''], default: '' },
      valor:        { type: String, default: '' },
      actualizadoEn: { type: Date },
    },

    // Pagos de Mercado Pago ya aplicados a este usuario (los últimos 100): un mismo pago activa el plan una sola vez
    pagosMpProcesados:   { type: [String], default: [], select: false },

    // Cobro con Stripe (clientes del exterior). El cliente de Stripe lo crea el servidor y queda atado a este usuario: los avisos
    // de pago (webhook) se buscan por este id, no por lo que diga el texto de un pedido.
    stripeCustomerId:     { type: String, unique: true, sparse: true, select: false },
    stripeSubscriptionId: { type: String, default: '', select: false },
    stripeEstado:         { type: String, default: '', select: false },     // active | past_due | canceled | unpaid ...
    stripeCancelaAlFinal: { type: Boolean, default: false, select: false },  // pidió cancelar: sigue activo hasta que termine lo pagado
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        delete ret.password;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// ── Índices ──────────────────────────────────────────────────
// email ya tiene unique:true en el schema — no duplicar índice aquí
UserSchema.index({ rol: 1, status: 1 });
UserSchema.index({ createdAt: -1 });
UserSchema.index({ plan: 1, status: 1 });
UserSchema.index({ botActivo: 1 });

// ── Hooks ────────────────────────────────────────────────────
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password') || !this.password) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// ── Métodos ──────────────────────────────────────────────────
UserSchema.pre('validate', function () { if (this.isNew && this.trialModeloUso === undefined) this.trialModeloUso = true; });

UserSchema.methods.compararPassword = async function (candidato) {
  if (!this.password) return false;
  return bcrypt.compare(candidato, this.password);
};

UserSchema.methods.planVigente = function () {
  if (this.esTester) return true; // testers: siempre activo sin pagar
  if (this.rol === 'admin' || this.plan === 'admin') return true; // admin: siempre activo
  if (this.plan === 'trial') return require('../lib/prueba').vigenciaTrial(this).vigente;
  if (this.planExpira) return this.planExpira > new Date();
  return false;
};

UserSchema.virtual('nombreCompleto').get(function () {
  return `${this.nombre} ${this.apellido}`.trim();
});

UserSchema.statics.generarCodigoReferido = function (nombre) {
  const base = (nombre || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'USER';
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${base}-${rand}`;
};

// Genera un codigoReferido garantizado único (reintenta ante colisión).
// Fuente única para los 5 lugares donde se crea o completa una cuenta:
// /register, /generar-codigo, OAuth Google, OAuth Facebook y
// scripts/seedAdmin.js — antes cada uno repetía su propio loop, y dos
// de ellos (OAuth, seedAdmin) directamente no lo generaban.
UserSchema.statics.generarCodigoUnico = async function (nombre) {
  let codigo = this.generarCodigoReferido(nombre);
  while (await this.exists({ codigoReferido: codigo })) {
    codigo = this.generarCodigoReferido(nombre);
  }
  return codigo;
};

module.exports = mongoose.model('User', UserSchema);
