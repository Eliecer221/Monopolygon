# 🎩 Monopoly TAK TAK

Clon del clásico juego de mesa para el navegador, con temática **TAK TAK**.
Sin dependencias, sin instalación y sin conexión: abre `clasico.html` y juega.

Todo el juego se abre desde un solo enlace: `index.html` es la aplicación que carga las
secciones, `hub.html` el Hub del Multiverso, `duelos.html` el duelo de cartas NFT,
`historia.html` el modo historia, `arena.html` la arena de duelo y `clasico.html` el juego
de mesa.

![estado](https://img.shields.io/badge/estado-jugable-35d07f)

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
como plantilla).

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
| `/api/auth/status` | GET | Indica si hay servidor de cuentas y cuál es el correo de administración |
| `/api/auth/register` | POST | Crea la cuenta con `{ email, name, password }` y abre sesión |
| `/api/auth/login` | POST | Entra con `{ email, password }` |
| `/api/auth/logout` | POST | Cierra la sesión |
| `/api/auth/me` | GET | Devuelve la cuenta de la sesión |
| `/api/mining/mine` | POST | Mina en un mundo: `{ worldId }` |
| `/api/mining/me` | GET | Saldo, minado, caja aportada e historial |
| `/api/admin/summary` | GET | Usuarios y totales (solo la cuenta de administración) |
| `/api/leaderboard` | GET | Mejores partidas |
| `/api/scores` | POST | Guarda una puntuación |
| `/health` | GET | Salud del servicio |

La cuenta **eliecerdepablos@gmail.com** es la única con rol `admin`. Para registrarla hay
que enviar `adminToken` en el cuerpo y el servidor debe tener `ADMIN_TOKEN`; sin token, el
registro de ese correo se rechaza. En GitHub Pages no hay servidor, así que las cuentas y
el minado se guardan en el navegador (modo local); con `npm start` viven en la API y en
PostgreSQL.

### Contrato de $MPOLY

`contracts/Monopolygon.sol` es el token ERC-20 del juego (sin dependencias externas):

- Minado por mundo con el mismo multiplicador que la web (x2.8 a x4.0 sobre 10 mpg).
- 20% de cada minado a la caja de administración (`adminBox`) y 80% al jugador.
- Enfriamiento de 60 segundos, tope de 21.000.000 MPOLY y pausa de emergencia.

Se valida con `npm run test:contract` (compilación, ABI y tamaño) y
`npm run test:contract-runtime` (EVM local: minado 80/20, enfriamiento, pausa, caja,
multiplicadores, administrador y ERC-20). El informe está en [AUDIT.md](AUDIT.md).

Para probar en Polygon Amoy:

```bash
PRIVATE_KEY=0x... INITIAL_SUPPLY=1000000 npm run deploy:contract
```

El script guarda la dirección en `deployments/amoy.json`. Usa por defecto el RPC público
`https://polygon-amoy-bor-rpc.publicnode.com`; si prefieres otro, define `RPC_URL`.
No despliegues en mainnet hasta completar una auditoría independiente y la revisión
legal del token.

### Seguridad y producción

- `ADMIN_TOKEN`: obligatorio para registrar el correo admin. Sin él, el registro admin responde 403.
- `DATABASE_URL`: obligatorio para persistencia. Sin él, `/health` muestra `backend: "memory"` y `persistent: false`; las cuentas se pierden al reiniciar.
- `DATABASE_SSL=false` para el PostgreSQL interno de Render; `true` para conexiones externas con SSL.
- `DATABASE_SCHEMA`: esquema aislado; por defecto `monopoly_taktak`.
- `REQUIRE_DATABASE=true`: hace que el servidor no arranque sin `DATABASE_URL`.
- `ALLOWED_ORIGINS`: lista separada por comas para CORS; por defecto Render, GitHub Pages y localhost.
- Rutas limpias: `/mineria`, `/cuenta`, `/admin`, `/historia`, `/duelos`, `/clasico`, `/arena`, `/hub`.
- Render free duerme el servicio; para producción usar un plan always-on y backups de PostgreSQL.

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
npm run test:sim    # simulaciones headless del motor
npm run test:server # servidor y API de clasificación
npm run test:ui     # interfaz sobre jsdom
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

## 🗂️ Estructura

```
index.html         Portada Monopolygon (cartas NFT)
clasico.html       Juego de mesa
css/styles.css     Estilos
js/data.js         Tablero, grupos, precios y alquileres
js/cards.js        Cartas de Suerte y Arca Común
js/engine.js       Motor de reglas, IA, subastas y tratos
js/ui.js           Render del tablero y modales
js/api.js          Cliente de la clasificación global
js/main.js         Configuración y arranque
server/server.mjs  Servidor HTTP y API de clasificación (PostgreSQL)
test/sim.mjs       Pruebas headless del motor
test/server.mjs    Pruebas del servidor y la API
test/ui.mjs        Pruebas de interfaz con jsdom
test/integration.mjs  Pruebas de integración de extremo a extremo
```

## ☁️ Despliegue en Render

El repositorio incluye `render.yaml`, así que el despliegue es casi automático:

1. Entra en <https://render.com> y crea una cuenta (puedes entrar con GitHub).
2. Pulsa **New → Blueprint** y elige el repositorio `Eliecer221/Monopolygon`.
3. Render lee `render.yaml` y pide el valor de `DATABASE_URL`. Pega ahí la cadena de
   conexión de PostgreSQL (la misma que usas en local). No la escribas en el repositorio.
4. Pulsa **Apply**. Cuando termine, tendrás una URL del tipo
   `https://monopoly-tak-tak-prod.onrender.com`.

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
a los datos: las puntuaciones siguen en PostgreSQL.

## 📄 Licencia

MIT.
