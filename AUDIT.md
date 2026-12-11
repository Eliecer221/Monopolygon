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

## Contrato desplegado en Polygon mainnet (V2)

El token lanzado el 2026-12-09 **no** es `Monopolygon.sol`: es
`MonopolygonMiningV2.sol` (rama `feat/mpoly-v2-liquidity-ui`). La auditoría de las
secciones anteriores no cubre este contrato.

- Dirección: `0xE8B50Fd0167A405F80964E6f934Ce7cd38a04D7C`
- Token: `monopolygon (mpoly)`, 18 decimales.
- Verificado en Polygonscan: sí, con `MonopolygonMiningV2`, solc
  `v0.8.26+commit.8a97fa7a`, optimizer 200, EVM `cancun`, licencia MIT.
- Constructor: `reportSigner` inicial `0xE9139bc495155c2aE8934971815490e01A62C677`,
  suministro 10.000.000, `liquidityBps` 1000 (1.000.000 a
  `0xb8AE095350e8B141204b4bD61894be08EFed54fc`), halving 31.536.000 s,
  `rewardFactor` 0,001, tope anual 1.000.000.
- Estado actual: owner `0xb8AE095350e8B141204b4bD61894be08EFed54fc`,
  reportSigner `0xcE38e9122196B05AA77f6b731786033749dF52b9`, `paused = false`,
  suministro 10.000.000, fondo de recompensas 9.000.000, owner 990.000,
  `paidThisYear = 0`, inicio 2026-12-09.

Slither 0.11.6 sobre V2 solo reporta informativos: `divide-before-multiply` en
`_rollYear` (cálculo de años completos, correcto), `block.timestamp`, uso de
`assembly` para recuperar la firma, nombres y variables que podrían ser
`immutable`. Sin críticos ni altos.

### Riesgos de confianza de V2

1. **Owner EOA:** puede cambiar `reportSigner`, pausar, ajustar
   `maxRewardPerClaim`/`claimCooldown` y subir `annualMintCap`. Con la clave del
   owner se puede drenar el fondo de 9.000.000 MPOLY: poner un firmante propio,
   subir los límites y firmar un vale. Es el riesgo principal.
2. **ReportSigner EOA:** puede autorizar vales de minería. Si se compromete,
   puede drenar hasta los límites configurados.
3. **Carrera de `approve`:** limitación estándar de ERC-20.
4. `_transfer` no rechaza `from == address(0)`, pero el saldo cero impide que sea
   explotable.

El contrato no tiene mint público ni función para que el owner retire el fondo
directamente, y `claimMiningReward` protege contra replay (`usedReports`), vales
caducados, firma malleable (`s` baja), cooldown, tope por claim, tope anual y
saldo del fondo. Aun así, la confianza está concentrada en dos EOAs.

Recomendaciones antes de promover el token: multisig o timelock para owner y
reportSigner, límites conservadores, monitoreo de `MiningClaimed`, plan de
rotación de claves y auditoría independiente de V2.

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
