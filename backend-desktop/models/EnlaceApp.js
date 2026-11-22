// models/EnlaceApp.js
// Vínculo de solo lectura entre una cuenta de Akira y otra aplicación (CAM-027, ver lib/enlaces.js). Nunca se guarda el código ni la llave:
// solo su huella (sha256). El administrador de Akira no ve los datos compartidos ni puede crear vínculos por el usuario.
'use strict';

const mongoose = require('mongoose');

const EnlaceAppSchema = new mongoose.Schema(
  {
    userId:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    alcance:      { type: String, required: true },                                   // clave de ALCANCES (hoy: "contable")
    estado:       { type: String, enum: ['pendiente', 'activo', 'revocado'], default: 'pendiente' },
    app:          { type: String, default: '' },                                      // cómo se llama la otra app (la informa ella al canjear el código)
    codigoHash:   { type: String, default: '', index: true },                         // solo mientras está pendiente
    llaveHash:    { type: String, default: '', index: true },                         // solo cuando está activo
    expira:       { type: Date, index: { expires: 0 } },                              // TTL: solo existe mientras está pendiente (al canjear se quita)
    vinculadoEn:  { type: Date, default: null },
    ultimoUso:    { type: Date, default: null },
    revocadoEn:   { type: Date, default: null },
  },
  { timestamps: true, collection: 'enlaces_app' },
);

module.exports = mongoose.model('EnlaceApp', EnlaceAppSchema);
