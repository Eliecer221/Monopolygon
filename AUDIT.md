# Auditoría de Monopolygon ($MPOLY)

Fecha: 2026-12-11
Contrato: `contracts/Monopolygon.sol`
Commit auditado: `2c6937b` + correcciones de esta revisión
Red objetivo: Polygon (Amoy para pruebas, mainnet solo tras auditoría independiente)

## Alcance

Token ERC-20 con minado por mundo, comisión del 20% para la caja de administración,
tope de 21.000.000 MPOLY, pausa de emergencia y control de multiplicadores por mundo.

## Herramientas

- `solc` 0.8.26, optimizer 200 runs.
- Slither 0.11.6 (102 detectores).
- `slither-check-erc` para conformidad ERC-20.
- Ganache 7.9.2 + ethers 6.17.0 para pruebas de comportamiento real.
- `npm test` y `npm run test:contract-runtime`.

## Resultado

Sin hallazgos críticos ni altos.

| Severidad | Hallazgo | Estado |
|---|---|---|
| Informativo | `block.timestamp` para el enfriamiento de 60 s | Aceptado; el margen de un minero es de segundos y no mueve valor |
| Informativo | Carrera de `approve` propia de ERC-20 | Aceptado; usar `approve(0)` y luego `approve(n)` o un helper en el frontend |
| Bajo | `_transfer` no rechazaba `from == address(0)` | Corregido |
| Bajo | `_mint` no verificaba el tope internamente | Corregido (defensa en profundidad) |
| Bajo | `setPaused` no emitía evento | Corregido |
| Bajo | Multiplicación después de división en la comisión | Corregido; el cálculo era exacto, pero ahora es explícito |

Slither solo reporta el uso de `block.timestamp`. Es esperado en un cooldown de juego;
no se usa para resolver pagos ni para aleatoriedad.

## Conformidad ERC-20

`slither-check-erc` confirma `totalSupply`, `balanceOf`, `transfer`, `transferFrom`,
`approve`, `allowance`, `name`, `symbol`, `decimals`, `Transfer` y `Approval`.
La carrera de `approve` es una limitación conocida del estándar, no un bug del contrato.

## Riesgos de confianza (no son bugs)

1. El administrador puede cambiar los multiplicadores de los mundos y pausar el minado.
   Esto es centralización deliberada para operar el juego. Para producción se recomienda
   una multisig o un timelock, y documentar los cambios.
2. `setAdmin` es de un solo paso. Se recomienda un traspaso en dos pasos para evitar
   perder la administración por un error de dirección.
3. La caja del 20% la retira el administrador. Es el modelo actual; si se quiere
   trustless, habría que repartirla automáticamente o con un contrato de tesorería.
4. No hay función de `burn`. El suministro solo crece hasta el tope; es intencional.

## Pruebas ejecutadas

- Constructor: suministro inicial, administrador y tope.
- Minado: 80% al jugador, 20% a la caja, respaldo on-chain.
- Enfriamiento de 60 s y rechazo de mundos desconocidos.
- Pausa y reactivación.
- Retiro de la caja: paga, reinicia y no deja tokens atrapados.
- Multiplicadores: solo admin, rango 1x–100x y efecto real.
- Cambio de administrador: solo el admin actual, sin dirección cero.
- ERC-20: transfer, approve, transferFrom y rechazos esperados.
- Tope de 21.000.000 MPOLY.

## Despliegue en Polygon Amoy

1. Consigue una wallet de prueba y POL de faucet de Amoy.
2. Nunca pongas la clave privada en el repositorio. Usa una variable de entorno:
   ```bash
   PRIVATE_KEY=0x... INITIAL_SUPPLY=1000000 npm run deploy:contract
   ```
   El script guarda la dirección y la transacción en `deployments/amoy.json`.
3. Verifica el código en Polygonscan Amoy. Si usas la API, el constructor recibe
   `uint256 initialSupply`; incluye ese argumento ABI-encoded.
4. Prueba en testnet: `claimMining`, `withdrawAdminBox`, `setPaused`,
   `setWorldMultiplier`, `transfer`, `approve` y `transferFrom`.

## Antes de mainnet

- Auditoría independiente del contrato final.
- Revisión legal del token, KYC/AML y comunicación de riesgos.
- Multisig/timelock para la administración.
- Presupuesto de gas y verificación del bytecode desplegado.
- No anunciar el token ni aceptar dinero real hasta completar esos pasos.

## Repositorio y secretos

- Repositorio público: https://github.com/Eliecer221/Monopolygon
- `.env` y `.env.*` están en `.gitignore`; solo se versiona `.env.example` con placeholders.
- Revisión del historial: no se encontraron claves privadas, seeds, tokens de GitHub,
  claves de Render ni cadenas de producción. Los valores encontrados en ramas antiguas
  son placeholders locales (`127.0.0.1`, `usuario:clave`, tokens de ejemplo).
