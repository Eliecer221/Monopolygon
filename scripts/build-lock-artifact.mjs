// Genera liquidity-lock.json para que lock.html despliegue el locker sin solc en el navegador.
import fs from "node:fs/promises";
import { compileLiquidityLock } from "./contract-lib.mjs";

const compiled = await compileLiquidityLock();
const artifact = {
  contractName: "LiquidityLock",
  compiler: compiled.solcVersion,
  abi: compiled.abi,
  bytecode: `0x${compiled.bytecode}`,
  deployedBytecode: `0x${compiled.deployedBytecode}`,
};
await fs.writeFile(
  new URL("../liquidity-lock.json", import.meta.url),
  `${JSON.stringify(artifact, null, 2)}\n`
);
console.log(`liquidity-lock.json generado (${compiled.deployedBytecode.length / 2} bytes)`);
