import {
  WORLDS,
  confirmClaim,
  contractInfo,
  currentUser,
  mine,
  miningConfig,
  mode,
  loginWithWallet,
  requestVoucher,
  rewardFor,
  wallet,
} from "./cuenta.js";
import {
  connectInjected,
  connectWalletConnect,
  getInjectedProvider,
  isMobile,
  metaMaskDeepLink,
  watchAsset,
} from "./wallet.js";

const el = (id) => document.getElementById(id);
const guest = el("guest");
const board = el("board");
const msg = el("msg");
const worldsBox = el("worlds");
const ledgerBox = el("ledger");
const autoMine = el("auto-mine");
const guestMsg = el("guest-msg");

const MINING_ABI = [
  "function claimMiningReward(bytes32 reportHash,uint256 relayUnits,uint256 storeUnits,uint256 uptimeUnits,uint256 callUnits,uint256 reputationUnits,uint256 deadline,bytes signature)",
  "function rewardFor(uint256 relayUnits,uint256 storeUnits,uint256 uptimeUnits,uint256 callUnits,uint256 reputationUnits) view returns (uint256)",
  "function rewardPool() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function reportSigner() view returns (address)",
];

const KNOWN_CHAINS = {
  137: {
    chainId: "0x89",
    chainName: "Polygon",
    nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
    rpcUrls: ["https://polygon-bor-rpc.publicnode.com"],
    blockExplorerUrls: ["https://polygonscan.com"],
  },
  80002: {
    chainId: "0x13882",
    chainName: "Polygon Amoy",
    nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
    rpcUrls: ["https://polygon-amoy-bor-rpc.publicnode.com"],
    blockExplorerUrls: ["https://amoy.polygonscan.com"],
  },
};

let nextMineAt = 0;
let timer = null;
let autoTimer = null;
let mining = false;
let chainConfig = null;
let walletAccount = null;
let walletProvider = null;
let currentUserData = null;

function say(text, kind = "") {
  msg.textContent = text;
  msg.dataset.kind = kind;
}

function secondsLeft() {
  return Math.max(0, Math.ceil((nextMineAt - Date.now()) / 1000));
}

function paintCooldown() {
  const left = secondsLeft();
  for (const button of worldsBox.querySelectorAll("button")) {
    button.disabled = left > 0;
    button.textContent = left > 0 ? `Enfriando ${left}s` : "Minar ⛏️";
  }
}

function renderWorlds() {
  worldsBox.innerHTML = "";
  for (const world of WORLDS) {
    const reward = rewardFor(world.id);
    const card = document.createElement("article");
    card.className = "world";
    card.style.setProperty("--world", world.color);
    card.innerHTML = `
      <h3>${world.name}</h3>
      <span class="code">${world.code}</span>
      <span class="perk">Bono: ${world.perk}</span>
      <span class="pay">x${world.mult.toFixed(1)} · minas <b>${reward.gross} mpg</b>
        (recibes ${reward.net}, caja ${reward.fee})</span>`;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Minar ⛏️";
    button.addEventListener("click", () => runMine(world.id, world.name));
    card.append(button);
    worldsBox.append(card);
  }
  paintCooldown();
}

function renderLedger(entries = []) {
  ledgerBox.innerHTML = "";
  if (!entries.length) {
    ledgerBox.innerHTML = "<div><span>Sin minados todavía</span><strong>—</strong></div>";
    return;
  }
  for (const entry of entries) {
    const world = WORLDS.find((w) => w.id === entry.worldId);
    const row = document.createElement("div");
    const when = new Date(entry.at).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
    row.innerHTML = `<span>${when} · ${world?.name || entry.worldId}</span>
      <strong>+${entry.net} mpg <small>(-${entry.fee} caja)</small></strong>`;
    ledgerBox.append(row);
  }
}

async function paintWallet() {
  const data = await wallet();
  if (!data) return;
  el("stat-balance").textContent = `${data.balance} mpg`;
  el("stat-mined").textContent = `${data.mined} mpg`;
  el("stat-fee").textContent = `${data.feePaid} mpg`;
  el("onchain-pending").textContent = `${data.claimable ?? 0} mpg`;
  nextMineAt = data.nextMineAt || 0;
  renderLedger(data.ledger);
  paintCooldown();
}

async function runMine(worldId, worldName) {
  if (mining) return;
  mining = true;
  say("Minando…");
  try {
    const result = await mine(worldId);
    nextMineAt = result.nextMineAt;
    say(`+${result.net} mpg en ${worldName} (${result.fee} a la caja del 20%)`, "ok");
    await paintWallet();
  } catch (error) {
    if (error.retryAfter) {
      nextMineAt = Date.now() + error.retryAfter * 1000;
      paintCooldown();
    }
    say(error.message, "error");
  } finally {
    mining = false;
  }
}

