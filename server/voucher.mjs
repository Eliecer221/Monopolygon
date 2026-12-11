// Vales de minería firmados por el oráculo. El digest debe coincidir campo a
// campo con MonopolygonMining.voucherDigest().

import { AbiCoder, Wallet, concat, getBytes, keccak256, toUtf8Bytes, verifyMessage } from "ethers";

export const WEIGHTS = Object.freeze({
  relay: 5,
  store: 8,
  uptime: 1,
  call: 10,
  reputation: 3,
});

export const UNIT_KEYS = Object.freeze(["relay", "store", "uptime", "call", "reputation"]);
export const DEFAULT_TTL_SECONDS = 600;
export const DEFAULT_REWARD_FACTOR = "1000000000000000";

export function normalizeUnits(units = {}) {
  const out = {};
  for (const key of UNIT_KEYS) {
    const value = Number(units[key] ?? 0);
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`unidad ${key} inválida`);
    }
    out[key] = value;
  }
  return out;
}

export function scoreOf(units = {}) {
  const value = normalizeUnits(units);
  return UNIT_KEYS.reduce((total, key) => total + value[key] * WEIGHTS[key], 0);
}

export function reportHashFor(peerId, nonce) {
  const id = `${String(peerId || "").trim()}:${String(nonce ?? "").trim()}`;
  if (id === ":" || !String(peerId || "").trim() || !String(nonce ?? "").trim()) {
    throw new Error("reportHash necesita peerId y nonce");
  }
  return keccak256(toUtf8Bytes(id));
}

export function voucherDigest({ chainId, contract, user, reportHash, units, deadline }) {
  const value = normalizeUnits(units);
  const coder = AbiCoder.defaultAbiCoder();
  return keccak256(
    coder.encode(
      [
        "uint256",
        "address",
        "address",
        "bytes32",
        "uint256",
        "uint256",
        "uint256",
        "uint256",
        "uint256",
        "uint256",
      ],
      [
        BigInt(chainId),
        contract,
        user,
        reportHash,
        value.relay,
        value.store,
        value.uptime,
        value.call,
        value.reputation,
        BigInt(deadline),
      ]
    )
  );
}

export function signVoucher(privateKey, params) {
  const wallet = privateKey instanceof Wallet ? privateKey : new Wallet(privateKey);
  const digest = voucherDigest(params);
  const ethDigest = keccak256(
    concat([toUtf8Bytes("\x19Ethereum Signed Message:\n32"), getBytes(digest)])
  );
  return {
    ...params,
    units: normalizeUnits(params.units),
    digest,
    signature: wallet.signingKey.sign(ethDigest).serialized,
    signer: wallet.address,
  };
}

export function recoverVoucher({ digest, signature }) {
  return verifyMessage(getBytes(digest), signature);
}

export function voucherConfigFromEnv(env = process.env) {
  const rawChain = env.CHAIN_ID || env.MPOLY_CHAIN_ID || "137";
  const chainId = Number.parseInt(rawChain, 10);
  const contract = String(env.MINING_CONTRACT || env.MPOLY_CONTRACT_ADDRESS || "").trim();
  const signerKey = String(env.REPORT_SIGNER_KEY || "").trim();
  const rawTtl = Number.parseInt(env.VOUCHER_TTL_SECONDS || String(DEFAULT_TTL_SECONDS), 10);
  const ttlSeconds = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : DEFAULT_TTL_SECONDS;
  const rewardFactor = String(env.REWARD_FACTOR || DEFAULT_REWARD_FACTOR);

  let signer = null;
  if (contract && signerKey && Number.isFinite(chainId) && chainId > 0) {
    try {
      signer = new Wallet(signerKey);
    } catch {
      signer = null;
    }
  }

  return {
    configured: Boolean(contract && signer),
    chainId: Number.isFinite(chainId) ? chainId : null,
    contract: contract || null,
    signer: signer?.address || null,
    signerKey: signer ? signerKey : "",
    ttlSeconds,
    rewardFactor,
  };
}

export function createMiningService(env = process.env, { now = () => Date.now() } = {}) {
  const config = voucherConfigFromEnv(env);

  return {
    status() {
      return {
        configured: config.configured,
        chainId: config.chainId,
        contract: config.contract,
        reportSigner: config.signer,
        ttlSeconds: config.ttlSeconds,
      };
    },
    config() {
      return {
        ...this.status(),
        weights: WEIGHTS,
        rewardFactor: config.rewardFactor,
      };
    },
    createVoucher({ user, reportHash, units, deadline }) {
      if (!config.configured) throw new Error("la minería on-chain no está configurada");
      const at = Math.floor(now() / 1000);
      const expires = Number(deadline ?? at + config.ttlSeconds);
      if (!Number.isInteger(expires) || expires <= at) {
        throw new Error("fecha de caducidad inválida");
      }
      const normalized = normalizeUnits(units);
      const signed = signVoucher(config.signerKey, {
        chainId: config.chainId,
        contract: config.contract,
        user,
        reportHash,
        units: normalized,
        deadline: expires,
      });
      return {
        chainId: config.chainId,
        contract: config.contract,
        user,
        reportHash,
        units: normalized,
        score: scoreOf(normalized),
        deadline: expires,
        digest: signed.digest,
        signature: signed.signature,
        reportSigner: signed.signer,
      };
    },
  };
}
