// Abre una sesión firmando el mensaje del servidor con una wallet de prueba.
import { Wallet } from "ethers";

export async function walletLogin(base, privateKey) {
  const wallet = privateKey && typeof privateKey === "object" ? privateKey : new Wallet(privateKey);
  const address = wallet.address;
  const nonceRes = await fetch(base + "/api/auth/nonce", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
  });
  const nonce = await nonceRes.json();
  if (nonceRes.status !== 200) {
    return { status: nonceRes.status, data: nonce, address, user: null, cookie: "" };
  }
  const signature = await wallet.signMessage(nonce.message);
  const res = await fetch(base + "/api/auth/wallet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, signature }),
  });
  const data = await res.json();
  const setCookie = res.headers.get("set-cookie");
  return {
    status: res.status,
    data,
    address,
    user: data.user || null,
    cookie: setCookie ? setCookie.split(";")[0] : "",
  };
}
