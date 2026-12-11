import { contractInfo } from "./cuenta.js";
import {
  connectInjected,
  connectWalletConnect,
  getInjectedProvider,
  isMobile,
  metaMaskDeepLink,
  watchAsset,
} from "./wallet.js";

const STORAGE_KEY = "monopolygon.lock.address";
const ERC20 = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
];
const FACTORY = ["function getPair(address,address) view returns (address)"];
const LOCK_READ = [
  "function lockedAmount() view returns (uint256)",
  "function unlockTime() view returns (uint256)",
  "function released() view returns (bool)",
  "function beneficiary() view returns (address)",
];

const state = { account: null, provider: null, config: null, pair: null, artifact: null };
const $ = (id) => document.getElementById(id);

function short(address) {
  return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";
}

function log(message) {
  const el = $("log");
  if (el) el.textContent = `[${new Date().toLocaleTimeString()}] ${message}\n${el.textContent}`;
}

function say(message, kind = "") {
  const el = $("status");
  if (!el) return;
  el.textContent = message || "";
  el.className = `msg ${kind}`;
}

async function loadEthers() {
  if (globalThis.ethers) return globalThis.ethers;
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/ethers@6.17.0/dist/ethers.umd.min.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("no se pudo cargar ethers"));
    document.head.append(script);
  });
  return globalThis.ethers;
}

async function loadArtifact() {
  if (state.artifact) return state.artifact;
  const res = await fetch("liquidity-lock.json", { cache: "no-store" });
  if (!res.ok) throw new Error("no se pudo cargar liquidity-lock.json");
  state.artifact = await res.json();
  return state.artifact;
}

async function readPair(ethersLib, provider, mpoly) {
  const factory = new ethersLib.Contract(
    window.MONOPOLYGON_CONFIG.quickswapFactory,
    FACTORY,
    provider
  );
  for (const quote of [window.MONOPOLYGON_CONFIG.wpolAddress, window.MONOPOLYGON_CONFIG.usdtAddress]) {
    const address = await factory.getPair(mpoly, quote);
    if (address && address !== ethersLib.ZeroAddress) {
      return { address, quote, symbol: quote === window.MONOPOLYGON_CONFIG.wpolAddress ? "WPOL" : "USDT" };
    }
  }
  return null;
}

async function ensurePolygon() {
  const current = await state.provider.request({ method: "eth_chainId" });
  if (String(current).toLowerCase() === "0x89") return;
  await state.provider.request({
    method: "wallet_switchEthereumChain",
    params: [{ chainId: "0x89" }],
  });
}

async function refresh() {
  const ethersLib = await loadEthers();
  const info = await contractInfo();
  state.config = info;
  if (!info.configured) {
    say("El contrato MPOLY todavía no está configurado en el servidor.", "warn");
    return;
  }
  $("contract").textContent = info.address;
  const provider = new ethersLib.JsonRpcProvider("https://polygon-bor-rpc.publicnode.com");
  state.pair = await readPair(ethersLib, provider, info.address);
  $("pair").textContent = state.pair ? state.pair.address : "todavía no existe";
  $("quote").textContent = state.pair ? state.pair.symbol : "—";

  const lockAddress = localStorage.getItem(STORAGE_KEY) || "";
  $("lock-address").textContent = lockAddress ? short(lockAddress) : "—";
  $("locked-amount").textContent = "—";
  $("unlock-info").textContent = "—";
  if (lockAddress) {
    try {
      const code = await provider.getCode(lockAddress);
      if (code && code !== "0x") {
        const lock = new ethersLib.Contract(lockAddress, LOCK_READ, provider);
        const [amount, unlockTime, released, beneficiary] = await Promise.all([
          lock.lockedAmount(),
          lock.unlockTime(),
          lock.released(),
          lock.beneficiary(),
        ]);
        $("locked-amount").textContent = `${ethersLib.formatEther(amount)} LP`;
        $("unlock-info").textContent = `${new Date(Number(unlockTime) * 1000).toLocaleString()}${
          released ? " (liberado)" : ""
        }`;
        $("lock-address").innerHTML = `<a href="https://polygonscan.com/address/${lockAddress}" target="_blank" rel="noopener">${short(lockAddress)}</a>`;
        $("beneficiary").textContent = beneficiary;
        $("release").disabled = !(
          state.account &&
          beneficiary.toLowerCase() === state.account.toLowerCase() &&
          !released &&
          Number(unlockTime) * 1000 <= Date.now()
        );
      }
    } catch (error) {
      log(`No se pudo leer el lock: ${error.message || error}`);
    }
  }

  if (!state.account) {
    $("lp-balance").textContent = "—";
    return;
  }
  if (!state.pair) {
    $("lp-balance").textContent = "—";
    say("Crea primero el pool de liquidez MPOLY/POL o MPOLY/USDT.", "warn");
    return;
  }
  const lp = new ethersLib.Contract(state.pair.address, ERC20, provider);
  const balance = await lp.balanceOf(state.account);
  $("lp-balance").textContent = `${ethersLib.formatEther(balance)} LP`;
}

async function connect() {
  try {
    await loadEthers();
    const injected = await getInjectedProvider();
    if (injected) {
      state.account = await connectInjected(injected.provider);
      state.provider = injected.provider;
    } else {
      const projectId = window.MONOPOLYGON_CONFIG?.walletConnectProjectId;
      if (projectId) {
        const result = await connectWalletConnect(projectId);
        state.provider = result.provider;
        state.account = result.account;
      } else if (isMobile()) {
        window.location.href = metaMaskDeepLink();
        return;
      } else {
        throw new Error("MetaMask no está instalado. Instálalo o configura WalletConnect.");
      }
    }
    await ensurePolygon();
    $("connect").textContent = short(state.account);
    $("account").textContent = state.account;
    say("Wallet conectada. Revisa el LP antes de bloquear.", "ok");
    await refresh();
  } catch (error) {
    say(error.message || String(error), "error");
    log(`ERROR: ${error.message || error}`);
  }
}

