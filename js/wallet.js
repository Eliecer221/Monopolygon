// Conexión de wallet con cascada: proveedor inyectado, EIP-6963, enlace a
// MetaMask en móvil y WalletConnect opcional.

const ANNOUNCE = "eip6963:announceProvider";
const REQUEST = "eip6963:requestProvider";
let cached = null;

export function isMobile() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function topEthereum() {
  try {
    return window.top?.ethereum || window.parent?.ethereum || null;
  } catch {
    return null;
  }
}

export function metaMaskDeepLink() {
  let path = `${location.pathname}${location.search}${location.hash}`;
  try {
    if (window.top && window.top !== window) {
      path = `${window.top.location.pathname}${window.top.location.search}${window.top.location.hash}`;
    }
  } catch {
    /* iframe cross-origin: se usa la ruta del iframe */
  }
  return `https://metamask.app.link/dapp/${location.host}${path}`;
}

export async function getInjectedProvider() {
  if (cached) return cached;
  const injected = window.ethereum || topEthereum();
  if (injected) {
    cached = { provider: injected, info: { name: "Wallet inyectada", rdns: "" } };
    return cached;
  }

  const found = [];
  const onAnnounce = (event) => {
    if (event.detail?.provider) found.push(event.detail);
  };
  window.addEventListener(ANNOUNCE, onAnnounce);
  window.dispatchEvent(new Event(REQUEST));
  await new Promise((resolve) => setTimeout(resolve, 300));
  window.removeEventListener(ANNOUNCE, onAnnounce);

  const metaMask = found.find((item) =>
    /metamask/i.test(`${item.info?.name || ""} ${item.info?.rdns || ""}`)
  );
  const picked = metaMask || found[0];
  if (!picked) return null;
  cached = { provider: picked.provider, info: picked.info };
  return cached;
}

export async function connectInjected(provider) {
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!accounts?.length) throw new Error("La wallet no devolvió ninguna cuenta.");
  return accounts[0];
}

export async function connectWalletConnect(projectId) {
  if (!projectId) throw new Error("WalletConnect no está configurado.");
  const module = await import("https://esm.sh/@walletconnect/ethereum-provider@2.17.0");
  const provider = await module.EthereumProvider.init({
    projectId,
    chains: [137],
    optionalChains: [80002],
    showQrModal: true,
    metadata: {
      name: "Monopolygon",
      description: "Minado y juego Monopolygon",
      url: location.origin,
      icons: [`${location.origin}/favicon.ico`],
    },
  });
  await provider.connect();
  const accounts = provider.accounts || [];
  if (!accounts.length) throw new Error("WalletConnect no devolvió ninguna cuenta.");
  return { provider, account: accounts[0] };
}

export async function watchAsset(provider, { address, symbol, decimals, image }) {
  return provider.request({
    method: "wallet_watchAsset",
    params: {
      type: "ERC20",
      options: { address, symbol, decimals, ...(image ? { image } : {}) },
    },
  });
}