function bestWorld() {
  return WORLDS.reduce(
    (best, world) => (rewardFor(world.id).net > rewardFor(best.id).net ? world : best),
    WORLDS[0]
  );
}

function startAutoMine() {
  if (autoTimer) return;
  autoTimer = setInterval(async () => {
    if (!autoMine.checked || mining) return;
    if (secondsLeft() > 0) return;
    const world = bestWorld();
    await runMine(world.id, world.name);
  }, 1000);
}

function stopAutoMine() {
  clearInterval(autoTimer);
  autoTimer = null;
}

function onchainSay(text, kind = "") {
  const box = el("onchain-msg");
  box.textContent = text;
  box.dataset.kind = kind;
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

async function ensureChain() {
  if (!walletProvider) throw new Error("Conecta una wallet primero");
  const target = `0x${Number(chainConfig.chainId).toString(16)}`;
  const current = await walletProvider.request({ method: "eth_chainId" });
  if (String(current).toLowerCase() === target) return;
  const known = KNOWN_CHAINS[Number(chainConfig.chainId)];
  try {
    await walletProvider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: target }],
    });
  } catch (error) {
    if (error?.code === 4902 && known) {
      await walletProvider.request({
        method: "wallet_addEthereumChain",
        params: [known],
      });
    } else {
      throw new Error("cambia a la red del contrato en MetaMask");
    }
  }
}

async function paintPool() {
  if (!chainConfig?.configured || !walletAccount || !walletProvider) return;
  const ethers = await loadEthers();
  const provider = new ethers.BrowserProvider(walletProvider);
  const contract = new ethers.Contract(chainConfig.contract, MINING_ABI, provider);
  const [pool, decimals, symbol, signer] = await Promise.all([
    contract.rewardPool(),
    contract.decimals(),
    contract.symbol(),
    contract.reportSigner(),
  ]);
  el("onchain-pool").textContent = `${ethers.formatUnits(pool, decimals)} ${symbol}`;
  if (
    chainConfig.reportSigner &&
    signer.toLowerCase() !== chainConfig.reportSigner.toLowerCase()
  ) {
    el("claim").disabled = true;
    onchainSay(
      "El firmante del contrato no coincide con el servidor. Pausa y cámbialo en Seguridad del contrato.",
      "error"
    );
  }
}

async function paintOnchain() {
  chainConfig = await miningConfig();
  if (!chainConfig?.configured) {
    el("onchain").hidden = true;
    return;
  }
  el("onchain").hidden = false;
  el("onchain-contract").textContent = chainConfig.contract;
  const known = KNOWN_CHAINS[Number(chainConfig.chainId)];
  el("onchain-network").textContent = known?.chainName || `red ${chainConfig.chainId}`;
  const data = await wallet();
  el("onchain-pending").textContent = `${data?.claimable ?? 0} mpg`;
  if (walletAccount) await paintPool().catch(() => {});
}

function attachWalletEvents() {
  if (!walletProvider?.on) return;
  walletProvider.on("accountsChanged", (accounts) => {
    if (!accounts.length) {
      walletAccount = null;
      el("claim").disabled = true;
      el("add-token").disabled = true;
      el("connect-wallet").textContent = "Conectar MetaMask";
      onchainSay("La wallet se desconectó.", "error");
      return;
    }
    walletAccount = accounts[0];
    el("connect-wallet").textContent = `${walletAccount.slice(0, 6)}…${walletAccount.slice(-4)}`;
    el("claim").disabled = false;
    el("add-token").disabled = false;
    paintPool().catch(() => {});
  });
  walletProvider.on("chainChanged", () => window.location.reload());
}

async function useProvider(provider, account) {
  walletProvider = provider;
  walletAccount = account;
  if (chainConfig?.configured) await ensureChain();
  el("connect-wallet").textContent = `${walletAccount.slice(0, 6)}…${walletAccount.slice(-4)}`;
  el("claim").disabled = false;
  el("add-token").disabled = false;
  onchainSay("Wallet conectada en la red del contrato.", "ok");
  attachWalletEvents();
  await paintPool().catch(() => {});
}

async function connectWallet() {
  const injected = await getInjectedProvider();
  if (injected) {
    const account = await connectInjected(injected.provider);
    await useProvider(injected.provider, account);
    return;
  }

  const projectId = window.MONOPOLYGON_CONFIG?.walletConnectProjectId;
  if (projectId) {
    onchainSay("Abriendo WalletConnect…");
    const { provider, account } = await connectWalletConnect(projectId);
    await useProvider(provider, account);
    return;
  }

  if (isMobile()) {
    onchainSay("Abriendo MetaMask… Si no ocurre, pulsa «Abrir en MetaMask (móvil)».");
    if (window.self !== window.top) window.open(metaMaskDeepLink(), "_blank", "noopener");
    else window.location.href = metaMaskDeepLink();
    return;
  }

  throw new Error("MetaMask no está instalado. Instálalo o configura WalletConnect.");
}