function parseUnlockTime() {
  const value = $("unlock-date").value;
  if (!value) throw new Error("Selecciona una fecha de desbloqueo.");
  const timestamp = Math.floor(new Date(`${value}T00:00:00Z`).getTime() / 1000);
  if (!Number.isFinite(timestamp) || timestamp <= Math.floor(Date.now() / 1000)) {
    throw new Error("La fecha de desbloqueo debe ser futura.");
  }
  return timestamp;
}

async function lockLp() {
  try {
    if (!state.account) await connect();
    if (!state.account) return;
    if (!state.pair) throw new Error("No existe el pool MPOLY/POL o MPOLY/USDT.");
    const ethersLib = await loadEthers();
    await ensurePolygon();
    const artifact = await loadArtifact();
    const unlockTime = parseUnlockTime();
    const provider = new ethersLib.BrowserProvider(state.provider);
    const signer = await provider.getSigner();
    const lp = new ethersLib.Contract(state.pair.address, ERC20, signer);
    const balance = await lp.balanceOf(state.account);
    if (balance <= 0n) throw new Error("No tienes LP en esta wallet.");

    const raw = String($("lp-amount").value || "max").trim().toLowerCase();
    const amount = raw === "max" || raw === "" ? balance : ethersLib.parseEther(raw.replace(",", "."));
    if (amount <= 0n) throw new Error("La cantidad debe ser mayor que cero.");
    if (amount > balance) throw new Error("No tienes suficiente LP.");

    let lockAddress = localStorage.getItem(STORAGE_KEY) || "";
    if (lockAddress) {
      const code = await provider.getCode(lockAddress);
      if (!code || code === "0x") {
        lockAddress = "";
        localStorage.removeItem(STORAGE_KEY);
      }
    }

    if (!lockAddress) {
      say("Desplegando el contrato de bloqueo…", "ok");
      const factory = new ethersLib.ContractFactory(artifact.abi, artifact.bytecode, signer);
      const lock = await factory.deploy(state.pair.address, state.account, unlockTime);
      log(`deploy: ${lock.deploymentTransaction().hash}`);
      await lock.waitForDeployment();
      lockAddress = await lock.getAddress();
      localStorage.setItem(STORAGE_KEY, lockAddress);
      log(`Locker desplegado: ${lockAddress}`);
    }

    const allowance = await lp.allowance(state.account, lockAddress);
    if (allowance < amount) {
      say("Aprobando LP en MetaMask…", "ok");
      const approveTx = await lp.approve(lockAddress, amount);
      log(`approve: ${approveTx.hash}`);
      await approveTx.wait();
    }

    say("Firmando el bloqueo en MetaMask…", "ok");
    const lock = new ethersLib.Contract(lockAddress, artifact.abi, signer);
    const tx = await lock.lock(amount);
    log(`lock: ${tx.hash}`);
    say("Esperando confirmación…", "ok");
    const receipt = await tx.wait();
    say(`LP bloqueados en el bloque ${receipt.blockNumber}.`, "ok");
    log(`Confirmado: https://polygonscan.com/tx/${receipt.hash}`);
    await refresh();
  } catch (error) {
    const raw = error.shortMessage || error.message || String(error);
    const rejected = error.code === "ACTION_REJECTED" || /user rejected|rechaz/i.test(raw);
    say(
      rejected ? "Rechazaste la transacción en MetaMask. Vuelve a pulsar «Bloquear LP»." : raw,
      "error"
    );
    log(`ERROR: ${raw}`);
    await refresh();
  }
}

async function release() {
  try {
    if (!state.account) await connect();
    const lockAddress = localStorage.getItem(STORAGE_KEY);
    if (!lockAddress) throw new Error("No hay un locker guardado.");
    const ethersLib = await loadEthers();
    const artifact = await loadArtifact();
    const provider = new ethersLib.BrowserProvider(state.provider);
    const signer = await provider.getSigner();
    const lock = new ethersLib.Contract(lockAddress, artifact.abi, signer);
    say("Liberando LP en MetaMask…", "ok");
    const tx = await lock.release();
    log(`release: ${tx.hash}`);
    await tx.wait();
    say("LP liberados.", "ok");
    await refresh();
  } catch (error) {
    say(error.shortMessage || error.message || String(error), "error");
  }
}

function newLock() {
  if (!confirm("¿Crear un locker nuevo? El locker actual seguirá existiendo y no se puede modificar.")) {
    return;
  }
  localStorage.removeItem(STORAGE_KEY);
  say("Se creará un locker nuevo en el próximo bloqueo.", "ok");
  refresh();
}

async function addLpToken() {
  if (!state.provider) throw new Error("Conecta la wallet primero.");
  if (!state.pair) throw new Error("No existe el pool todavía.");
  const ethersLib = await loadEthers();
  const provider = new ethersLib.JsonRpcProvider("https://polygon-bor-rpc.publicnode.com");
  const lp = new ethersLib.Contract(state.pair.address, ERC20, provider);
  const symbol = await lp.symbol().catch(() => "MPOLY-LP");
  await watchAsset(state.provider, {
    address: state.pair.address,
    symbol: String(symbol).slice(0, 11),
    decimals: 18,
  });
}

$("connect").addEventListener("click", connect);
$("lock").addEventListener("click", lockLp);
$("release").addEventListener("click", release);
$("new-lock").addEventListener("click", newLock);
$("add-lp").addEventListener("click", () => addLpToken().catch((error) => say(error.message, "error")));
refresh().catch((error) => say(error.message, "error"));
