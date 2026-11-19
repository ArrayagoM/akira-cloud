// scripts/generar-clave-android.js
// Crea la CLAVE DE FIRMA FIJA de la app de Android de Akira (una sola vez en la vida del proyecto).
// Con esta clave cada .apk nuevo se instala ENCIMA del anterior y la app puede actualizarse sola. Si la clave se pierde o cambia,
// quien tenga la app instalada tendrá que desinstalarla una vez más: por eso hay que GUARDAR LA CARPETA que crea este script
// (un pendrive, el gestor de contraseñas…), nunca subirla a GitHub ni mandarla por mail.
//
// Uso (no necesita Java ni Android Studio):
//   node scripts/generar-clave-android.js "C:\Users\TU-USUARIO\Desktop\Akira-clave-android"
//
// Crea en esa carpeta:
//   akira-release.p12          la clave (guardala en lugar seguro)
//   LEEME-SECRETOS.txt         las 4 contraseñas/valores para cargar en GitHub (Settings → Secrets and variables → Actions)
// y muestra en pantalla solo la huella pública del certificado (SHA-256), que no es secreta.
//
// Usa OpenSSL si está disponible (viene con Git para Windows): clave de curva elíptica P-256, mucho más corta que RSA, así el secreto
// ANDROID_KEYSTORE_B64 mide la mitad. Si no hay OpenSSL usa node-forge (clave RSA 2048, se instala sola en una carpeta temporal).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ALIAS = 'akira';
const VALIDEZ_ANIOS = 30; // Android pide que el certificado dure al menos hasta 2033

function cargarForge() {
  try { return require('node-forge'); } catch { /* se instala abajo */ }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'akira-forge-'));
  console.log('Instalando node-forge en una carpeta temporal…');
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-save', '--silent', '--prefix', tmp, 'node-forge@1.3.1'], { stdio: 'inherit', shell: process.platform === 'win32' });
  return require(path.join(tmp, 'node_modules', 'node-forge'));
}

const contrasena = () => crypto.randomBytes(12).toString('base64url'); // 16 caracteres sin símbolos raros (96 bits al azar)