async function restoreWallet() {
  const injected = await getInjectedProvider();
  if (!injected) return;
  try {
    const accounts = await injected.provider.request({ method: "eth_accounts" });
    if (!accounts.length) return;
    await useProvider(injected.provider, accounts[0]);
  } catch {
    /* la wallet no está autorizada todavía */
  }
}

async function claimOnchain() {
  if (!chainConfig?.configured) throw new Error("la minería on-chain no está configurada");
  if (!walletAccount) await connectWallet();
  await ensureChain();
  el("claim").disabled = true;
  onchainSay("Pidiendo vale al servidor…");
  try {
    const voucher = await requestVoucher({
      user: walletAccount,
      peerId: currentUserData?.address || "monopolygon",
      nonce: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    });
    onchainSay("Confirma el cobro en MetaMask…");
    const ethers = await loadEthers();
    const provider = new ethers.BrowserProvider(walletProvider);
    const signer = await provider.getSigner();
    const contract = new ethers.Contract(voucher.contract, MINING_ABI, signer);
    const tx = await contract.claimMiningReward(
      voucher.reportHash,
      voucher.units.relay,
      voucher.units.store,
      voucher.units.uptime,
      voucher.units.call,
      voucher.units.reputation,
      voucher.deadline,
      voucher.signature
    );
    onchainSay(`Transacción enviada: ${tx.hash}. Esperando confirmación…`, "ok");
    await tx.wait();
    await confirmClaim({ reportHash: voucher.reportHash, txHash: tx.hash });
    onchainSay("Cobro confirmado en Polygon.", "ok");
    await paintWallet();
    await paintOnchain();
  } finally {
    el("claim").disabled = false;
  }
}

async function start() {
  const kind = await mode();
  el("modo").textContent =
    kind === "server" ? "Minado conectado al servidor" : "Minado guardado en este navegador";
  const info = await contractInfo();
  el("contract-note").textContent = info.configured
    ? `Contrato $MPOLY: ${info.address} · ${info.network || `red ${info.chainId}`}`
    : "Contrato $MPOLY aún sin desplegar: el minado se guarda en tu cuenta del servidor.";
  const user = await currentUser();
  if (!user) {
    guest.hidden = false;
    board.hidden = true;
    return;
  }
  currentUserData = user;
  guest.hidden = true;
  board.hidden = false;
  el("open-metamask").href = metaMaskDeepLink();
  renderWorlds();
  await paintWallet();
  await paintOnchain();
  const usdt = window.MONOPOLYGON_CONFIG?.usdtAddress;
  el("swap-usdt").href =
    chainConfig?.contract && usdt
      ? `https://app.uniswap.org/swap?chain=polygon&inputCurrency=${chainConfig.contract}&outputCurrency=${usdt}`
      : window.MONOPOLYGON_CONFIG?.swapUrl || "#";
  await restoreWallet();
  autoMine.checked = localStorage.getItem("monopolygon.autoMine") === "1";
  if (autoMine.checked) startAutoMine();
  timer = setInterval(paintCooldown, 1000);
}

autoMine.addEventListener("change", () => {
  localStorage.setItem("monopolygon.autoMine", autoMine.checked ? "1" : "0");
  if (autoMine.checked) startAutoMine();
  else stopAutoMine();
});

el("wallet-login").addEventListener("click", () => {
  (async () => {
    const injected = await getInjectedProvider();
    if (!injected) {
      if (isMobile()) {
        window.location.href = metaMaskDeepLink();
        return;
      }
      throw new Error("MetaMask no está instalado. Instálalo para entrar con tu wallet.");
    }
    guestMsg.textContent = "Firma el mensaje en tu wallet…";
    await loginWithWallet(injected.provider);
    location.reload();
  })().catch((error) => {
    guestMsg.textContent = error.message;
  });
});

el("connect-wallet").addEventListener("click", () => {
  connectWallet().catch((error) => onchainSay(error.message, "error"));
});

el("claim").addEventListener("click", () => {
  claimOnchain().catch((error) => onchainSay(error.message, "error"));
});

el("add-token").addEventListener("click", () => {
  (async () => {
    if (!walletProvider) await connectWallet();
    if (!walletProvider) throw new Error("Conecta MetaMask primero.");
    await watchAsset(walletProvider, {
      address: chainConfig.contract,
      symbol: "mpoly",
      decimals: 18,
      image: `${location.origin}/images/mpoly-logo-256.png`,
    });
    onchainSay("Token $MPOLY añadido a MetaMask.", "ok");
  })().catch((error) => onchainSay(error.message, "error"));
});

window.addEventListener("pagehide", () => {
  clearInterval(timer);
  stopAutoMine();
});
start();
