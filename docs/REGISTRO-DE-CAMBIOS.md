# Registro de cambios de Akira Cloud

Regla de trabajo (pedida por el dueño el 5/11/2026): **cada cambio queda anotado acá** con qué archivos se tocaron, por qué, qué prueba lo respalda y qué NO se tocó. Un cambio no se da por terminado si no tiene su entrada y sus pruebas. Nada de esto está publicado hasta que figure como "publicado".

Cómo se lee cada entrada: problema → causa (verificada leyendo el código, o marcada como "supuesta") → archivos tocados → pruebas → riesgo → estado.

---

## CAM-001 — Chat silenciado: el bot seguía contestando (5/11/2026)

**Problema.** El dueño pausó/silenció un chat para que el bot no contestara y el bot siguió respondiendo.

**Causas verificadas en el código** (`desktop/main/bot-engine/services/akira.bot.js`):
1. Un mensaje del cliente que contenía la palabra "akira" salteaba el silencio (`!bodyLower.includes('akira')`). Los comandos "akira ..." son solo del dueño y se procesan antes (rama `fromMe`), así que ese atajo solo servía para que un cliente lo esquivara sin querer ("hola akira").
2. Los audios se descargaban, se transcribían y se contestaban (incluido "no pude entender el audio") antes de mirar si el chat estaba silenciado.
3. La orden de silenciar desde la pantalla Clientes solo se enviaba a la cuenta de WhatsApp 0 (`bot-service.js`, `silenciarCliente`): con dos cuentas, el chat de la segunda seguía respondiendo.
4. Si el chat no estaba cargado en la memoria del bot, la orden de silenciar se perdía sin avisar.

**Archivos tocados.**
| Archivo | Cambio |
|---|---|
| `desktop/main/bot-engine/services/bot/silencio.js` | NUEVO. `debeCallar(usuario)` y `emitirATodas(instancias, evento, payload)`: reglas puras. |
| `desktop/tests/silencio.test.js` | NUEVO. 8 comprobaciones de las reglas. |
| `desktop/main/bot-engine/services/akira.bot.js` | 3 puntos: (a) chequeo de silencio sin el atajo "akira" para mensajes del cliente; (b) guarda al inicio de la rama de audio; (c) handler `cliente:silenciar` busca el chat en la base si no está en memoria y avisa en el log si no lo encuentra. |
| `desktop/main/slots/bot-service.js` | `silenciarCliente` ahora avisa a todas las cuentas activas. |

**Qué NO se tocó (a propósito).** Los adjuntos (comprobantes/PDF) de un chat silenciado se siguen guardando y avisando al dueño: solo se evita contestarle al cliente. Los mensajes proactivos (recordatorios, avisos de pago) no se modificaron. La base de datos y el esquema `BotCliente` no cambian.

**Pruebas.** `node desktop/tests/silencio.test.js` (OK). Revisión de sintaxis de los dos archivos tocados (OK). Siguen pasando `sesion-wa` y `comandos-remotos`. **Límite de la prueba:** las reglas están probadas como funciones; la integración dentro de `akira.bot.js` (un archivo de más de 4000 líneas) se verificó por lectura y sintaxis, no con un WhatsApp real.

**Pendiente conocido (no resuelto en este cambio).** Al arrancar el bot, todos los silencios se borran (`mongo-clientes.service.js`, `inicializar`): una pausa manual no sobrevive a un reinicio de la app. Arreglarlo bien exige distinguir "silencio manual" de "silencio por derivación a una persona" (que sí vence a los 30 min), lo que implica un campo nuevo en la base. Se propone como CAM-004, no se hizo sin consultarlo.

**Riesgo.** Bajo. Estado: **sin publicar** (entra en el próximo instalador).

---

## CAM-002 — App del celular: no se veía dónde cargar productos (5/11/2026)

**Problema.** El dueño dice que en la app del celular no ve dónde cargar productos.

**Causa verificada** (`frontend/src/components/celular/CargarProducto.jsx`): la pestaña "Productos" existe (tercera de cuatro), pero si la PC no tiene activado "Controlar desde la app del celular" (viene apagado por defecto) se reemplazaba toda la pantalla por una tarjeta chica ("Falta un paso en tu PC") sin título ni formulario: parecía que la función no existía. Además, una PC con Akira anterior a la 1.0.34 (la de Microsoft Store es la 1.0.32) aceptaba productos que nunca iba a recibir.
**Verificado en producción por el agente:** la web publicada es la Etapa 1 (sin "Completar con IA"); la Etapa 2 todavía no está desplegada.

**Archivos tocados.**
| Archivo | Cambio |
|---|---|
| `frontend/src/lib/versionPc.js` | NUEVO. `versionAlcanza(version, minima)` y `VERSION_MIN_PRODUCTOS = '1.0.34'`. Pura. |
| `desktop/tests/version-pc.test.js` | NUEVO. 9 comprobaciones (1.0.32 no alcanza, 1.0.100 > 1.0.34, versión desconocida no bloquea). |
| `frontend/src/components/celular/CargarProducto.jsx` | Cuando no hay PC habilitada ahora muestra el título "Cargar productos", qué hace la pantalla y los pasos; si la PC tiene versión vieja, un aviso con enlace a `/descargar`. Con PC habilitada pero vieja, aviso arriba del formulario. El flujo de envío no se tocó. |

**Pruebas.** `node desktop/tests/version-pc.test.js` OK. `vite build` OK (en carpeta temporal, ya borrada). **Límite:** el aspecto visual de la pantalla no se probó en un navegador en esta pasada.
**Riesgo.** Bajo (solo textos y un aviso). Estado: **sin publicar** (web: `vercel --prod --yes`).

---

## AUD-001 — Auditoría de seguridad (5/11/2026) — SOLO DIAGNÓSTICO, nada corregido todavía

Hecha por un agente de solo lectura; los tres hallazgos más graves los reverifiqué yo en el código. Nada de lo siguiente se modificó: el backend es producción y cada arreglo necesita su propia entrada, pruebas y OK del dueño.

| # | Severidad | Hallazgo | Verificado por mí |
|---|---|---|---|
| 1 | Alta | El enlace "darme de baja" de cada email contiene un JWT sin vencimiento firmado con el mismo secreto de las sesiones; `config/passport.js` lo acepta como sesión completa (no mira el campo `p`). | Sí (`services/email.novedades.js:20`, `config/passport.js:24-35`) |
| 2 | Alta | Con un JWT robado se puede activar un equipo nuevo (`/licenses/activate`) y leer en claro las claves del negocio (`/sync/config`). | No |
| 3 | Alta | "Bloquear usuario" solo revoca los equipos; nada asigna `status='bloqueado'`, así que el usuario sigue entrando. | Sí (búsqueda sin asignaciones; `services/bot.manager.js`) |
| 4 | Alta | Pagos de suscripción pueden perderse (el webhook responde 200 y procesa después; reclamo y activación en dos pasos). | No (depende de Vercel) |
| 5 | Alta | Contraseña real de Mongo Atlas en el historial de git (`backend/.env.example`, commits e1f72fb, 5013a70, 5a17609). Repo público. **Acción del dueño: rotarla.** | Agente (el repo es público según mis notas) |
| 6 | Media | `mongoSanitize()` corre antes del parser JSON: el body no se sanea. | Sí (`app.js:50` vs `:104-105`) |
| 7 | Media | El control remoto "apagado por defecto" lo puede prender cualquier sesión de la cuenta. | No |
| 8-9 | Media | Webhooks de Mercado Pago sin firma obligatoria y con ids sin validar. | No |
| 10-14 | Media | Logs/errores con datos internos; IA sin tope por usuario; fraude de afiliados; logout que no revoca; webhook legacy del bot escucha en toda la red (puerto 3100). | No |
| — | Escala | PBKDF2 síncrono en cada lectura de claves; polling cada 10-20 s por PC; límites en memoria incompatibles con serverless; fotos en base64 en Mongo; consultas admin sin índice. | No |

Orden de arreglo propuesto: rotar Mongo (dueño) → #1 → #3 → #6 → #2/#7 → webhooks (#8, #9) → pagos atómicos (#4) → el resto.

---

## CAM-003 — Seguridad: enlace de baja, bloqueo de usuarios y limpieza del cuerpo (5/11/2026)

Corrige AUD-001 #1, #3 y #6. **Backend de producción: sin publicar hasta que el dueño publique** (`scripts/publicar-version.ps1` o el despliegue del backend).

| Archivo | Cambio |
|---|---|
| `backend-desktop/config/passport.js` | La sesión rechaza cualquier token que traiga el campo `p` (tokens de un solo propósito, como el enlace de baja). Las sesiones normales no llevan `p`: no cambia nada para ellas. |
| `backend-desktop/lib/sesion.js` | `evaluarRenovacion` también rechaza esos tokens (no se pueden canjear por una sesión renovada en `/auth/renovar`). |
| `backend-desktop/services/bot.manager.js` | `panicStop` ahora marca `status='bloqueado'`, guarda el motivo, sube `tokenVersion` (cierra sus sesiones) y revoca equipos con una marca; nunca bloquea a un administrador. Nuevo `desbloquear`: reactiva la cuenta y devuelve SOLO los equipos revocados por el bloqueo. |
| `backend-desktop/routes/admin.routes.js` | Bloquear: no permite bloquearse a uno mismo y devuelve 400 si no se pudo. Desbloquear usa `botManager.desbloquear`. |
| `backend-desktop/app.js` | Segundo `mongoSanitize({ allowDots: true })` después de leer el cuerpo (el primero corre antes y no lo limpiaba). `allowDots` evita tocar claves con punto de cuerpos legítimos. |
| `backend-desktop/tests/seguridad-sesion.test.js` | NUEVO. 19 comprobaciones por HTTP con passport y el middleware reales. |
| `backend-desktop/package.json` | Se agregó la prueba nueva al `npm test`. |

**Decisión consciente.** Los enlaces de baja ya enviados siguen funcionando para darse de baja (no se cambió su firma ni su verificación): lo que se cerró es usarlos como sesión. Se puede sumar vencimiento en el futuro, pero rompería los emails viejos.
**Pruebas.** `seguridad-sesion` 19/19; se comprobó que sin el arreglo de passport la prueba FALLA (la prueba sí detecta el error). Suite completa del backend: pasa entera. **Límites:** el orden del filtro en `app.js` se verificó leyendo el archivo, no levantando todo el servidor; la ruta de admin se probó a nivel de la lógica (`bot.manager`), no por HTTP; no se probó contra Mongo real.
**Riesgo.** Bajo a medio: el bloqueo ahora tiene efecto real (antes era decorativo), así que conviene probarlo primero con una cuenta propia de prueba después de publicar. Un usuario que esté marcado como bloqueado desde antes seguirá activo hasta que se lo vuelva a bloquear.

