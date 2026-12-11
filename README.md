# 🎩 Monopoly TAK TAK

Clon del clásico juego de mesa para el navegador, con temática **TAK TAK**.
Sin dependencias, sin instalación y sin conexión: abre `clasico.html` y juega.

Todo el juego se abre desde un solo enlace: `index.html` es la aplicación con pestañas
(Hub, Clásico, Duelos, Historia, Arena, Minar, Cuenta, Guía, Admin, Lanzar y Seguridad).
Cada pestaña carga su vista en el mismo contenedor y actualiza el hash, sin enlaces sueltos.

![estado](https://img.shields.io/badge/estado-jugable-35d07f)
> Producción: PostgreSQL + minería on-chain V2. Contrato
> `0xE8B50Fd0167A405F80964E6f934Ce7cd38a04D7C` verificado en Polygonscan.
> Informe de seguridad y riesgos: [AUDIT.md](AUDIT.md).

## ✨ Características

- **Tablero completo de 40 casillas** con las 8 familias de colores, 4 estaciones y 2 compañías.
- **2 a 4 jugadores** en el mismo dispositivo: cada uno puede ser humano o IA.
- **IA** que compra, construye, hipoteca, puja en subastas y **propone tratos** para completar monopolios.
- **Reglas clásicas**: alquileres escalados, grupos de color, construcción equilibrada, hoteles,
  hipotecas con interés, cárcel, dobles, impuestos, Suerte y Arca Común.
- **Subastas** cuando un jugador rechaza comprar.
- **Tratos** entre jugadores: intercambio de propiedades y efectivo con previsualización.
- **Guardado local** de la partida en el navegador.
- **Clasificación global** de mejores partidas, guardada en PostgreSQL.
- **Registro con correo electrónico**: cada jugador crea su cuenta y mantiene su saldo $MPOLY.
- **Minado ⛏️** en los 6 mundos: cada minado reparte 80% al jugador y 20% a la caja de administración.
- **Contrato $MPOLY desplegable** con `npm run contract:deploy`, correo de administración en cadena y el mismo reparto 80/20.
- **Minería on-chain con vales firmados**: el servidor firma los mpg no cobrados y el usuario cobra en MetaMask.
- **Correo SMTP opcional**: bienvenida al registrarse y aviso al administrador.
- **Panel de administración** para `eliecerdepablos@gmail.com`: usuarios, minado total y caja del 20%.
- Interfaz responsive con animaciones, registro de eventos y detalles de cada propiedad.

## 🚀 Cómo jugar

### Con clasificación global (recomendado)

El servidor sirve el juego y guarda las mejores partidas en PostgreSQL:

```bash
npm install
DATABASE_URL="postgres://..." npm start
```

Abre <http://localhost:3000>. Cuando ganas, tu puntuación se envía sola y el modal
muestra la clasificación. La cadena de conexión llega por variable de entorno y
**nunca se guarda en el repositorio** (`.env` está en `.gitignore`; usa `.env.example`
como plantilla). `npm start` y `npm run contract:deploy` cargan `.env` automáticamente
si existe; las variables ya definidas en el entorno tienen prioridad.

Sin `DATABASE_URL` el servidor funciona igual y la clasificación aparece como no disponible.

### Solo el juego (sin backend)

Necesitas servir los archivos por HTTP (los módulos ES no funcionan con `file://`):

```bash
python3 -m http.server 8000
```

Luego abre <http://localhost:8000> en el navegador.

## 🔌 API

| Ruta | Método | Qué hace |
|---|---|---|
| `/api/auth/status` | GET | Indica si hay servidor de cuentas, el correo de administración y el estado del contrato |
| `/api/contract` | GET | Devuelve dirección, red, explorador y correo de administración del contrato $MPOLY |
| `/api/email/test` | POST | Envía un correo de prueba al administrador (solo administración) |
| `/api/auth/register` | POST | Crea la cuenta con `{ email, name, password }` y abre sesión |
| `/api/auth/login` | POST | Entra con `{ email, password }` |
| `/api/auth/logout` | POST | Cierra la sesión |
| `/api/auth/me` | GET | Devuelve la cuenta de la sesión |
| `/api/mining/mine` | POST | Mina en un mundo: `{ worldId }` |
| `/api/mining/me` | GET | Saldo, minado, caja aportada, historial y mpg pendientes de cobro |
| `/api/mining/config` | GET | Red, contrato, firmante, pesos y factor de la minería on-chain |
| `/api/mining/voucher` | POST | Firma un vale para cobrar en MetaMask: `{ user, peerId, nonce }` |
| `/api/mining/confirm` | POST | Confirma el cobro on-chain: `{ reportHash, txHash }` |
| `/api/admin/summary` | GET | Usuarios y totales (solo la cuenta de administración) |
| `/api/leaderboard` | GET | Mejores partidas |
| `/api/scores` | POST | Guarda una puntuación |
| `/health` | GET | Salud del servicio |

La cuenta **eliecerdepablos@gmail.com** recibe el rol `admin` al registrarse: es la única
que puede abrir el panel de administración. En GitHub Pages no hay servidor, así que las
cuentas y el minado se guardan en el navegador (modo local); con `npm start` viven en la
API y en PostgreSQL.

### Contrato de $MPOLY

`contracts/Monopolygon.sol` es el token ERC-20 del juego (sin dependencias externas):

- Minado por mundo con el mismo multiplicador que la web (x2.8 a x4.0 sobre 10 mpg).
- 20% de cada minado a la caja de administración (`adminBox`) y 80% al jugador. La caja
  queda retenida en el contrato hasta que administración ejecuta `withdrawAdminBox()`.
- Correo de administración en cadena (`adminEmail`), por defecto
  **eliecerdepablos@gmail.com**, actualizable con `setAdminEmail()` solo por administración.
- Enfriamiento de 60 segundos, tope de 21.000.000 MPOLY, pausa de emergencia y vistas
  `miningPreview(worldId)` y `cooldownLeft(player)` para ver el reparto antes de minar.
- El bruto y la caja se redondean a MPOLY enteros igual que `js/mundos.js`, así la web y
  el contrato pagan exactamente lo mismo en los seis mundos.

#### Lanzar el contrato

El comando compila con solc y despliega con ethers en la red que indique `MPOLY_RPC_URL`
(por ejemplo Polygon Amoy para probar o Polygon para producción):

```bash
export MPOLY_RPC_URL="https://rpc-amoy.polygon.technology"
export MPOLY_PRIVATE_KEY="0x..."          # cuenta con gas; nunca se sube al repositorio
export MPOLY_INITIAL_SUPPLY="0"          # suministro inicial para el despliegue
export MPOLY_ADMIN_EMAIL="eliecerdepablos@gmail.com"

npm run contract:check                   # compila y muestra el resumen, sin enviar nada
npm run contract:deploy                  # despliega y escribe contracts/deployment.json
```

`contracts/deployment.json` guarda dirección, red y transacción; está en `.gitignore`.
Para que la web muestre el contrato y lo conecte con las cuentas por correo, define en el
servidor (o en Render):

```bash
MPOLY_CONTRACT_ADDRESS=0x...             # dirección devuelta por contract:deploy
MPOLY_CHAIN_ID=80002                     # 80002 Amoy, 137 Polygon
MPOLY_EXPLORER_URL=https://amoy.polygonscan.com
```

Para **Polygon real** usa `MPOLY_RPC_URL=https://polygon-bor-rpc.publicnode.com`,
`MPOLY_CHAIN_ID=137` y `MPOLY_EXPLORER_URL=https://polygonscan.com`. El contrato se
despliega desde la cuenta que firma; esa cuenta queda como `admin` hasta que se cambie
con `setAdmin()`.

`/api/contract` y `/api/auth/status` publican esos datos, y las páginas **Mi cuenta**,
**Minado** y **Administración** los muestran junto al correo de administración.

La lógica del contrato se ejecuta de extremo a extremo en una EVM local con
`npm run test:contract` (solc + @ethereumjs/evm): despliegue, minado, 20%, enfriamiento,
correo de administración, pausa y tope de suministro.

### Minería on-chain con vales firmados

`contracts/MonopolygonMining.sol` es el token preparado para cobrar la minería en
MetaMask. El contrato no se fía de las unidades que manda el cliente: solo paga si
recibe un vale firmado por el oráculo del servidor.

`contracts/MonopolygonMiningV2.sol` es la versión de lanzamiento con **10.000.000 MPOLY**:
**1.000.000 (10 %)** van a la wallet que despliega para crear el pool y
**9.000.000 (90 %)** quedan en el contrato como fondo de recompensas. `lanzar.html`
despliega esta versión y `liquidez.html` añade el pool MPOLY/POL o MPOLY/USDT en QuickSwap.

- Token `monopolygon` (`mpoly`), 18 decimales, con el fondo inicial acuñado al propio
  contrato para pagar recompensas.
- `claimMiningReward(reportHash, relayUnits, storeUnits, uptimeUnits, callUnits,
  reputationUnits, deadline, signature)`.
- Pesos idénticos en contrato y servidor: relay 5, store 8, uptime 1, call 10,
  reputation 3. En Monopolygon los mpg minados y no cobrados viajan como `relayUnits`.
- `rewardFactor = 1e15` (0,001 MPOLY por punto), halving por intervalos, tope anual,
  tope por cobro, espera entre cobros, pausa y anti-replay por `reportHash`.
- El digest es `keccak256(abi.encode(chainId, contract, user, reportHash, unidades...,
  deadline))`. El servidor firma ese digest con `signMessage`; el contrato verifica con
  `ecrecover` y el prefijo estándar de Ethereum.
- El servidor solo firma `balance - claimed` (mpg netos no cobrados). Al emitir el vale,
  esas unidades quedan reservadas para impedir dos cobros del mismo minado.

#### Clave del oráculo

La clave del firmante está en `.env` como `REPORT_SIGNER_KEY` y tiene una copia en
`~/.monopolygon/oracle.key` con permisos `600`. La dirección pública del oráculo es
`0xcE38e9122196B05AA77f6b731786033749dF52b9`. Nunca se imprime la clave ni se sube al
repositorio. Si se pierde, el owner del contrato puede cambiarla con `setReportSigner()`.

#### Desplegar el token de minería

Despliegue actual en Polygon mainnet:
`0xE8B50Fd0167A405F80964E6f934Ce7cd38a04D7C`.

```bash
npm run contract:page    # genera lanzar.html con el firmante y los parámetros
```

Abre `lanzar.html`, conecta MetaMask, elige **Polygon mainnet 137** o **Polygon Amoy
80002** y pulsa **Lanzar contrato**. La wallet que firma queda como `owner`. Después,
copia la dirección del contrato en `.env` y en Render:

```bash
MINING_CONTRACT=0x...
MPOLY_CONTRACT_ADDRESS=0x...
CHAIN_ID=137
REPORT_SIGNER_KEY=0x...          # el mismo que está en .env; no se muestra
VOUCHER_TTL_SECONDS=600
```

La página **Minado** muestra el contrato, el fondo y los mpg pendientes. Al pulsar
**Cobrar en Polygon**, pide el vale al servidor y abre MetaMask para firmar el cobro.
El servidor confirma el `txHash` y marca las unidades como cobradas.

La misma página tiene **Auto-minar**: marca la casilla y mina el mejor mundo cada 60 s
mientras la página esté abierta. El servidor sigue imponiendo el enfriamiento.

También incluye **Añadir $MPOLY** a MetaMask, **Cambiar a USDT** (Uniswap en Polygon)
y **Abrir en MetaMask (móvil)**. La conexión intenta primero la wallet inyectada, luego
EIP-6963 y, si no hay wallet, abre MetaMask en el móvil. Para conectar desde Chrome/Safari
sin abrir MetaMask, pon un Project ID de Reown en `walletConnectProjectId` de
`js/config.js` y la app usará WalletConnect. El USDT de Polygon (USDT0) está en
`0xc2132D05D31c914a87C6611C10748AEb04B58e8F`; el swap solo funciona si existe un pool
de liquidez MPOLY/USDT.

Si el firmante del contrato no coincide con el servidor, abre
`seguridad-contrato.html`, conecta la wallet owner y usa los botones para pausar,
cambiar el firmante con `setReportSigner()` y reanudar. Ahí también puedes bajar el
**tope anual** con `setAnnualMintCap()` para alargar el fondo de recompensas.

Verificación local:

```bash
npm run test:mining
```

Comprueba digest, `verifyMessage`, vale válido, firma de otra clave, vale caducado,
anti-replay, cooldown, halving, tope anual, tope por cobro, pausa y cambio de owner.

### Correo SMTP

El servidor puede enviar correos reales con cualquier SMTP (Gmail, Brevo, Mailgun, SES,
un servidor propio...). Se configura solo con variables de entorno:

```bash
SMTP_HOST="smtp.ejemplo.com"
SMTP_PORT="587"                 # 465 si usas SSL directo
SMTP_SECURE="false"             # true para el puerto 465
SMTP_USER="cuenta@ejemplo.com"
SMTP_PASS="..."                 # nunca se sube al repositorio
SMTP_FROM="Monopolygon <no-reply@ejemplo.com>"
```

Con SMTP configurado:

- Al registrarse, el jugador recibe un correo de bienvenida.
- El correo de administración recibe un aviso por cada cuenta nueva.
- En **Administración** aparece el estado del correo y el botón
  **Enviar correo de prueba**, que usa `POST /api/email/test` (solo administración).

Si faltan `SMTP_HOST` o `SMTP_FROM`, el correo queda desactivado y el registro sigue
funcionando con normalidad. `npm run test:mail` prueba la configuración, la bienvenida,
el aviso al administrador, el correo de prueba y que un fallo de SMTP no rompa el registro.



| Ruta | Método | Qué hace |
| --- | --- | --- |
| `/api/leaderboard?limit=10` | GET | Devuelve las mejores puntuaciones (límite 1–50) |
| `/api/scores` | POST | Guarda una puntuación `{name, netWorth, turns, players}` |

El servidor valida los datos, limita el tamaño de las peticiones y aplica un tope de
10 envíos por minuto y dirección. Los archivos ocultos (`.env`, `.git`) nunca se sirven.

## 🎮 Reglas implementadas

| Elemento | Comportamiento |
| --- | --- |
| Salida | Cobras $200 al pasar |
| Propiedades | Se compran al caer; si rechazas, van a subasta |
| Grupo de color | Alquiler base ×2 sin casas; permite construir |
| Construcción | Equilibrada: no puedes sacar más de 1 casa de ventaja |
| Estaciones | Alquiler $25 / $50 / $100 / $200 según cuántas poseas |
| Compañías | Alquiler 4× dados (10× con ambas) |
| Hipoteca | Recibes la mitad del precio; recuperar cuesta +10% |
| Cárcel | Pagas $50, usas carta o sacas dobles; tras 3 turnos pagas |
| Dobles | Repites turno; tres dobles seguidos te llevan a la cárcel |
| Bancarrota | Si no puedes pagar ni hipotecando, tus bienes pasan al acreedor |

## 🧪 Pruebas

El motor es agnóstico de la interfaz y se prueba de forma headless:

```bash
npm run test:sim      # simulaciones headless del motor
npm run test:server   # servidor y API de clasificación
npm run test:auth     # cuentas por correo, minado y administración
npm run test:mail     # SMTP: configuración, bienvenida y correo de prueba
npm run test:mineria  # reglas de recompensa compartidas
npm run test:contract # compila y ejecuta el contrato en una EVM local
npm run test:mining   # vales firmados, anti-replay y endpoints on-chain
npm run test:deploy   # valida la configuración de despliegue
npm run test:ui       # interfaz sobre jsdom
node test/integration.mjs   # interfaz + servidor + clasificación, sin mocks
```

La suite del motor juega 60 partidas completas con IA (verificando invariantes: dinero no
negativo, propiedades sin duplicados, construcciones equilibradas), ejercita los caminos de
decisión humanos (tiradas, compras, subastas, cárcel, recaudación y tratos) y valida
alquileres, hipotecas, bancarrota, tratos, subastas y el guardado.

La suite del servidor comprueba la validación de puntuaciones, el orden de la clasificación,
los límites, el servido de archivos y que los archivos ocultos y las rutas de escape quedan
bloqueados.

La suite de interfaz simula pulsaciones reales de botones sobre un DOM simulado y juega
una partida completa con un generador de números determinista.

La prueba de integración arranca el servidor de verdad, envía la puntuación por HTTP y
comprueba que se guarda y se muestra en el modal del ganador.

La suite del contrato compila con solc y despliega en una EVM local (`@ethereumjs/evm`)
para comprobar el reparto 80/20, la caja retenida, el enfriamiento, el correo de
administración, la pausa, el cambio de administrador y el tope de suministro.

## 🗂️ Estructura

```
index.html         Portada Monopolygon (cartas NFT)
clasico.html       Juego de mesa
cuenta.html        Registro y sesión con correo
mineria.html       Minado $MPOLY
admin.html         Panel de administración
guia.html          Guía del jugador: jugar, ganar y minar
css/styles.css     Estilos
js/data.js         Tablero, grupos, precios y alquileres
js/cards.js        Cartas de Suerte y Arca Común
js/engine.js       Motor de reglas, IA, subastas y tratos
js/ui.js           Render del tablero y modales
js/api.js          Cliente de la clasificación global
js/main.js         Configuración y arranque
js/cuenta.js       Cliente de cuentas, minado y contrato
js/wallet.js       Conexión de wallet: inyectada, EIP-6963, MetaMask y WalletConnect
js/config.js       Configuración pública (WalletConnect, USDT, swap)
server/server.mjs  Servidor HTTP, cuentas y API (PostgreSQL)
server/mailer.mjs  Correo SMTP opcional
server/load-env.mjs  Carga de .env para npm start y despliegue
server/voucher.mjs  Firma y verificación de vales de minería
contracts/Monopolygon.sol  Token ERC-20 clásico con minado por mundos
contracts/MonopolygonMining.sol  Token con minería firmada por oráculo
contracts/MonopolygonMiningV2.sol  Lanzamiento 10M con 10% para liquidez
scripts/contract-lib.mjs   Compilación de los contratos
scripts/deploy-contract.mjs  Comando npm run contract:deploy
scripts/build-mining-v2-page.mjs  Genera lanzar.html para V2
scripts/mining-v2-launch-template.html  Plantilla de despliegue V2
lanzar.html        Página MetaMask para desplegar el token de minería
liquidez.html      Añade el pool MPOLY/POL o MPOLY/USDT en QuickSwap
seguridad-contrato.html  Pausa y cambia el firmante del contrato
test/sim.mjs       Pruebas headless del motor
test/server.mjs    Pruebas del servidor y la API
test/auth.mjs      Pruebas de cuentas, minado y administración
test/mail.mjs      Pruebas de correo SMTP
test/contract.mjs  ABI y tamaño del contrato clásico
test/contract-runtime.mjs  Contrato clásico en una EVM local
test/contract-mining.mjs  Contrato de vales en una EVM local
test/contract-mining-v2.mjs  V2 de 10M y asignación de liquidez
test/mining-onchain.mjs  Endpoints de vales y cobro on-chain
test/deploy.mjs    Validación de la configuración de despliegue
test/ui.mjs        Pruebas de interfaz con jsdom
test/integration.mjs  Pruebas de integración de extremo a extremo
```

## ☁️ Despliegue en Render

El repositorio incluye `render.yaml`, así que el despliegue es casi automático:

1. Entra en <https://render.com> y crea una cuenta (puedes entrar con GitHub).
2. Pulsa **New → Blueprint** y elige el repositorio `Eliecer221/Monopolygon`.
3. Render lee `render.yaml` y pide el valor de `DATABASE_URL`. Pega ahí la cadena de
   conexión de PostgreSQL (la misma que usas en local). No la escribas en el repositorio.
4. (Opcional) añade `MPOLY_CONTRACT_ADDRESS`, `MPOLY_CHAIN_ID` y `MPOLY_EXPLORER_URL`
   para que la web muestre el contrato desplegado y lo conecte con las cuentas por correo.
   Si quieres correo real, añade también `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`,
   `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`.
5. Para la minería on-chain añade `MINING_CONTRACT` (la misma dirección),
   `CHAIN_ID=137`, `REPORT_SIGNER_KEY` (cópiala de `.env` o de
   `~/.monopolygon/oracle.key`) y `VOUCHER_TTL_SECONDS=600`.
6. Pulsa **Apply**. Cuando termine, tendrás una URL del tipo
   `https://monopoly-tak-tak.onrender.com`.

La app arranca con `npm start`, expone `/health` para la comprobación de vida y sirve
el juego y la clasificación en el mismo dominio, así que no hace falta configurar nada
en el cliente.

### Alternativa sin `render.yaml`

Si prefieres crearlo a mano: **New → Web Service**, conecta el repositorio y usa
`npm install` como comando de construcción, `npm start` como comando de arranque y
`/health` como ruta de salud. Añade `DATABASE_URL` en **Environment**.

### Aviso del plan gratuito

En el plan gratuito la instancia se **duerme tras unos 15 minutos sin visitas**; la
primera visita después tarda unos 30–60 segundos en responder. Es normal y no afecta
a los datos: las puntuaciones siguen en Atlas.

## 📄 Licencia

MIT.
