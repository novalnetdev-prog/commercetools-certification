import { createHash, timingSafeEqual } from "node:crypto";
import { getConfig } from "../config/config";
import { getMerchantReturnUrlFromContext } from "../libs/fastify/context/context";
import customObjectService from "../services/ct-custom-object.service";
import { log } from "../libs/logger";

const container = "nn-redirect-state";
const statePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RedirectState = {
  merchantReturnUrl: string;
  paymentId: string;
  pspReference: string;
  lang: string;
  secretHash: string;
  tid?: string;
  expiresAt: number;
};

function redirectDebugTarget(url: URL) {
  return {
    destinationOrigin: url.origin,
    destinationPath: /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/)?(?:checkout|checkout-return|checkout-callback|checkout\/(?:return|callback))\/?$/i.test(url.pathname)
      ? url.pathname : "[custom path]",
  };
}

export function trustedMerchantReturnUrl(): string {
  const sessionUrl = getMerchantReturnUrlFromContext()?.trim();
  const configured = sessionUrl || getConfig().merchantReturnUrl.trim();
  if (!configured) throw new Error("Merchant return URL is not configured");
  const url = validateReturnUrl(configured);
  log.info("[REDIRECT_DEBUG] Merchant return URL selected", {
    source: sessionUrl ? "checkout-session" : "connector-configuration",
    ...redirectDebugTarget(url),
  });
  return url.href;
}

function validateReturnUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new Error("Merchant return URL must use HTTPS");
  }
  if (url.username || url.password) throw new Error("Invalid merchant return URL");
  return url;
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function equalHex(expected: string, received: unknown): boolean {
  return typeof received === "string" && /^[0-9a-f]{64}$/i.test(received) &&
    timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(received, "hex"));
}

export async function storeRedirectState(
  pspReference: string, paymentId: string, merchantReturnUrl: string, lang: string,
  transaction: { txn_secret?: unknown; tid?: unknown },
): Promise<void> {
  if (!statePattern.test(pspReference) || typeof transaction?.txn_secret !== "string" || !transaction.txn_secret) {
    throw new Error("Payment initialization failed - missing transaction secret");
  }
  const tid = String(transaction.tid ?? "");
  const returnUrl = validateReturnUrl(merchantReturnUrl);
  const value: RedirectState = {
    merchantReturnUrl: returnUrl.href, paymentId, pspReference, lang,
    secretHash: hash(transaction.txn_secret),
    ...(/^\d+$/.test(tid) && !/^0+$/.test(tid) ? { tid } : {}),
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  await customObjectService.upsert(container, pspReference, value);
}

export async function loadRedirectState(state: unknown): Promise<RedirectState | null> {
  if (typeof state !== "string" || !statePattern.test(state)) return null;
  const record = await customObjectService.get(container, state);
  const value: RedirectState | undefined = record?.value;
  if (!value || value.pspReference !== state || !value.paymentId || value.expiresAt < Date.now()) return null;
  validateReturnUrl(value.merchantReturnUrl);
  return value;
}

export function verifyRedirect(state: RedirectState, query: Record<string, unknown>): boolean {
  const { tid, status, txn_secret, checksum } = query;
  const key = getConfig().novalnetPrivateKey;
  if (!key || typeof tid !== "string" || !/^\d+$/.test(tid) ||
      typeof status !== "string" || typeof txn_secret !== "string" ||
      !equalHex(hash(txn_secret), state.secretHash) || (state.tid && state.tid !== tid)) return false;
  return equalHex(hash(tid + txn_secret + status + key.split("").reverse().join("")), checksum);
}

export type RedirectFailureStatus = "failed" | "cancelled";

export function merchantRedirect(state: RedirectState, paymentStatus?: RedirectFailureStatus): string {
  const url = validateReturnUrl(state.merchantReturnUrl);
  url.searchParams.delete("orderId");
  url.searchParams.delete("errorCode");
  url.searchParams.set("paymentReference", state.paymentId);
  if (paymentStatus) {
    url.searchParams.set("paymentStatus", paymentStatus);
    const german = state.lang.toLowerCase().startsWith("de");
    const message = paymentStatus === "cancelled"
      ? (german ? "Zahlung abgebrochen. Bitte versuchen Sie es erneut." : "Payment cancelled. Please try again.")
      : (german ? "Zahlung fehlgeschlagen. Bitte versuchen Sie es erneut." : "Payment failed. Please try again.");
    url.searchParams.set("novalnetPaymentError", message);
  } else {
    url.searchParams.delete("paymentStatus");
    url.searchParams.delete("novalnetPaymentError");
  }
  log.info("[REDIRECT_DEBUG] Browser return prepared", {
    outcome: paymentStatus ?? "success",
    locale: state.lang,
    paymentReference: state.paymentId,
    ...redirectDebugTarget(url),
  });
  return url.href;
}
