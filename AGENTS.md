# Monopoly TAK TAK

Clon del clásico juego de mesa para el navegador. HTML, CSS y JavaScript sin
dependencias de ejecución.

## Arquitectura

- `js/engine.js` — motor de reglas, IA, subastas y tratos. No toca el DOM: emite
  eventos (`turn`, `decision`, `log`, `gameover`, ...) y pide decisiones con
  `ask()`, que usa una pila (`pendingStack`) para soportar decisiones anidadas
  (por ejemplo, un trato durante la fase de fin de turno).
- `js/ui.js` — render del tablero y modales. Consume eventos del motor.
- `js/data.js` — tablero, grupos de color y tablas de alquiler. El estado
  mutable del tablero (hipotecas y casas) vive en `BOARD`; `resetBoardState()`
  lo limpia entre partidas.
- `js/cards.js` — cartas de Suerte y Arca Común.
- `js/api.js` — cliente de la clasificación global. `apiEnabled()` decide si hay
  backend (variable `TAKTAK_API_BASE` o protocolo HTTP).
- `js/main.js` — configuración, guardado/carga y arranque.
- `index.html` es la app única con una barra de pestañas: Hub, Clásico, Duelos, Historia,
  Arena, Minar, Cuenta, Guía, Admin, Lanzar y Seguridad. Cada pestaña carga su vista en un
  iframe y actualiza el hash; no hay enlaces sueltos en la navegación principal.
  `duelos.html`, `historia.html`, `arena.html` y `clasico.html` son las vistas; el juego de
  mesa es el que cargan `test/ui.mjs` e `test/integration.mjs`.
- `cuenta.html`, `mineria.html` y `admin.html` usan `js/cuenta.js`: hablan con la API
  cuando hay servidor y caen a `localStorage` en GitHub Pages.
- `contracts/MonopolygonMiningV2.sol` es la versión de lanzamiento: 10.000.000 MPOLY,
  10 % (1.000.000) a la wallet que despliega para liquidez y 90 % (9.000.000) al fondo
  de recompensas. `liquidez.html` crea el pool MPOLY/POL o MPOLY/USDT con el router de QuickSwap.
- `js/wallet.js` conecta la wallet en cascada: proveedor inyectado, EIP-6963, enlace a
  MetaMask en móvil y WalletConnect opcional. `js/config.js` guarda el Project ID de
  Reown, la dirección USDT de Polygon, el router/factory de QuickSwap y el swap.
- `guia.html` es la guía del jugador: explica el tablero, las estrategias, el minado,
  el cobro en MetaMask, el fondo, el cambio a USDT y la conexión móvil.
- `js/mundos.js` define los 6 mundos y las reglas de minado; lo importan el navegador y
  `server/server.mjs`, así la recompensa y el 20% de la caja no se pueden desincronizar.
- `contracts/Monopolygon.sol` es el token ERC-20 con el mismo minado. Guarda el correo
  de administración (`adminEmail`, por defecto `eliecerdepablos@gmail.com`), retiene la
  caja del 20% en el contrato y expone `miningPreview()` y `cooldownLeft()`.
  `miningPreview()` redondea bruto y caja a MPOLY enteros igual que `js/mundos.js`;
  `test/contract-runtime.mjs` compara los seis mundos contra `rewardFor()`.
  `scripts/deploy-contract.mjs` lo compila y despliega con ethers (`npm run contract:deploy`);
  `test/contract-runtime.mjs` lo ejecuta en una EVM local (`@ethereumjs/evm`).
- `contracts/MonopolygonMining.sol` es el token con minería firmada por oráculo:
  fondo en el propio contrato, `claimMiningReward(...)` con digest
  `keccak256(abi.encode(chainId, contract, user, reportHash, unidades..., deadline))`,
  anti-replay, halving, tope anual, tope por cobro, cooldown y `setReportSigner`.
  `server/voucher.mjs` firma el mismo digest con `signMessage`; el contrato verifica
  con `ecrecover` y el prefijo estándar de Ethereum.
- La clave del oráculo está en `.env` (`REPORT_SIGNER_KEY`) y en
  `~/.monopolygon/oracle.key` con permisos 600. Su dirección pública es
  `0xcE38e9122196B05AA77f6b731786033749dF52b9`. Nunca se imprime ni se sube al repo.
- `lanzar.html` se genera con `npm run contract:page` y despliega el token de minería
  desde MetaMask; la wallet que firma queda como `owner`.
- La cuenta `eliecerdepablos@gmail.com` es la única con rol `admin`.
- `server/server.mjs` — servidor HTTP, cuentas por correo y API. `createServer()`
  acepta un `store` inyectable para las pruebas; sin `MONGODB_URI` responde 503.
  `/api/contract` y `/api/auth/status` publican la dirección, red y correo del contrato.