// ── Con OpenSSL: curva elíptica P-256 (certificado y clave chicos). Devuelve null si no hay OpenSSL o algo falla. ──
function buscarOpenSSL() {
  const candidatos = ['openssl', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', '/mingw64/bin/openssl'];
  for (const c of candidatos) { try { execFileSync(c, ['version'], { stdio: 'ignore' }); return c; } catch { /* probar el siguiente */ } }
  return null;
}
function crearConOpenSSL({ alias = ALIAS, anios = VALIDEZ_ANIOS } = {}) {
  const ossl = buscarOpenSSL(); if (!ossl) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'akira-ossl-'));
  try {
    const clave = contrasena();
    const env = { ...process.env, CLAVE_AKIRA: clave };
    const pem = path.join(tmp, 'k.pem'); const crt = path.join(tmp, 'c.pem'); const p12 = path.join(tmp, 'k.p12');
    const correr = (args) => execFileSync(ossl, args, { stdio: ['ignore', 'pipe', 'pipe'], env });
    correr(['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', pem]);
    correr(['req', '-new', '-x509', '-key', pem, '-sha256', '-days', String(anios * 365), '-subj', '/CN=Akira Cloud/O=TinTech SAS/C=AR', '-out', crt]);
    // 3DES + SHA1: el formato PKCS12 que leen todas las versiones de Java (apksigner, Gradle).
    correr(['pkcs12', '-export', '-inkey', pem, '-in', crt, '-name', alias, '-out', p12, '-passout', 'env:CLAVE_AKIRA', '-keypbe', 'PBE-SHA1-3DES', '-certpbe', 'PBE-SHA1-3DES', '-macalg', 'sha1']);
    const salidaHuella = correr(['x509', '-in', crt, '-noout', '-fingerprint', '-sha256']).toString().trim();
    const huella = (salidaHuella.split('=')[1] || '').trim();
    if (!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(huella)) return null;
    return { p12: fs.readFileSync(p12), claveAlmacen: clave, claveAlias: clave, alias, huellaSha256: huella, tipo: 'EC P-256 (OpenSSL)' };
  } catch { return null; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Devuelve { p12: Buffer, claveAlmacen, claveAlias, alias, huellaSha256 } sin escribir nada en disco (así se puede probar).
function crear(forge = null, { alias = ALIAS, anios = VALIDEZ_ANIOS } = {}) {
  if (!forge) { const k = crearConOpenSSL({ alias, anios }); if (k) return k; forge = cargarForge(); }
  const claveAlmacen = contrasena(); const claveAlias = claveAlmacen; // mismo valor: con PKCS12 es lo más compatible
  const par = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = '01' + crypto.randomBytes(8).toString('hex');
  cert.validity.notBefore = new Date(Date.now() - 24 * 3600 * 1000);
  cert.validity.notAfter = new Date(Date.now() + anios * 365 * 24 * 3600 * 1000);
  const atributos = [{ name: 'commonName', value: 'Akira Cloud' }, { name: 'organizationName', value: 'TinTech SAS' }, { name: 'countryName', value: 'AR' }];
  cert.setSubject(atributos); cert.setIssuer(atributos);
  cert.sign(par.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(par.privateKey, [cert], claveAlmacen, { friendlyName: alias, algorithm: '3des' });
  const p12 = Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
  const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary');
  return { p12, claveAlmacen, claveAlias, alias, huellaSha256: crypto.createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g).join(':'), tipo: 'RSA 2048 (node-forge)' };
}

function principal() {
  const carpeta = process.argv[2];
  if (!carpeta) { console.error('Falta la carpeta de destino. Ejemplo:\n  node scripts/generar-clave-android.js "C:\\Users\\TU-USUARIO\\Desktop\\Akira-clave-android"'); process.exit(1); }
  const destino = path.resolve(carpeta);
  const repo = path.resolve(__dirname, '..');
  if (destino === repo || destino.startsWith(repo + path.sep)) { console.error('La carpeta de destino no puede estar dentro del proyecto: la clave nunca debe subirse a GitHub.'); process.exit(1); }
  const archivo = path.join(destino, 'akira-release.p12');
  if (fs.existsSync(archivo)) { console.error(`Ya existe ${archivo}. No se pisa: si la perdés de verdad, borrala a mano y volvé a correr esto (la app instalada tendrá que reinstalarse una vez).`); process.exit(1); }
  fs.mkdirSync(destino, { recursive: true });
  const k = crear();
  fs.writeFileSync(archivo, k.p12, { mode: 0o600 });
  const secretos = [
    'SECRETOS PARA GITHUB — repositorio ArrayagoM/akira-cloud → Settings → Secrets and variables → Actions → New repository secret',
    'Creá estos 4 secretos con EXACTAMENTE estos nombres y valores. No compartas este archivo.',
    '',
    'ANDROID_KEY_ALIAS',
    k.alias,
    '',
    'ANDROID_KEYSTORE_PASSWORD',
    k.claveAlmacen,
    '',
    'ANDROID_KEY_PASSWORD',
    k.claveAlias,
    '',
    'ANDROID_KEYSTORE_B64   (una sola línea larga: copiala entera)',
    k.p12.toString('base64'),
    '',
    `Huella pública del certificado (SHA-256, no es secreta): ${k.huellaSha256}`,
    'GUARDÁ esta carpeta entera (el archivo .p12 y este texto) en un lugar seguro. Si se pierden, no se puede actualizar la app instalada: habría que reinstalarla.',
  ].join('\n');
  fs.writeFileSync(path.join(destino, 'LEEME-SECRETOS.txt'), secretos, { mode: 0o600 });
  console.log(`\nListo. Carpeta creada: ${destino}\nTipo de clave: ${k.tipo}\n  - akira-release.p12\n  - LEEME-SECRETOS.txt (los 4 valores para cargar en GitHub)\nHuella pública del certificado (SHA-256): ${k.huellaSha256}\nGuardá esa carpeta en un lugar seguro y NO la subas a GitHub.`);
}

if (require.main === module) principal();
module.exports = { crear, crearConOpenSSL, ALIAS };