---

## CAM-004 — La pausa manual de un chat sobrevive al reinicio y no se levanta sola (5/11/2026)

**Problema.** Al abrir Akira se borraban TODOS los silencios; además, si el dueño le escribía al cliente desde el chat, el bot se reactivaba solo (justo cuando el dueño había pausado el chat para atenderlo él). **Evidencia real:** el registro de esta PC muestra `[DB] 🔓 2 cliente(s) des-silenciado(s) al arrancar` el 5/11 a las 15:02 (UTC): dos chats pausados se liberaron al reiniciar.

**Diseño.** Dos tipos de silencio, distinguidos por una marca nueva `silenciadoManual` en el registro del cliente (la base local no tiene esquema fijo: no hace falta migración).
- **Manual** (pausa desde Clientes): vale hasta que el dueño la reactive; sobrevive al reinicio; no se levanta cuando el dueño responde.
- **Automático** (derivación a una persona, `akira stop`): temporal, como siempre (30 min / respuesta del dueño / reinicio).
- Los registros viejos sin marca cuentan como automáticos: **nada cambia para lo que ya existe**.

| Archivo | Cambio |
|---|---|
| `desktop/main/bot-engine/services/bot/silencio.js` | Se suman `esManual`, `debeConservarAlArrancar`, `puedeAutoReactivar` (puras). |
| `desktop/main/bot-engine/services/bot/mongo-clientes.service.js` | Al arrancar y al cargar un cliente suelto se conserva solo el silencio manual; al guardar, la marca solo existe mientras haya silencio (no queda pegada). |
| `desktop/main/bot-engine/services/akira.bot.js` | La respuesta del dueño y el temporizador de 30 min respetan la pausa manual; `akira stop`/`reactivate`/derivación marcan "no manual"; el aviso en caliente desde Clientes marca "manual". |
| `desktop/main/local-api/routes/bot.routes.js` | Pausar/reactivar desde Clientes guarda la marca en la base (sirve aunque el bot no esté corriendo). |
| `desktop/tests/silencio.test.js`, `desktop/tests/clientes-memoria.test.js` | +5 y +6 comprobaciones (reinicio real con la base local: la manual se conserva; la automática y la de registro viejo se levantan; la marca no se pierde al charlar ni queda pegada al reactivar). |

**Pruebas.** Suite completa del escritorio: 1907 comprobaciones, sin fallas. **Límite:** el cableado dentro de `akira.bot.js` se verificó por lectura, sintaxis y las pruebas del servicio de clientes, no con WhatsApp real. Nota: `akira stop` dice "se reactiva sola en 30 min" pero nunca tuvo temporizador (sigue igual; no se tocó).
**Riesgo.** Bajo. Estado: **sin publicar** (próximo instalador).

---

## CAM-005 — Órdenes del celular: avisos de fallo y "hecho" honesto (5/11/2026)

**Problema.** El dueño pausó desde el celular y la PC siguió. **Hallazgo en los registros reales de esta PC (1.0.35, control remoto activado desde el 7/10):** las únicas órdenes recibidas fueron `vacaciones-on` (8/10), `bot-reanudar` y `vacaciones-off` (14/10). **Nunca llegó un `bot-pausar`** y no hay ninguna orden en noviembre. El canal funcionó en octubre; la PC consulta la nube cada minuto y, si falla, fallaba **en silencio**: no hay forma de saber por qué. Además la PC daba por "hecha" una pausa aunque no hubiera ningún bot activo.
**Causa de fondo: no confirmada.** Candidatas: una consulta que falla en silencio (sesión vencida, red); una carrera en la nube (el celular y la PC reescriben el arreglo `comandos` del mismo equipo y el último gana — hallazgo del agente, verificado en el código, pero con ventana de milisegundos); otro equipo registrado. Con este cambio la próxima vez queda rastro.

| Archivo | Cambio |
|---|---|
| `desktop/main/comandos-remotos.js` | Si no puede consultar la nube lo anota en el registro (como máximo cada 30 min); "pausar" sin ningún bot activo se informa como fallo (no "hecho") y no deja una pausa fantasma. |
| `desktop/tests/comandos-remotos.test.js` | +4 comprobaciones (anotación, límite de 30 min, fallo honesto, la nube recibe el fallo). |

**Pendiente (no hecho, necesita decisión):** hacer atómica la cola de órdenes en la nube (hoy `Device.comandos` se reescribe entero por quien guarda último). Es backend de producción: requiere entrada propia y pruebas.
**Riesgo.** Bajo. Estado: **sin publicar** (próximo instalador).

---

## CAM-006 — Versión 1.0.36: instalador, paquete de la Microsoft Store y commits (5/11/2026)

**Qué es.** Primera versión que junta todo lo pendiente (carga de productos con IA, afiliados, y los arreglos CAM-001, 004 y 005). Se subió de 1.0.35 a 1.0.36 a propósito: la 1.0.35 ya compilada no tenía los arreglos de hoy.

| Pieza | Estado |
|---|---|
| `desktop/package.json` | `version` 1.0.36 |
| Instalador directo `desktop/dist/AkiraCloud.exe` (93,9 MB) | Compilado con `npm run release:build`: pruebas del escritorio OK y 9/9 verificaciones del paquete OK. `latest.yml` anuncia 1.0.36. **Sin subir** (`scripts/publicar-version.ps1` lo sube y avisa al servidor). |
| Paquete Store `desktop/dist-store/AkiraCloud-1.0.36.msix` (168 MB) | Armado con el `makeappx` oficial de Microsoft (firma verificada: Microsoft Corporation) sobre el mismo `win-unpacked` del instalador, con `Version="1.0.36.0"` en `stage-1.0.36/AppxManifest.xml` (copia del manifiesto de la 1.0.32, mismas identidades). La carpeta y el paquete de la 1.0.32 NO se tocaron. **Sin subir a Partner Center.** |
| Commits locales | `ffd81b0` backend · `98d3d1d` escritorio · `ddb9247` web y documentos. **Sin `push`.** |

**Quedó afuera de los commits a propósito:** `scripts/migrar-atlas-a-local.js` (contiene la contraseña de Mongo), `backend/services/akira.bot.tmp` (temporal) y todo el material de marketing (videos y capturas).
**Límite.** El paquete MSIX no se instaló ni se probó abriéndolo; solo se verificó que `makeappx` lo creó sin errores y que el contenido es el del instalador ya verificado.
**Falta (acción del dueño):** subir `AkiraCloud-1.0.36.msix` en Partner Center → Paquetes (envío nuevo) y esperar la certificación; publicar el instalador y el backend (`publicar-version.ps1`); desplegar la web.

---

## CAM-007 — Órdenes del celular: el celular y la PC ya no se pisan al guardar (6/11/2026)

**Problema (verificado en el código).** `POST /api/mobile/comandos` (celular manda una orden) y `POST /api/licenses/comandos` (la PC consulta cada ~1 min) leían el equipo entero, cambiaban la lista `Device.comandos` y la guardaban entera. El último en guardar borraba lo del otro: una orden "pausar" podía perderse si la PC consultaba en el mismo instante, sin ningún aviso.
**Qué se cambió.** Guardado condicional por versión (`comandosV`): si alguien cambió la lista mientras tanto, se vuelve a leer y se reintenta (máx. 4 veces; si no se logra, 503 y la app puede reintentar, nunca se pierde en silencio). Si la lista no cambia (consulta de rutina de la PC) NO se reescribe: solo se actualiza el latido y el control remoto. Equipos viejos sin `comandosV` cuentan como versión 0.

| Archivo | Cambio |
|---|---|
| `backend-desktop/lib/comandos-guardar.js` (nuevo) | `mutarComandos`: lee, aplica la lógica pura de `comandos.js` y guarda con la condición de versión. |
| `backend-desktop/routes/mobile.routes.js` | `POST /comandos` usa `mutarComandos` (mismas respuestas 200/404/409/429/400 que antes). |
| `backend-desktop/routes/licenses.routes.js` | `POST /comandos` (consulta de la PC) usa `mutarComandos`; equipo revocado sigue dando 403 sin registrar latido. |
| `backend-desktop/models/Device.js` | Campo nuevo `comandosV` (Number, default 0). Compatible con datos existentes. |
| `backend-desktop/tests/comandos-concurrencia.test.js` (nuevo, 19 comprobaciones) y `package.json` | Casos: celular + consulta de la PC a la vez, dos órdenes a la vez, confirmación + orden nueva, equipos sin versión, consulta sin cambios, cambio ajeno en medio, 503 tras agotar reintentos. |
| `backend-desktop/tests/mobile.test.js` | El modelo simulado acepta `updateOne` (no cambia lo que verifica). |

**Qué NO se tocó.** `lib/comandos.js` (lógica pura), la PC (`desktop/`), las demás rutas que escriben el equipo (latido, resumen, estado del bot): solo escriben sus propios campos, no la lista.
**Pruebas.** `npm test` del backend completo: todo verde. Incluye una comprobación "de contraste" que reproduce el guardado anterior y muestra que la orden se perdía.
**Límites.** (1) La carrera real tenía una ventana de milisegundos (la consulta de la PC es 1 por minuto), así que **probablemente no explica por sí sola** que nunca llegara un `bot-pausar`; la causa de fondo sigue sin confirmar (ver CAM-005). (2) Probado con una base simulada, no con MongoDB real. (3) Al intentar demostrar que el test falla con las rutas viejas, lo hizo por un motivo mecánico (el modelo simulado no tiene `save`), así que esa prueba no sirve como evidencia; la evidencia es la comprobación de contraste.
**Riesgo.** Bajo-medio (backend de producción). Agrega un campo nuevo con valor por defecto; no cambia datos existentes. Estado: **sin publicar** (próximo `publicar-version.ps1`).

---

## CAM-008 — Cobro con Mercado Pago: pago atómico, webhook que reintenta, firma e ids validados (6/11/2026)

**Cierra los hallazgos 4, 8 y 9 de AUD-001** (análisis de un agente de solo lectura; los puntos clave los verifiqué yo en el código de `subscription.routes.js`).