- `server/mailer.mjs` — correo SMTP opcional. Sin `SMTP_HOST`/`SMTP_FROM` no envía nada
  y el registro sigue funcionando. Envía bienvenida al registrarse, aviso al
  administrador por cuenta nueva y el correo de prueba de `/api/email/test`.

## Comandos

```bash
npm run test:sim    # simulaciones headless del motor
npm run test:server # servidor y API de clasificación
npm run test:auth   # cuentas por correo, minado y administración
npm run test:mail   # SMTP: configuración, bienvenida y correo de prueba
npm run test:mineria # reglas de recompensa compartidas
npm run test:contract # ABI + contrato clásico en una EVM local
npm run test:mining   # vales firmados, anti-replay y endpoints on-chain
npm run test:deploy  # validación de la configuración de despliegue
npm run test:ui     # pruebas de interfaz (jsdom)
node test/integration.mjs  # interfaz + servidor + clasificación, sin mocks
npm start           # juego + clasificación (requiere MONGODB_URI)
npm run serve:static # solo el juego, sin backend
npm run contract:check  # compila el contrato sin desplegar
npm run contract:deploy # despliega $MPOLY y escribe contracts/deployment.json
npm run contract:page   # genera lanzar.html con el firmante y los parámetros
```

## Notas de mantenimiento

- El motor debe seguir siendo independiente del DOM para poder simular partidas.
- `pause()` se salta la espera cuando `speed >= 1000`; las pruebas lo usan.
- El registro de eventos se recorta a 500 entradas en el motor y 120 en la interfaz.
- Cualquier cambio de reglas necesita una aserción nueva en `test/sim.mjs`.
- La cadena de conexión de MongoDB llega por variable de entorno (`MONGODB_URI`).
  Nunca debe escribirse en el repositorio: `.env` está ignorado. El servidor
  bloquea los archivos ocultos (`.env`, `.git`) y las rutas de escape.
  `npm start` y `npm run contract:deploy` cargan `.env` con `server/load-env.mjs`;
  las pruebas no lo cargan para no depender de la configuración local.
- El despliegue del contrato usa `MPOLY_RPC_URL` y `MPOLY_PRIVATE_KEY` solo en el
  entorno. La clave privada nunca se escribe en el repositorio ni se imprime.
  `contracts/deployment.json` está ignorado; para conectar la web se usan
  `MPOLY_CONTRACT_ADDRESS`, `MPOLY_CHAIN_ID` y `MPOLY_EXPLORER_URL`.
- El correo de administración vive en tres sitios que deben coincidir:
  `ADMIN_EMAIL` en `js/mundos.js`, el constructor del contrato y `MPOLY_ADMIN_EMAIL`
  al desplegar. `setAdminEmail()` permite cambiarlo en cadena.
- El SMTP se configura con `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
  `SMTP_PASS` y `SMTP_FROM`. La contraseña nunca se escribe en el repositorio ni se
  registra en logs. Sin configuración, `mail.send()` devuelve "smtp no configurado"
  y el registro continúa; `test/mail.mjs` cubre los dos caminos.
- El digest del vale debe coincidir entre `server/voucher.mjs` y
  `MonopolygonMining.voucherDigest()`. `test/contract-mining.mjs` compara ambos.
  El servidor firma con `signMessage` y el contrato usa el prefijo estándar; no cambies
  uno sin el otro.
- Al emitir un vale, el servidor reserva los mpg en `claimed` para que no se puedan
  firmar dos vales por el mismo minado. Si el vale caduca, las unidades siguen
  reservadas; es deliberado para evitar dobles cobros.
- `MINING_CONTRACT` y `CHAIN_ID` del servidor deben apuntar a la red donde se desplegó
  `lanzar.html`. `REPORT_SIGNER_KEY` debe corresponder al `reportSigner` del constructor.
- La interfaz consulta la clasificación **después** de enviar la puntuación;
  invertir ese orden reintroduce una condición de carrera.
- `render.yaml` define el despliegue en Render (plan gratuito, `npm start`,
  salud en `/health`). `MONGODB_URI` se marca `sync: false` para que se introduzca
  en el panel y no viaje en el repositorio.
- En el plan gratuito la instancia se duerme tras unos 15 minutos sin visitas; la
  primera petición tarda en despertar. No es un fallo.
- El móvil es el dispositivo principal, así que el bloque `@media (max-width: 620px)`
  de `css/styles.css` es parte del contrato: el modal se alinea arriba y no desborda,
  los botones de juego quedan fijos abajo (`.actions`) y los controles miden 44px o más.
  `test/ui.mjs` comprueba estas reglas para que no se pierdan.