**Problemas verificados.**
1. *(#4)* Reclamar el pago (`pagosMpProcesados`) y activar el plan eran **dos escrituras**: un corte en el medio dejaba el pago "ya procesado" y al cliente **sin plan**. Además el webhook respondía 200 **antes** de procesar: si algo fallaba, Mercado Pago nunca reintentaba (y en Vercel la función puede congelarse al responder).
2. *(#8)* La firma del aviso era opcional en tres sentidos: sin secreto, sin cabecera, o con una firma de otro largo (pasaba). Un error al verificar también dejaba pasar.
3. *(#9)* El id de pago que llega por la URL (`/return`), el cuerpo (`/verificar-pago`, webhook) se pegaba tal cual en la ruta que se consulta a Mercado Pago. El host es fijo (no hay SSRF a otros sitios), pero un id como `../x` armaba consultas no previstas con el token de la plataforma. Un `userId` inválido en la referencia tiraba un error de conversión.

**Qué se cambió.**
- Reclamo + activación = **una sola escritura** (`findOneAndUpdate` con `$push` + `$set`), condicionada a que el vencimiento siga siendo el leído (dos pagos distintos a la vez suman sus meses, no se pisan; hasta 3 relecturas).
- El webhook **procesa y recién responde**: falla pasajera (MP no contesta, 404 por demora, base cortada) → **500** y Mercado Pago reintenta; lo que no se arregla reintentando (no aprobado, plan desconocido, monto corto, ya procesado, referencia inválida) → 200.
- Firma: función pura. Con secreto, una firma presente y mala (incluida truncada) → 401. **Sin secreto o sin cabecera sigue pasando, con un aviso en el log** (el manifiesto nunca se probó en producción: endurecer de golpe podría rechazar cobros reales). Con `MP_WEBHOOK_FIRMA_ESTRICTA=1` un aviso sin firma válida se rechaza.
- Ids: solo numéricos (`^\d{1,20}$`); `userId` solo 24 hexadecimales; el helper `mpRequest` solo acepta `/v1/payments/<id>` y `/checkout/preferences`, y corta a los 8 s.

| Archivo | Cambio |
|---|---|
| `backend-desktop/lib/mp-seguridad.js` (nuevo) | `idPagoValido`, `userIdValido`, `rutaMpPermitida`, `verificarFirmaMp` (puras). |
| `backend-desktop/routes/subscription.routes.js` | Lo anterior: `mpRequest`, `activarPlanYProcesarReferido`, `/return`, `/verificar-pago`, `/webhook`, `/webhook/:userId`. |
| `backend-desktop/tests/mp-seguridad.test.js` (nuevo, 17), `tests/cobro-webhook.test.js` (nuevo, 29), `tests/cobro.test.js` (+7, modelo simulado adaptado) y `package.json` | Pruebas. |

**Qué NO se tocó.** Precios, reglas de monto, vencimientos y créditos de referidos (`lib/cobro.js` y la lógica de referidos quedan igual); `backend/` (copia vieja, no es la que está en producción); el flujo de creación de la preferencia.
**Pruebas.** `npm test` del backend completo: verde. Comprobé que el caso "corte entre dos escrituras" **falla con el código anterior** (queda cobrado sin plan) y pasa con el nuevo.
**Límites / no verificado.** (1) Probado con Mercado Pago y base simulados, no con un pago real: antes de publicar conviene un pago real mínimo o el simulador de avisos del panel de MP. (2) No sé si `MP_PLATFORM_WEBHOOK_SECRET` está cargado en Vercel ni si MP firma los avisos que salen de `notification_url`; por eso la firma queda en modo "avisar". (3) No hay protección contra repetición de avisos viejos (solo advertencia por `ts` > 5 min), aunque un aviso repetido no puede cobrar dos veces. (4) Si hay hoy algún cliente con pago "reclamado" y plan sin activar (el defecto anterior), esto no lo repara: se detecta comparando `pagosMpProcesados` de los usuarios contra la colección `Pago`.
**Riesgo.** **Medio** (es el camino del dinero). Mitigación: tests, cambio acotado a una función y al webhook, mismos campos y reglas. Un aviso de prueba de MP con un id inexistente ahora devuelve 500 (antes 200): es esperable y MP lo reintenta unas veces. Estado: **sin publicar**.

---

## CAM-009 a CAM-015 — Equipo de desarrollo: evaluación integral y arreglos (17/11/2026)

**Origen.** Siete agentes de solo lectura (arquitectura, seguridad, QA, producto y UX, ventas, celular, DevOps) evaluaron web, celular y escritorio. Con sus informes, cinco desarrolladores implementaron los arreglos por carpeta (sin pisarse), dos revisores independientes los auditaron y se corrigió lo que encontraron. Todo local, **sin publicar, sin push**. Verificado al cierre: `npm test` en `backend-desktop`, `desktop` y `backend`, `node tests/estado.test.js` en `mobile` y `npm run build` en `frontend` dan código 0.

**Lo que NO se hizo, a propósito (decisiones del dueño o cambios de diseño con riesgo):** clave de Groq obligatoria y lo que incluye el trial; cuota por mensaje (`quota.service.js`); flujo de cobro de Mercado Pago (CAM-008); reemplazo de equipos y exportación de claves de `/sync/config`; logout que revoca tokens; ruta local de sesión para 72 h sin internet; borrar `backend/` y `worker/`; que el bot respete puestos; firma de código del instalador; rotar claves.

### CAM-009 — Backend: errores, topes de IA, webhook, admin, JWT, afiliados y datos del latido
- **Causa.** Varias rutas devolvían `err.message` al cliente; el checkout filtraba `BACKEND_URL` y logueaba parte del token de Mercado Pago; soporte, demo y sugerencias gastaban la clave Groq de la plataforma sin tope compartido; el webhook público del bot aceptaba eventos falsos sin límite; el admin armaba regex con texto crudo y no cerraba sesiones al cambiar una clave; los JWT aceptaban cualquier HMAC; un alias de Gmail permitía referirse a uno mismo.
- **Cambio.** Errores genéricos con detalle en el log (`lib/errores.js`, 24 respuestas del admin y rutas de suscripción, login y sugerencias; los códigos HTTP no cambian). Topes diarios en Mongo con falla abierta: soporte 120 por usuario, sugerencias 5 por usuario, demo 300 por IP (`lib/topes-ia.js`). Webhook del bot: 3000 por IP y 100 por usuario cada 10 min, descarta en silencio y siempre responde 200 (el tope por IP se subió de 300 a 3000 tras la revisión: Mercado Pago avisa desde pocas IPs por todos los clientes). Admin: regex escapada (`lib/regex-seguro.js`), `tokenVersion` al cambiar una clave, `/descargas` con orden y tope de 50.000, `/ingresos` con proyección mínima. JWT solo HS256 (todos los `jwt.sign` ya lo eran). Autorreferido no aplicado (`lib/referidos.js`). Aditivos del latido: `ultimoErrorLicencia` y `canal` en `Device`, `GET /api/admin/users/:id/devices` (solo lectura, sin campos sensibles), `versionMinima` y `versionRecomendada` (null si no están definidas).
- **Archivos.** `backend-desktop/`: `lib/errores.js`, `lib/regex-seguro.js`, `lib/topes-ia.js`, `lib/version-app.js` (nuevos); `config/passport.js`, `lib/referidos.js`, `models/Device.js`, `routes/{admin,auth,bot-gate,demo,desktop,licenses,subscription,suggestions,support}.routes.js`, `services/{cuentas,license}.service.js`; tests nuevos `errores-fuga`, `topes-ia`, `bot-webhook-tope`, `admin-seguridad`, `admin-dispositivos`, `jwt-algoritmo`, `autorreferido`, `heartbeat-aditivos` (+ `_ayuda.js`); `package.json` suma esos y `pagos-region` (existía y nadie lo corría).
- **No se tocó.** `quota.service.js`, `/sync/config`, reemplazo de equipos, logout, cobro de Mercado Pago, montos y comisiones, lógica de bloqueo del latido.
- **Pruebas.** `npm test` completo en 0 (41 archivos). Cada test nuevo falla con el código anterior (primer fallo verificado; en `topes-ia` y `bot-webhook-tope` no se vio fallar cada caso uno por uno).
- **Límites.** Nada probado con Mongo, Vercel ni Mercado Pago reales. Los topes son estimaciones sin datos de uso. Los clientes que mostraban el mensaje interno de un error ahora ven un texto genérico. Cambiar una clave desde el admin hace que la PC del cliente reciba 401, entre en gracia de 72 h y después pause el bot hasta que vuelva a ingresar: conviene avisarle.
- **Riesgo.** Medio-bajo, casi todo aditivo. Sin publicar.

### CAM-010 — Escritorio: guardián de licencia, control remoto, test del puerto y capa de datos
- **Causa.** Cualquier 403 del latido frenaba todos los bots y los fallos no dejaban rastro; una orden remota colgada dejaba el control del celular muerto hasta reiniciar; el test del puerto 3100 dependía de la PC; la capa de datos local trataba un operador desconocido como "coincide con todo".
- **Cambio.** `guardian.js`: un 403 con motivo (revocado, vigente falso, motivo conocido o "Cuenta bloqueada") bloquea ya; un 403 sin motivo necesita 3 seguidos; registra estado y motivo normalizado (`sin_internet`, `timeout`, `servidor`, `sesion`, `bloqueo`) y envía `ultimoError` en el siguiente latido bueno. `license-client.js`: manda `x-akira-version` y `x-akira-canal` (store o exe). `comandos-remotos.js`: límite de 30 s por orden (60 s por producto), vigilante de 3 min que se renueva en cada orden (corrección tras la revisión: un sondeo con varias órdenes lentas no es un sondeo colgado y su doble ejecución duplicaba productos), registro por orden y `diagnostico()`. `conversacion.test.js`: verifica que el bot no hace `listen` sin depender del puerto. `mongoose-lite.js`: operador de consulta desconocido lanza error (inventario y suite instrumentada: nada lo usa).
- **Archivos.** `desktop/main/license/{guardian,license-client}.js`, `desktop/main/comandos-remotos.js`, `desktop/main/db/mongoose-lite.js`, `desktop/main/index.js` (1 línea: pasa el `log` al guardián); tests `guardian`, `license-client` (nuevo), `comandos-remotos`, `conversacion`, `mongoose-lite`.
- **No se tocó.** UI, aviso `sin_conexion`, frecuencia de sondeo, formato de lo que se envía al backend.
- **Pruebas.** `npm test` en `desktop` en 0. Mutaciones verificadas, incluida la del vigilante.
- **Límites.** Un 403 sin motivo bloquea recién al tercer latido (~45 min). Una acción colgada puede completarse tarde en segundo plano aunque la nube ya la tenga como fallo.
- **Riesgo.** Bajo, compatible hacia atrás y adelante. Sin publicar.

### CAM-011 — Frontend: sesión, avisos, onboarding, respaldo, seguridad, contraste, carga y panel admin
- **Causa.** `/auth/me` borraba el token ante cualquier error y `api.js` ante cualquier 401 (cortes de red, 503 del proxy local sin internet, clave actual mal, código inválido); texto de contraseña a quien entra con Google; dos guías de onboarding a la vez; sin aviso de respaldo; HTML de la IA de soporte sin escapar; texto gris a 2,4 a 3,1:1 de contraste; unas 45 páginas en el bundle inicial; panel admin sin datos de equipos.
- **Cambio.** El token se borra solo ante 401 real; un 401 en otra llamada se confirma con `/auth/me` antes de cerrar la sesión; sin conexión se muestra "Sin conexión, reintentando" con reintentos de 2 a 60 s **sin tope** (corrección tras la revisión: con tope la pantalla quedaba trabada aunque volviera internet). Avisos según cómo entró el usuario. Una sola guía de onboarding (se borró `OnboardingChecklist.jsx`); en la web pide instalar Akira en vez de iniciar el bot. Aviso de respaldo en el escritorio (no activa nada). Escape del HTML de soporte. `--muted` a `#7a90a7` (AA). Carga diferida de páginas (bundle inicial de 743 KB a 511 KB). Sección "Equipos" del admin; el estado del bot se lee en la forma real de la PC (`slots`, `pausado`, `vacaciones`) (corrección tras la revisión). Al cerrar sesión se borran el borrador de producto y el último estado del celular.
- **Archivos.** `frontend/src/`: `App.jsx`, `context/AuthContext.jsx`, `services/api.js`, `pages/{Login,Dashboard,AdminPanel}.jsx`, `components/{LicenciaAviso,PrimerosPasos,AkiraSupport}.jsx`, `index.css`, `vite.config.js`; nuevos `components/{SinConexion,AvisoRespaldo,AdminEquipos}.jsx` y `lib/{sesion,textosSesion,cargaPerezosa,primerosPasos,avisoRespaldo,formatoMensaje,equiposAdmin}.js`; tests `sesion`, `primeros-pasos`, `aviso-respaldo`, `formato-mensaje`, `contraste`, `equipos-admin`.
- **No se tocó.** Almacenamiento de tokens, `OAuthCallback`, textos de marketing, precios, trial, clave de Groq.
- **Límites.** No probado en navegador real (solo funciones puras y build). Sin internet no se muestra la app, solo la pantalla de reintento, aunque el escritorio tolera 72 h (pendiente: ruta local de sesión). Una sesión realmente vencida tarda una consulta más en redirigir.
- **Riesgo.** Medio-bajo; lo más sensible es la sesión. Probar a mano antes de publicar.

### CAM-012 — Celular (PWA): confirmación, resultado de órdenes, sondeo, cámara y sin conexión
- **Causa.** El celular apagaba el bot con un toque, ignoraba el resultado final de las órdenes (cortaba a los 90 s sin avisar aunque la orden vive 10 min), consultaba cada 10 s contra un tope de 300 pedidos por 15 min por IP compartido con la PC, no distinguía errores de cámara, y la pantalla sin conexión era fija.
- **Cambio.** Diálogo accesible "Apagar el bot" y "Activar vacaciones". Lista de las últimas 5 órdenes con estado y hora, seguimiento hasta que termina o vence y retoma al recargar. Sondeo adaptativo (30 s en reposo, 4 a 15 s con orden pendiente, pausa con la pestaña oculta, retroceso por error). Cámara con resolución ideal 1280, linterna y errores diferenciados. Último estado conocido y borrador de producto en `localStorage` (sin fotos); `offline.html` con script externo (`offline.js`); service worker v2 que no guarda nada de `/api`. `dvh` y áreas táctiles de 44 px.
- **Archivos.** `frontend/src/pages/CelularPage.jsx`, `components/celular/{CargarProducto,DialogoConfirmar}.jsx`, `components/celular/{useDialogo,useSondeo}.js`, `lib/{estadoMovil,productoCelular}.js`, `public/{sw.js,offline.html,offline.js}`, `mobile/src/estado.js` (espejo idéntico), `mobile/tests/{estado,producto-celular}.test.js`.
- **No se tocó.** Backend, PC, idempotencia del envío de productos, emparejamiento, manifest e iconos.
- **Pruebas.** Build OK; `mobile` 114 comprobaciones.
- **Límites.** Sin prueba en celular real (aspecto, foco, linterna, cámara, service worker activo). Antes de publicar: probar en Android e iPhone apagar y reanudar, recarga con orden pendiente, sin internet y cámara.
- **Riesgo.** Bajo a medio. Sin publicar.

### CAM-013 — Operación: gitignore, CI, herramienta de subida y publicación
- **Causa.** La publicación dependía de una herramienta suelta en `%TEMP%`; el instalador podía publicarse antes que el servidor; no había CI; un `git add -A` podía subir una clave de Atlas.
- **Cambio.** `.gitignore` ampliado (`scripts/migrar-atlas-a-local.js`, `*.env`, `.env.*` salvo `.env.example`, `*.pem`, `*.pfx`, `*.p12`, `*.key`, `*.tmp`, `.claude/worktrees/`). `.github/workflows/tests.yml` (en cada push, permisos mínimos, sin secretos). `scripts/blob-upload.js`: copia de la herramienta de subida al repo (sin secretos, toma `TOK` del entorno), que ahora comprueba en solo lectura si la copia por versión ya existe con otro contenido **antes** de pisar `AkiraCloud.exe` (corrección tras la revisión). `scripts/publicar-version.ps1`: orden verificaciones, servidor, instalador, versión; chequeo de código de salida de `vercel --prod`; modos `-DryRun`, `-SoloVerificar`, `-OmitirPruebas`. `docs/OPERACION-PUBLICACION.md`: runbook con rollback.
- **No se tocó.** Los tres workflows existentes, código de producto, nube, Atlas.
- **Pruebas.** YAML y `.ps1` parseados; el script probado con herramientas simuladas en 5 escenarios; CI simulado en un clon limpio. **No se ejecutó nada contra la nube.**
- **Límites.** El workflow no corrió en GitHub (Linux nunca corrió estas suites). El nuevo orden cuesta dos despliegues por versión. La primera vez usar `-DryRun` y `-SoloVerificar`. `backend-desktop/.env.example` sigue sin versionar porque un `.gitignore` anidado lo oculta.
- **Riesgo.** Bajo (solo operación).

### CAM-014 — Agenda: turnos manuales y puestos en paralelo
- **Causa.** La Agenda solo mostraba turnos creados por el bot: no se podían cargar ni editar a mano, y no había forma de manejar trabajos a la vez en distintos lugares o equipos.
- **Cambio.** Alta manual (`POST /api/turnos`) y edición ampliada (`PATCH`: cliente, trabajo, detalle, fecha, hora, duración, puesto, profesional, precio informativo). Un **puesto** es el `calendarId` del turno: los choques se detectan por solapamiento dentro del mismo puesto y turnos en puestos distintos pueden correr a la vez. El puesto General resuelve al mismo calendario que usa el bot, así que bot y turnos manuales se ven entre sí. Lista de puestos en `Config.puestosAgenda` (`GET` y `PUT /puestos`, máximo 20). En la UI: botón "Nuevo turno", modal de detalle y edición, y vista del día agrupada por puesto con la marca "A la vez con…". Campos aditivos en `GET /bot/agenda`.
- **Archivos.** `desktop/main/gestion/turnos-manual.js` (nuevo), `desktop/main/local-api/routes/turnos.routes.js`, `desktop/main/local-api/routes/bot.routes.js` (+8 líneas aditivas), `frontend/src/lib/turnoManual.js`, `frontend/src/components/agenda/{TurnoFormModal,DiaPorPuestos}.jsx`, `frontend/src/pages/AgendaPage.jsx`; tests `turnos-manual` (110) y `turnos-manual-ui`.
- **No se tocó.** El bot y su calendario, `Turno.js` y su índice, `mongoose-lite.js`, la Caja, Mercado Pago, Google Calendar, alojamiento.
- **Pruebas.** `npm test` en `desktop` en 0. 13 de 14 mutaciones detectadas; la restante (un cancelado sigue chocando) se cubrió con una aserción directa.
- **Límites.** El bot no respeta puestos ni capacidad en paralelo: un turno manual en otro puesto no le quita disponibilidad. Los turnos manuales no se sincronizan con Google Calendar. El precio es informativo y no entra a la Caja. No se reprograman turnos sincronizados con Google ni pendientes de pago. Un turno que cruza la medianoche se muestra en su día de inicio. **Esta función no pasó por revisión independiente.**
- **Riesgo.** Bajo (aditivo). El punto sensible es la equivalencia General = calendario del bot, cubierta con tests.

### CAM-015 — Menú lateral: conserva su posición al cambiar de perfil
- **Causa.** La pantalla de PINs reemplaza a toda la app, así que el menú se desmontaba y al volver arrancaba arriba de todo: quien estaba en Caja tenía que volver a bajar.
- **Cambio.** El menú recuerda su posición y la restaura al montarse, y se asegura de que la pantalla actual quede a la vista (si ya se ve, no se mueve).
- **Archivos.** `frontend/src/lib/menuScroll.js` (nuevo), `frontend/src/components/Layout.jsx` (14 líneas), `desktop/tests/menu-scroll.test.js` (17 comprobaciones).
- **Límites.** La lógica está probada; la conexión con el menú real solo se confirma en la app (cambiar de perfil estando en Caja, y con un perfil de empleado que tiene menos opciones).
- **Riesgo.** Bajo.

### CAM-016 — Ideas en la app de escritorio y versión 1.0.38 (18/11/2026)
- **Causa.** La página "Ideas" (`/sugerencias`) existía solo en la web: el menú de escritorio la escondía y la app local no reenviaba `/api/suggestions` a la nube, así que quien usa la app instalada (casi todos) no tenía cómo dejar ideas para verlas en la pestaña Ideas del admin. Coincide con el "0 ideas enviadas" del radar de usuarios (hipótesis: no se consultó la base).
- **Cambio.** `server.js` reenvía `/api/suggestions` a la nube igual que `/api/auth`, `/api/subscriptions` y `/api/admin` (el servidor sigue exigiendo sesión; ver y responder ideas sigue siendo solo rol admin). `Layout.jsx` deja de ocultar "Ideas" en el menú de escritorio (solo se oculta la página de descarga). El tope de 5 ideas por usuario y día de CAM-009 acota el costo de la IA que las analiza.
- **Versión.** `desktop/package.json` pasa de 1.0.36 a **1.0.38**: la 1.0.36 que está en certificación en la Store es un código anterior a CAM-009 a CAM-016, y se evita publicar dos códigos distintos con el mismo número. La 1.0.37 no se usa.
- **Archivos.** `desktop/main/local-api/server.js` (1 línea), `frontend/src/components/Layout.jsx`, `desktop/package.json`, `desktop/tests/ideas-escritorio.test.js` (nuevo, 10 comprobaciones).
- **No se tocó.** El servidor de ideas (`suggestions.routes.js`), la página `SugerenciasPage.jsx`, el panel admin.
- **Pruebas.** El test levanta una "nube" falsa y comprueba lo que recibe (POST, GET `/mias`, PATCH, con y sin sesión) y que `server.js` y el menú tengan el cambio. Verificado quitando cada cambio: el test falla; restaurados, pasa. Las dos últimas comprobaciones leen el código fuente (menos robustas que un test de pantalla).
- **Límites.** Para que las ideas lleguen, el servidor tiene que ser el actual (el endpoint ya existe en producción). Un perfil de empleado sigue sin ver Ideas (no figura en su menú permitido).
- **Riesgo.** Bajo. Sin publicar.

### CAM-017 — "Continuar con Google" en la app de Android (19/11/2026)
- **Causa.** La pantalla de ingreso de la app nativa de Android (`mobile/`) solo tenía email y contraseña; decía "¿Entrás con Google? Creá una contraseña desde Olvidé mi contraseña". Quien se había registrado con Google no tenía botón. La web ya lo tenía.
- **Cambio en el servidor** (`backend-desktop/routes/auth.routes.js`, `models/OAuthCode.js`). `/api/auth/google` acepta `mobile_challenge` (sha256 en hexa de un verificador al azar que genera la app). Va firmado dentro de `state`. Al volver de Google, el servidor redirige a `akira://oauth?code=…` (esquema fijo; nunca a una dirección que mande el cliente). El código guarda el desafío y `/api/auth/oauth-token` exige el `verifier` (PKCE): un código robado por otra app instalada en el celular no sirve, y el código queda gastado ante un intento fallido. La web y el escritorio no mandan desafío y siguen exactamente igual (probado). No cambia nada en Google Cloud: la dirección de retorno registrada es la misma.
- **Cambio en la app** (`mobile/`). Botón "Continuar con Google" (navegador del sistema vía `expo-web-browser`, verificador con `expo-crypto`), `src/google.js` (piezas puras), `src/api.js` (`iniciarConGoogle`), `src/pantallas/Login.js`. `app.json`: plugin `expo-web-browser`, versión 1.0.1, `versionCode` 2. Dependencias nuevas en `package.json` y `package-lock.json` (el armado usa `npm ci`).
- **Pruebas.** `backend-desktop/tests/oauth-celular.test.js` (21 comprobaciones, rutas reales con la estrategia de Google simulada; verificado quitando el control del verifier: el test falla) y `mobile/tests/google.test.js` (20). Suites del servidor completas (`npm test`) y de la app en verde. El JS de Android se empaquetó completo (Hermes) y `expo prebuild` generó el manifiesto con el esquema `akira` y `versionCode 2`.
- **Límites.** No se armó el .apk ni se probó en un celular real (el armado corre en GitHub Actions y exige Android SDK). Para que el botón funcione **el servidor nuevo tiene que estar publicado antes** que el .apk: con el servidor viejo el navegador queda en la web y la app no recibe nada (no se rompe nada, pero no entra). El .apk sale con firma de prueba: para instalar la 1.0.1 hay que desinstalar la anterior (limitación que ya existía). Entrar con Google con un email nuevo crea la cuenta, igual que en la web.
- **Riesgo.** Bajo para el servidor (cambio aditivo, solo se activa con el parámetro nuevo). Sin publicar.

### CAM-018 — El ingreso con contraseña daba "Error interno del servidor" desde la dirección anterior de la web (19/11/2026)
- **Causa.** Los registros de producción (19/11, 10:20 a 10:26) mostraron siete `POST /api/auth/login` con error 500 y el mensaje `CORS: origen no permitido` para el origen `https://akira-cloud.vercel.app`. Ese es el proyecto de Vercel de la web, que sigue sirviendo el sitio aunque el dominio principal pasó a `akiracloud.lat`. `backend-desktop/app.js` solo permitía `akiracloud.lat`, `www.akiracloud.lat` y `FRONTEND_URL`, y el rechazo de CORS sale por el manejador general como 500 "Error interno del servidor". Quien tenía guardada o instalada (acceso directo, app instalada desde el navegador) la dirección vieja no podía iniciar sesión con contraseña.
- **Cambio.** `backend-desktop/app.js`: se agrega `https://akira-cloud.vercel.app` a los orígenes permitidos (coincidencia exacta, como los demás). Nada más.
- **Pruebas.** `backend-desktop/tests/cors-origenes.test.js` (11 comprobaciones, con `app.js` real y sin base de datos): los tres orígenes propios pasan (también la consulta previa OPTIONS del ingreso), sin Origin sigue entrando, y quedan bloqueados `evil.example`, `akira-cloud.vercel.app.evil.com`, la versión `http://`, un dominio parecido, una vista previa de Vercel y `null`. Verificado quitando la línea: el test falla. Reproducido antes del cambio: 500 desde esa dirección, 200 desde `akiracloud.lat`. Suite completa del servidor en verde.
- **App de Android** (`mobile/src/pantallas/Login.js`). Si una cuenta de Google prueba con contraseña, el servidor responde 401 "Esta cuenta usa OAuth…" y la app lo escondía detrás de "Email o contraseña incorrectos". Ahora dice "Esta cuenta entra con Google. Tocá Continuar con Google".
- **Límites.** El .apk no manda Origin, así que este error no le pasa a la app nativa: afecta a quien entra desde el navegador o una app instalada desde `akira-cloud.vercel.app`. Hay que publicar el servidor para que surta efecto. Mientras tanto, esa gente puede entrar por `https://akiracloud.lat`.
- **Riesgo.** Muy bajo (un origen propio más en la lista). Sin publicar.

### CAM-019 — Cada usuario elige qué números del resumen del negocio ve (19/11/2026)
- **Motivo.** Un cliente entró a la web y veía solo una tarjeta vacía ("Mirá tu negocio desde el celular") sin caja ni turnos. Además, el resumen era "todo o nada": no se podía elegir qué mostrar.
- **Qué hace.** Aparece el botón **"Elegir qué ver"** en la web (panel de la cuenta → "Tu negocio hoy") y en la pestaña Resumen de la página del celular. Seis datos para tildar: mensajes de hoy; turnos de hoy y del mes; caja (ingresos, gastos y resultado del mes); lo que te deben y lo que debés; cantidad de clientes; documentos sin revisar. Se guarda al tocar cada uno y siempre tiene que quedar al menos uno.
- **Cómo.** La PC sigue mandando los mismos contadores (los que el usuario aceptó al activar "Ver tu negocio desde el celular"). La elección se guarda en la cuenta (`User.resumenVer`) y el **servidor filtra al responder**: `GET /api/licenses/mine` (web) y `GET /api/mobile/estado` (página del celular y .apk). Por eso funciona con las PCs y los .apk ya instalados, sin versión nueva de escritorio. Nuevos `GET/PUT /api/auth/resumen-ver`. Sin elección guardada se muestra todo (nada cambia para los usuarios actuales). Lo que guarda el servidor no se toca: cambiar la elección vuelve a mostrar el dato al instante.
- **Pantallas.** El panel web dejó de rellenar con ceros: solo muestra las tarjetas de los datos que llegaron; "Resultado del mes" exige ingresos y gastos. La página del celular y el .apk ya listaban solo lo que llegaba. Sin selector en el .apk (hereda la elección hecha en la web o en la página del celular).
- **Archivos.** `backend-desktop/lib/resumen-negocio.js` (grupos y filtro), `lib/comandos.js`, `routes/mobile.routes.js`, `routes/licenses.routes.js`, `routes/auth.routes.js`, `models/User.js`; `frontend/src/lib/resumenVer.js`, `components/ElegirResumen.jsx`, `pages/CuentaPanel.jsx`, `pages/CelularPage.jsx`.
- **Pruebas.** `backend-desktop/tests/resumen-ver.test.js` (33 comprobaciones: filtro puro, preferencia, las dos rutas, usuarios sin elección, PC sin resumen; verificado quitando el filtro de cada ruta: falla) y `desktop/tests/resumen-ver-ui.test.js` (17). Suites completas del servidor y de escritorio en verde; la web compila.
- **Límites.** Es una preferencia de lo que se **ve**: la PC sigue enviando todos los contadores permitidos mientras "Ver tu negocio desde el celular" esté activo en la PC. Elegir qué **envía** la PC requeriría versión nueva de escritorio (no incluido). Sigue sin existir la lista de turnos con nombres ni el detalle de la Caja en la web (solo números). Hay que activar el interruptor en la PC una vez.
- **Riesgo.** Bajo: cambio aditivo, sin elección guardada todo se ve igual que antes. Sin publicar (servidor y web).

### CAM-020 — Datos del negocio en el celular y el .apk: agenda, caja, clientes y catálogo (19/11/2026)
- **Motivo.** El .apk solo mostraba estado del bot y unos números; el dueño pidió ver en él "los datos que están en el software". Decisión del dueño (19/11): que la PC suba una copia y quede guardada en la nube (el celular los ve aunque la PC esté apagada), con los cuatro tipos de datos, solo lectura.
- **Qué hace.** Opción nueva, **apagada por defecto**, en el Dashboard de la app de la PC: "Ver los datos de mi negocio en el celular". Al activarla pide confirmación (dice que se suben nombres, teléfonos y montos de clientes, cifrados, y que solo los ve el usuario) y deja elegir qué compartir: **Agenda** (ayer, hoy y los próximos 14 días, con puesto y estado de pago), **Caja** (movimientos del mes con ingresos, gastos y resultado), **Clientes y deudores**, **Catálogo y stock**. En el .apk hay una pestaña nueva **Negocio** (Agenda, Caja, Clientes, Catálogo) con buscador y actualización sola cada 30 s.
- **PC** (`desktop/main/datos-celular.js`, `datos-celular-vivo.js`, `license/license-client.js`, `local-api/server.js`, `index.js`, `perfiles.js`; `frontend/src/components/DatosCelularCard.jsx`, `pages/Dashboard.jsx`). Ajustes en `datos-celular.json`. Un servicio revisa cada 20 s y sube **solo los tipos que cambiaron** (cada 10 s si alguien está mirando, 60 s si no; cada 6 h reenvía todo para mantener viva la copia). Apagar la opción borra todo lo subido; sacar un tipo borra solo ese. Solo el propietario puede activarla (el encargado y el empleado no). Los turnos del bot no mandan su descripción (repite teléfono y email).
- **Servidor** (`backend-desktop`: `lib/datos-negocio.js`, `models/DatosNegocio.js`, `routes/licenses.routes.js`, `routes/mobile.routes.js`, `app.js`). `PUT /api/licenses/datos` valida cada campo con lista fija y topes (400 turnos, 600 movimientos, 500 clientes, 200 deudores, 800 productos; textos acotados), lo guarda **cifrado** (`ENCRYPTION_KEY`) y no lo vuelve a guardar si no cambió; `GET /api/mobile/datos?tipo=` lo devuelve descifrado solo a la cuenta dueña (`Cache-Control: no-store`). Se borra al apagar, al desactivar el equipo y solo a los 30 días sin novedades. No aparece en ninguna vista de administración y nunca se registra su contenido. Tope propio de 2 MB de cuerpo solo para esa ruta y 400 subidas por hora por cuenta.
- **.apk** (`mobile/src/negocio.js`, `pantallas/Negocio.js`, `api.js`, `App.js`). Solo lectura. App 1.0.2 (versionCode 3). Las horas se muestran en hora argentina.
- **Privacidad.** `frontend/src/pages/Privacidad.jsx` ahora explica la opción (opcional, qué incluye, cifrado, borrado, solo lectura) y deja de decir sin excepción que los datos del negocio nunca están en los servidores. Fecha de actualización: 19/11/2026. **Conviene que el dueño revise el texto legal.**
- **Versión.** `desktop/package.json` pasa a **1.0.39**: la 1.0.38 (instalador y paquete de la Store ya armados) no trae esta opción.
- **Pruebas.** `backend-desktop/tests/datos-negocio.test.js` (46: validación, cifrado verificado, aislamiento entre cuentas, equipo ajeno, suscripción vencida, tope, borrar y quitar; verificado quitando el cifrado: falla), `desktop/tests/datos-celular.test.js` (35: cada tipo con datos reales en la base local, nada de otros usuarios, servicio de envío con reintentos y huellas), `desktop/tests/datos-celular-ui.test.js` (7), `mobile/tests/negocio.test.js` (28). Suites completas en verde; la web compila; el JS de Android se empaquetó completo.
- **Límites.** La PC tiene que estar prendida y con internet para actualizar; mientras tanto el celular muestra la última copia ("Actualizado hace…"). Es solo lectura: no se puede cobrar ni cancelar desde el .apk. No hay selector ni esta pantalla en la página web del celular (`/celular`) todavía. No se armó ni se probó el .apk en un celular real, ni el instalador de la 1.0.39.
- **Riesgo.** Medio-bajo: es una función nueva y opcional, apagada por defecto; con ella apagada nada cambia. Lo sensible es que, si se activa, hay nombres y montos de clientes en la nube. Sin publicar.

### CAM-021 — El .apk de Android se actualiza solo (firma fija, aviso y descarga dentro de la app) (19/11/2026)
- **Motivo.** El dueño pidió que el .apk se actualice solo. Hasta hoy: (1) cada armado firmaba con una clave de prueba distinta, así que Android no dejaba instalar encima y había que desinstalar; (2) la app no sabía que existía una versión nueva; (3) la dirección de descarga era una variable de entorno que había que cambiar a mano en cada armado.
- **Firma fija.** `.github/workflows/android.yml` firma con la clave fija de Akira si están cargados los secretos `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD` (zipalign + apksigner, verificación de una sola firma y del paquete, y se borra la clave del servidor de armado). Sin secretos, todo sigue como antes (clave de prueba). `scripts/generar-clave-android.js` crea la clave (PKCS12, RSA 2048, 30 años) sin necesitar Java; el script verificó su salida con OpenSSL (certificado y clave, contraseña obligatoria). `.gitignore` bloquea `*.p12`, `*.jks`, `*.keystore` y `LEEME-SECRETOS.txt`.
- **Release fija.** Cada armado deja el .apk y `android-version.json` (versionCode, versionName, sha256, tamaño, firma, notas) en la release `android-actual`; el `versionCode` sube solo (número de armado + 100). Direcciones que nunca cambian.
- **Servidor** (`backend-desktop/lib/android-ultima.js`, `routes/mobile.routes.js`, `routes/desktop.routes.js`). `GET /api/mobile/android` (sin sesión) devuelve la última versión, validada y con memoria de 10 minutos (si GitHub no responde, sigue con lo último que supo hasta un día). Solo se redirige a archivos del repositorio oficial; la dirección del .apk sale del código, no del archivo de versión. La página de descarga y `/download-android` siguen la última sin variables de entorno (la variable `DESKTOP_ANDROID_URL` queda de respaldo).
- **App** (`mobile/src/actualizar.js`, `AvisoActualizacion.js`, `api.js`, `App.js`, `app.json`). Al abrir y al volver a primer plano (como mucho cada 30 min) consulta; si hay una versión más nueva muestra un aviso, también en la pantalla de ingreso (quien no puede entrar se entera). Si la instalada y la nueva tienen la firma fija: "Actualizar ahora" baja el archivo, comprueba que llegó completo y abre el instalador de Android (que pide confirmar). Si no: explica que hay que desinstalar una vez y abre la descarga. Si falla la consulta no muestra nada. Permiso `REQUEST_INSTALL_PACKAGES`; librerías `expo-file-system` y `expo-intent-launcher`.
- **Límite de Android.** No existe actualización silenciosa fuera de Google Play: siempre aparece la confirmación de Android y la primera vez pide permiso para instalar de esta fuente. Es un toque.
- **Pruebas.** `backend-desktop/tests/android-ultima.test.js` (29), `tests/desktop-mac.test.js` ampliado, `mobile/tests/actualizar.test.js` (36). Se ejecutaron localmente los pasos de versión y de `android-version.json` del armado con un .apk falso (con y sin clave), el YAML valida y el JS de Android se empaquetó completo; `expo prebuild` generó el permiso en el manifiesto. **No se probó** el armado real en GitHub (firma con apksigner) ni la instalación en un celular.
- **Pendiente del dueño.** Crear la clave fija y cargar los 4 secretos (pasos en `docs/ANDROID-FIRMA-Y-ACTUALIZACION.md`). Las instalaciones actuales (firmadas con claves de prueba) tienen que desinstalar e instalar una vez más; desde ahí se actualizan solas.
- **Riesgo.** Bajo: sin los secretos nada cambia en la firma; la consulta y el aviso son aditivos y fallan en silencio. Sin publicar.

### CAM-022 — Pestaña "Hoy" simple en la app del celular: caja y turnos de hoy de un vistazo (19/11/2026)
- **Motivo.** El dueño pidió que ver los datos sea de monitoreo, simple, sin tocar nada. La pantalla "Negocio" del .apk (CAM-020: cuatro secciones, listas largas y buscador) era demasiado para mirar rápido. Además, la app del celular de la web (`/celular`, PWA) se actualiza sola al publicar la web, sin .apk, sin firma ni reinstalación, y sirve también en iPhone.
- **Qué muestra.** La pestaña que se llamaba "Resumen" ahora es **"Hoy"** y arriba tiene: **Caja de hoy** (resultado del día en grande, "entró" y "salió", y lo del mes en chico) y **Turnos de hoy** (hora, cliente, servicio y puesto, con el estado: cobrado, pendiente o confirmado; el que está **en curso** y el **próximo** resaltados, los que ya terminaron atenuados, y cuántos hay mañana). Debajo siguen los números de siempre con "Elegir qué ver" (CAM-019). Solo para mirar: no hay ningún botón que cambie algo.
- **Cómo.** `frontend/src/lib/negocioHoy.js` (cálculos: día y hora en Argentina, caja de hoy a partir de los movimientos del mes, turnos de hoy con en curso/próximo/terminado) y `frontend/src/components/celular/HoyNegocio.jsx` (pide `GET /api/mobile/datos?tipo=agenda|caja` cada 30 s mientras la pantalla se ve). `CelularPage.jsx` la usa.
- **Depende de** lo que sube la PC (CAM-020: "Ver los datos de mi negocio en el celular", opcional y apagado por defecto). Si no está activado, la pantalla lo explica en una línea y deja los números de siempre; si el servidor todavía no tiene el endpoint (o falla), no muestra nada nuevo y no se rompe nada. Se revisó la pantalla con datos de ejemplo en tamaño de celular (con datos, función apagada y servidor viejo).
- **Pruebas.** `desktop/tests/negocio-hoy.test.js` (27: horas y días en Argentina, caja de hoy, turnos de hoy, en curso/próximo, casos vacíos y rotos, y que la pantalla no tenga acciones). Suites completas en verde; la web compila.
- **.apk.** Sigue teniendo la pestaña "Negocio" de CAM-020 (más compleja). Queda como está: la vista simple es la de la app del celular de la web. Se puede simplificar igual si se quiere publicar un .apk nuevo.
- **Límites.** La PC tiene que estar prendida y con internet para actualizar; mientras tanto se ve lo último que subió ("Actualizado hace…"). No incluye clientes ni catálogo en esta pantalla (los datos están subidos y se pueden mostrar si hace falta).
- **Riesgo.** Bajo: pantalla nueva, solo lectura, con todo fallando en silencio. Sin publicar (web).

### CAM-023 — Más detalle en cada turno de la pestaña "Hoy": descripción, precio, duración, profesional y origen (19/11/2026)
- **Motivo.** El dueño pidió que en cada turno se vea a simple vista la descripción, el precio y otros datos útiles, antes de armar el instalador 1.0.39 (los datos los arma la PC).
- **Qué se ve ahora en cada turno** (`frontend/src/components/celular/HoyNegocio.jsx`, `lib/negocioHoy.js`): hora y **duración** ("1 h 30") a la izquierda; cliente en negrita, el **servicio**, el puesto (si no es el general) y **con quién** ("con Carlos"), la **descripción** (hasta dos renglones), de dónde salió ("Reservó por WhatsApp" o "Cargado a mano") y un enlace **Llamar**; a la derecha el **precio** en grande, el estado (Cobrado, Pendiente de pago, Confirmado), **cómo se pagó** ("Mercado Pago", "Efectivo"…) y si está **En curso** o es el **Próximo**. Se revisó la pantalla con datos de ejemplo en tamaño de celular.
- **PC** (`desktop/main/datos-celular.js`). Para los turnos que arma el bot: el título dejó de repetir el nombre del cliente ("Lavado — Camioneta — María" pasa a "Lavado — Camioneta") y de la descripción se saca el teléfono y el email (quedan el ítem, el check-in, la unidad, etc.; antes no se mandaba nada). Para los turnos cargados a mano, la descripción se manda tal cual la escribió el usuario. Se suman `duracionMin`, `profesional` y `origen`.
- **Servidor** (`backend-desktop/lib/datos-negocio.js`). Valida los tres campos nuevos (duración acotada a 24 h, profesional a 60 letras, origen solo "bot" o "manual"); las PCs que no los manden siguen funcionando igual.
- **Pruebas.** Ampliadas `backend-desktop/tests/datos-negocio.test.js`, `desktop/tests/datos-celular.test.js` (turnos del bot y manuales con datos reales en la base local) y `desktop/tests/negocio-hoy.test.js`. Verificadas las dos funciones de limpieza con títulos y descripciones reales del bot (servicios y alojamiento).
- **Límites.** El .apk (pestaña "Negocio" de CAM-020) no muestra los campos nuevos. El teléfono se usa solo para el enlace "Llamar".
- **Riesgo.** Bajo. Sin publicar. Va dentro de la versión 1.0.39 de la PC.

### CAM-024 — La app de la Microsoft Store avisa cuando hay una versión nueva en la Store (19/11/2026)
- **Causa.** En la versión de la Store (`process.windowsStore`) el actualizador de Akira está apagado (las actualizaciones las hace la Store). Resultado: la app nunca decía si había una versión nueva, y "Buscar actualización" respondía que las actualizaciones automáticas "funcionan solo en la app instalada". Para enterarse había que ir a la Store a mirar.
- **Cambio.** `desktop/main/store-actualizacion.js`: al abrir (a los 45 s) y cada 6 horas pregunta al catálogo público de Microsoft (`displaycatalog.mp.microsoft.com`, producto 9PM7BL2V6W22) cuál es la versión **realmente publicada** en la Store. Si es más nueva que la instalada, la app muestra "Hay una versión nueva de Akira en Microsoft Store (x.y.z)" con el botón **Abrir Microsoft Store** (abre la página de Akira en la Store, donde se toca Actualizar). "Buscar actualización" ahora consulta la Store y dice la verdad: "Estás al día: tenés la última versión que hay en Microsoft Store" o "Hay una versión nueva en Microsoft Store". Se usa la versión publicada en la Store y no la del instalador directo, así nunca se avisa de una versión que la Store todavía no tiene (la certificación tarda 1 a 3 días hábiles). Si la Store no responde no se afirma nada (ni "hay nueva" ni "al día").
- **Cableado.** `desktop/main/index.js` (en la Store arranca el vigilante; en la instalación directa sigue el actualizador de siempre), `local-api/server.js` (`/api/app/actualizacion` y `/api/app/buscar-actualizacion` responden con lo de la Store; nuevo `POST /api/app/abrir-tienda`, con sesión), `frontend/src/components/ActualizacionAviso.jsx`. Se verificó contra el catálogo real: hoy informa la 1.0.38.
- **Pruebas.** `desktop/tests/store-actualizacion.test.js` (33): comparación de versiones por número, lectura del catálogo con respuestas rotas, vigilante (misma versión, versión nueva, sin respuesta, nunca sugiere bajar de versión, una sola consulta a la vez, plazos) y cableado.
- **Límites.** Lo ven recién las instalaciones de la Store con esta versión (1.0.39 o posterior): las que están en 1.0.38 o anterior se actualizan una vez por la Store y desde ahí avisan. No se probó dentro de un paquete de la Store real. Windows también actualiza las apps de la Store por su cuenta, pero con demora y sin avisar.
- **Riesgo.** Bajo: solo agrega un aviso y falla en silencio. Sin publicar. Va dentro de la 1.0.39.

### CAM-025 — Cobro de suscripciones: más controles, constancia de cada aviso, diagnóstico y reconciliación con Mercado Pago (20/11/2026)
- **Motivo.** Más de 30 cuentas y ningún pago ni suscripción registrados. Se revisó el cobro de punta a punta: el código está bien, pero (1) en producción corría el cobro anterior a CAM-008, (2) el aviso de pagos de la aplicación de Mercado Pago apuntaba a un servidor viejo en Render (el dueño ya lo corrigió) y las variables de Mercado Pago en Vercel no se habían tocado desde hacía 46 días, así que **si el secreto del webhook regenerado en Mercado Pago no coincide con el de Vercel, el código de CAM-008 habría rechazado con 401 todos los cobros reales**, y (3) no había forma de saber si Mercado Pago llamaba alguna vez: los registros de Vercel guardan solo unas horas.
- **Firma del aviso (cambio de criterio).** Una firma que no coincide ya NO descarta un cobro real: se deja constancia y se procesa igual, porque lo que vale es el pago, que se vuelve a pedir a Mercado Pago con nuestro token (aprobado, monto, referencia). Un aviso falso no puede activar un plan que no se pagó. Con `MP_WEBHOOK_FIRMA_ESTRICTA=1` un aviso sin firma válida sigue rechazándose con 401.
- **Constancia de cada aviso.** Cada aviso de pago queda anotado en la base (`Log`, tipo `bot_payment`, mensajes "Aviso de Mercado Pago · pago N · …"): recibido, sin activar y por qué (estado, referencia ajena, plan desconocido, ya procesado, monto), o error con pedido de reintento. Nunca se anota el token.
- **Controles nuevos antes de activar un plan** (`lib/cobro.js`, `revisarPago`): un pago hecho con credenciales de prueba (`live_mode` false), con devolución (total o parcial) o armado para otro plan que el de la referencia (`metadata.plan_id`) no activa nada. Cada dato se mira solo si Mercado Pago lo informa: los links viejos siguen funcionando.
- **Devoluciones y contracargos.** Si Mercado Pago informa `refunded` o `charged_back` de un pago ya registrado, el ingreso pasa a "reembolsado" y queda un aviso al administrador. El plan NO se quita solo: lo decide el dueño.
- **Panel de administrador** (`backend-desktop/routes/admin.routes.js`, solo admin): `GET /api/admin/pagos/diagnostico` muestra si hay token y secreto (nunca sus valores), si Mercado Pago acepta el token (cuenta conectada), si las credenciales son de prueba, la URL a la que debe avisar Mercado Pago, los últimos avisos anotados y los problemas detectados (incluida una dirección en Render). `POST /api/admin/pagos/reconciliar` busca en Mercado Pago los pagos aprobados de suscripciones de los últimos días (hasta 90, 300 pagos) y marca los que Akira no registró; por defecto solo MIRA, con `{ aplicar: true }` activa el plan de los faltantes con las mismas reglas de siempre y lo anota como acción del administrador.
- **Saldo y facturado con Akira en el panel** (`GET /api/admin/pagos/mercadopago` y `frontend/src/components/AdminMercadoPago.jsx`, arriba de "Ingresos por suscripciones"): muestra el saldo de la cuenta de Mercado Pago (total, para retirar, a liberar), lo facturado con las suscripciones de Akira en los últimos 90 días (bruto, comisiones de Mercado Pago, neto, cuánto del neto ya se liberó y cuánto falta, próxima liberación), lo que Akira tiene registrado para comparar, el estado del cobro (credenciales, dirección de avisos) y un botón para ver los pagos que Mercado Pago cobró y Akira no registró (con confirmación para activarlos). Solo lectura: no mueve plata. Si Mercado Pago no deja leer el saldo con la credencial, lo dice y el resto sigue saliendo. Cuenta aparte los pagos devueltos y no suma los cobros que no son de suscripciones de Akira.
- **Rutas de Mercado Pago permitidas** (`lib/mp-seguridad.js`): además de consultar un pago y crear la preferencia, `/users/me`, `/users/<id numérico>/mercadopago_account/balance` y la búsqueda de pagos con parámetros de solo letras, números y signos de consulta (nunca barras).
- **Pruebas.** `tests/cobro-webhook.test.js` (+20), `tests/cobro.test.js` (+5), `tests/mp-seguridad.test.js` (+2), nuevo `tests/pagos-admin.test.js` (+saldo). `npm test` del servidor en 0. La web compila.
- **Límites.** Nada se probó con un pago real de Mercado Pago. `live_mode`, `transaction_amount_refunded`, el saldo (`/users/<id>/mercadopago_account/balance`, que Mercado Pago puede negar según la cuenta) y el formato de la búsqueda (`/v1/payments/search`) están tomados de la documentación de Mercado Pago, no de un pago real. Los pagos anteriores al 14/10 en un link de precio viejo siguen aceptándose como antes.
- **Riesgo.** Medio (es el camino del dinero), con mitigación: cada control solo ACTÚA sobre datos que Mercado Pago informa y, si faltan, el pago se trata como siempre; el único cambio que afloja una regla (firma) lo compensa volver a pedir el pago a Mercado Pago. **Publicado el 20/11/2026** (servidor akira-licencias y web akira-cloud, con `vercel --prod`). Con esta publicación salieron también los cambios del servidor y de la web de CAM-007 a CAM-024. Verificado en producción: el diagnóstico dice que Mercado Pago acepta el token (cuenta de producción), que los avisos llegan a akira-licencias.vercel.app y que no hay problemas; la reconciliación de 90 días vio 265 pagos aprobados en la cuenta, ninguno de una suscripción de Akira (no hay cobros perdidos); Mercado Pago niega el saldo por API (403) con esta credencial, así que la pantalla muestra "Mirá el saldo en tu cuenta de Mercado Pago". Plan Agencia de un mes regalado a la única persona que intentó pagar (5/9) y correo de disculpas enviado, a pedido del dueño.

### CAM-026 — La pestaña "Hoy" de la web del celular (/celular) usa la misma tarjeta "Tu negocio hoy" del panel (20/11/2026)
- **Motivo.** En akiracloud.lat/celular los números del negocio salían como cuadros planos, todos verdes y sin íconos, con un "T" suelto (el nombre de la PC) sobre ellos y sin "Resultado del mes". En el panel de la cuenta la misma información se ve en una tarjeta ordenada. El dueño pidió que se vea igual.
- **Cambio.** `frontend/src/pages/CelularPage.jsx` (`PestañaResumen`): los números van dentro de una tarjeta "Tu negocio hoy" con el "Actualizado hace… · nombre de la PC" arriba, "Elegir qué ver" adentro, y cuadros con ícono y color propio (mensajes en verde, turnos en celeste, ingresos en verde, gastos y deudas en rojo, lo que te deben en amarillo, clientes en gris). Se agrega "Resultado del mes" (ingresos menos gastos, solo si llegaron los dos), la línea amarilla "Tenés N documento(s) sin revisar en la app" y la nota de que son solo números que la PC envía. Se mantiene que lo "de hoy" o "del mes" de otro día o mes sale como "—", el aviso de números desactualizados y que no se muestra lo que no llegó (sin ceros inventados). Con dos PC se muestra una tarjeta por PC y el nombre de la PC solo aparece cuando hay más de una. Los cuadros quedan en 2 columnas, que es lo que entra en el celular.
- **Diferencia con el panel de la cuenta.** "Turnos del mes" ya no se lista en esta pestaña (el panel de la cuenta tampoco lo muestra). El dato sigue llegando y no se tocó nada del servidor ni de la app de escritorio.
- **Lo primero que se ve.** En la web del celular y en la app nativa (.apk) la pestaña de cómo va el negocio ("Hoy") pasa a ser la primera y la que se abre por defecto, con "Tu negocio hoy" arriba de todo; "Estado" queda segunda. En la web, la caja y los turnos de hoy van debajo de esa tarjeta. Mientras carga se ve una rueda (antes parpadeaba "Todavía no hay datos") y, sin conexión, el aviso de error.
- **App nativa (.apk).** `mobile/src/pantallas/Resumen.js` dibuja la misma tarjeta (con emojis en lugar de íconos, porque la app no trae librería de íconos) y `mobile/App.js` reordena las pestañas. **No se armó un .apk nuevo**: el cambio llega a los celulares cuando se publique la próxima versión de la app.
- **Pruebas.** `desktop/tests/negocio-hoy.test.js`, `desktop/tests/resumen-ver-ui.test.js` y `npm test` de `mobile` en 0; la web compila y los archivos de la .apk se analizan sin errores. No se probó en un celular real.
- **Riesgo.** Bajo: solo cambia cómo se dibujan y se ordenan números que ya llegaban. No toca el servidor ni la PC. **Web publicada el 20/11/2026.**

### CAM-027 — Compartir la contabilidad con otra app (solo lectura): vínculo de Akira con la app del lavadero (22/11/2026)
- **Motivo.** Los socios del lavadero Protección Detailing (uno de ellos, Braian, es tester de Akira) cargan su contabilidad en Akira y quieren verla también en la app oficial del lavadero (`D:\protec detailing`), solo los administradores. Hasta ahora lo que la PC subía a la nube (caja del mes, clientes y deudores, agenda, catálogo) solo lo podía leer la cuenta dueña con su sesión.
- **Cómo funciona (Akira).** El dueño de la cuenta, desde su sesión en la web (Mi cuenta → "Compartir con otra app"), crea un **código de vínculo** (8 caracteres sin letras confusas, de un solo uso, vence a los 10 minutos). La otra app lo canjea (`POST /api/enlaces/canjear`, sin sesión, con tope de 15 intentos cada 10 minutos por IP) y recibe una **llave de acceso** larga al azar (`aklink_…`). Con la llave lee `GET /api/enlaces/datos?tipo=caja|deudores`. Del código y de la llave solo se guarda la huella (sha256): ni la base ni el equipo de Akira pueden recuperarlos. Se revoca en el acto desde la cuenta del dueño (`DELETE /api/enlaces/:id`) o desde la otra app (`DELETE /api/enlaces/yo`).
- **Qué se comparte (alcance "contable").** Solo la caja del mes en curso (resumen, ingresos, gastos y movimientos) y los deudores con su saldo. NO se comparte la lista completa de clientes, ni la agenda, ni el catálogo, ni el email del dueño ni el identificador interno de la PC. La llave no sirve como sesión de la cuenta y una sesión común no sirve como llave. Cada cuenta puede tener hasta 5 vínculos activos y la llave tiene un tope de 300 lecturas por hora. Si la cuenta de Akira está bloqueada no se entrega nada.
- **Archivos (Akira).** `backend-desktop/lib/enlaces.js` (lógica pura), `models/EnlaceApp.js`, `routes/enlaces.routes.js` (montada en `app.js` como `/api/enlaces`), `frontend/src/components/CompartirConOtraApp.jsx` (en `CuentaPanel.jsx`, solo si la cuenta tiene una PC). No toca ningún dato ni ruta existente.
- **Pruebas (Akira).** `tests/enlaces.test.js` (54): código y llave, huellas, un solo uso, vencimiento, tope por IP, alcance y recorte, sin lista de clientes, revocación del dueño y de la otra app, cuenta bloqueada, tope de vínculos. `npm test` del servidor en 0 (1156 comprobaciones). La web compila.
- **Cómo funciona (app del lavadero, repos `masproteciondetailing-back` y `-front`).** Un administrador (rol `root`) pega el código en el panel admin → "Contabilidad Akira". La app del lavadero guarda la llave **cifrada** en su almacén de credenciales y cada 10 minutos (y con "Actualizar ahora") trae caja y deudores hacia adentro: es ella la que llama a Akira, así que no gasta el cupo del túnel de ngrok. Se guarda una copia de solo lectura por mes (se arma un historial mientras esté vinculado) y los deudores. La pantalla muestra ingresos, gastos y resultado del mes, desglose por categoría y por forma de cobro, movimientos y deudores. Todas las rutas (`/api/akira/*`) exigen rol `root`: un empleado o un cliente recibe 403 y no llega nada a Akira. Al desvincular se borran la llave y todo lo traído.
- **Archivos (lavadero).** Back: `src/models/ContabilidadAkira.js`, `src/services/akiraService.js`, `src/Controllers/akiraController.js`, `src/routes/akiraRoutes.js`, `tests/akira.test.js` (22 pruebas con Akira simulada y Mongo en memoria), una línea en `src/server.js` y dos en `index.js`. Front: `src/Component/Admin/ContabilidadAkira.jsx`, la ruta en `src/App.js` y el acceso en `AdminLayout.jsx`.
- **Límites.** (1) Akira guarda en la nube solo la caja del MES EN CURSO: el historial de meses anteriores se arma desde el día del vínculo. (2) Para que haya datos, la PC de Akira tiene que tener activado "Ver los datos de mi negocio en el celular" con Caja y Clientes y deudores tildados, y estar encendida con internet: lo que se ve es lo último que subió. (3) No se probó con una cuenta real ni dentro del servidor del lavadero. (4) En los repos del lavadero hay cambios sin commitear de otro trabajo (Autos en venta, empleados, presupuestos): los de esta función no se commitearon ni se publicaron.
- **Riesgo.** Bajo en Akira (rutas nuevas, aisladas y con topes; nadie las usa hasta que un dueño cree un código). En el lavadero es solo agregado y un fallo del vínculo no afecta al resto de la app. **Sin publicar** ni en Akira ni en el lavadero.
- **Ajuste del 22/11/2026 (pedido del dueño: «de Akira solo hay que traer la caja, ninguna más»).** Un código de vínculo nuevo comparte SOLO la caja del mes (alcance `caja`, el que se ofrece por defecto y el que dice la pantalla «Compartir con otra app»). El alcance `contable` (caja + deudores) queda únicamente para que un vínculo ya creado siga andando igual. La app del lavadero tampoco pide ni guarda los deudores (en «Límites», el punto 2 queda así: basta con Caja tildada). Archivos: `lib/enlaces.js`, `routes/enlaces.routes.js`, `tests/enlaces.test.js` (56), `CompartirConOtraApp.jsx`. **Sin publicar.**

### CAM-028 — Escanear productos con el celular durante una venta, como una caja registradora de supermercado (14/12/2026)
- **Motivo.** En "Vender" de la PC ya se podía escanear con un lector USB (tipear el código y Enter), pero no con el celular. El dueño pidió poder usar el celular como lector de código de barras durante una venta, para facilitarle las cosas al cliente, sin tocar nada de lo que ya funciona.
- **Cómo funciona.** Nueva pestaña **"Vender"** en la app del celular (`/celular`): se toca "Escanear", se apunta la cámara a cada código y cada lectura se manda al momento por un socket de la nube (evento `venta:codigo`, el mismo servidor de Render que ya usan los avisos). La PC, si tiene la pantalla "Vender" (venta rápida) abierta, recibe el código y agrega el producto a la venta en curso (mismo criterio que el lector USB: busca por `codigo` en el Catálogo). La cámara queda abierta y sigue escaneando uno tras otro (no se cierra con cada lectura), como el lector de un supermercado; no repite el mismo código si queda quieto frente a la cámara (1,5 s de por medio).
- **Por qué un canal aparte.** Adentro del escritorio, el socket de `useSocket.js` apunta al servidor LOCAL de la PC (loopback, para que ande sin depender de internet en otras funciones) y nunca recibiría lo que manda el celular por la nube. Para esto se abre una conexión nueva y aislada directo a la nube, solo mientras la pantalla "Vender" está abierta, sin tocar `useSocket.js` ni el servidor local (`desktop/main/local-api/server.js` sigue igual, con su candado de siempre).
- **Archivos.** `backend/server.js` (un `socket.on('venta:codigo', …)` más, al lado del `join-room` ya existente, que reenvía el código a las demás pestañas/dispositivos de la misma cuenta). `frontend/src/lib/productoCelular.js` (`iniciarEscaner` suma una opción `continuo` que no cierra la cámara al leer; por defecto sigue igual que antes). `frontend/src/components/celular/Escaner.jsx` (se saca la cámara de `CargarProducto.jsx` a su propio archivo para no duplicarla; mismo comportamiento de antes). `frontend/src/components/celular/VenderCelular.jsx` (pantalla nueva). `frontend/src/hooks/useVentaEscaneo.js` (conexión nueva y aislada a la nube, solo para esto). `frontend/src/components/VentaRapida.jsx` y `frontend/src/pages/CelularPage.jsx` (cableado de la pestaña y del escaneo).
- **Pruebas.** El frontend compila (`vite build`, sin errores nuevos) y `backend/server.js` pasa la verificación de sintaxis. No hay suite de pruebas automáticas para React ni para el socket.io de `backend` (tampoco la tiene el `join-room` que ya estaba). No se probó todavía con un celular y una PC reales.
- **Límites.** Hace falta que el celular y la PC tengan internet y la misma cuenta con sesión iniciada; no hace falta activar "Controlar desde la app del celular" (este canal no usa ese mecanismo). Si la PC no tiene "Vender" abierto en ese momento, el código escaneado se pierde (no queda en espera, a diferencia de "Productos").
- **Riesgo.** Bajo: todo lo nuevo es agregado (una pestaña, un hook, un handler de socket) y no se tocó el comportamiento de nada que ya funcionaba. **Sin publicar.**
