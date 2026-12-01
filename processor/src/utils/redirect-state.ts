import { createHash, timingSafeEqual } from "node:crypto";
import { getConfig } from "../config/config";
import { getMerchantReturnUrlFromContext } from "../libs/fastify/context/context";
import customObjectService from "../services/ct-custom-object.service";
import { log } from "../libs/logger";

const container = "nn-redirect-state";
const statePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RedirectState = {
  merchantReturnUrl: string;
  checkoutRecoveryUrl?: string;
  futureOrderNumber?: string;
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
    destinationPath: /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/)?(?:checkout|thank-you|checkout-return|checkout-callback|checkout\/(?:return|callback))\/?$/i.test(url.pathname)
      ? url.pathname : "[custom path]",
  };
}

export function trustedMerchantReturnUrl(): string {
  const sessionUrl = getMerchantReturnUrlFromContext()?.trim();
  const configured = sessionUrl || getConfig().merchantReturnUrl.trim();
  if (!configured) throw new Error("Merchant return URL is not configured");
  const url = validateReturnUrl(configured);
  checkoutRecoveryUrl(url);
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

function isConfirmationUrl(url: URL): boolean {
  return /\/thank-you\/?$/i.test(url.pathname);
}

function checkoutRecoveryUrl(merchantReturnUrl: URL): string | undefined {
  if (!isConfirmationUrl(merchantReturnUrl)) return undefined;
  const configured = getConfig().merchantReturnUrl?.trim();
  if (!configured) throw new Error("Configure MERCHANT_RETURN_URL as the checkout recovery URL");
  const recovery = validateReturnUrl(configured);
  if (recovery.origin !== merchantReturnUrl.origin || isConfirmationUrl(recovery) ||
      recovery.pathname.replace(/\/$/, "") === merchantReturnUrl.pathname.replace(/\/$/, "")) {
    throw new Error("Configure MERCHANT_RETURN_URL as a separate checkout recovery URL on the merchant origin");
  }
  return recovery.href;
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function equalHex(expected: string, received: unknown): boolean {
  return typeof received === "string" && /^[0-9a-f]{64}$/i.test(received) &&
    timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(received, "hex"));
}

export async function storeRedirectState(
  pspReference: string, paymentId: string, merchantReturnUrl: string, lang: string,
  transaction: { txn_secret?: unknown; tid?: unknown },
  futureOrderNumber?: string,
): Promise<RedirectState> {
  if (!statePattern.test(pspReference) || typeof transaction?.txn_secret !== "string" || !transaction.txn_secret) {
    throw new Error("Payment initialization failed - missing transaction secret");
  }
  const tid = String(transaction.tid ?? "");
  const returnUrl = validateReturnUrl(merchantReturnUrl);
  const recoveryUrl = checkoutRecoveryUrl(returnUrl);
  const value: RedirectState = {
    merchantReturnUrl: returnUrl.href, paymentId, pspReference, lang,
    ...(recoveryUrl ? { checkoutRecoveryUrl: recoveryUrl } : {}),
    ...(futureOrderNumber?.trim() ? { futureOrderNumber } : {}),
    secretHash: hash(transaction.txn_secret),
    ...(/^\d+$/.test(tid) && !/^0+$/.test(tid) ? { tid } : {}),
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  await customObjectService.upsert(container, pspReference, value);
  return value;
}

export async function loadRedirectState(state: unknown): Promise<RedirectState | null> {
  if (typeof state !== "string" || !statePattern.test(state)) return null;
  const record = await customObjectService.get(container, state);
  const value: RedirectState | undefined = record?.value;
  if (!value || value.pspReference !== state || !value.paymentId || value.expiresAt < Date.now()) return null;
  const returnUrl = validateReturnUrl(value.merchantReturnUrl);
  if (value.checkoutRecoveryUrl) {
    const recovery = validateReturnUrl(value.checkoutRecoveryUrl);
    if (!isConfirmationUrl(returnUrl) || isConfirmationUrl(recovery) || recovery.origin !== returnUrl.origin) return null;
  }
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

export function merchantRedirect(state: RedirectState, result: { orderId?: string; failed?: boolean }): string {
  const confirmation = !result.failed && Boolean(state.checkoutRecoveryUrl && result.orderId);
  const url = validateReturnUrl(
    !confirmation && state.checkoutRecoveryUrl ? state.checkoutRecoveryUrl : state.merchantReturnUrl,
  );
  url.searchParams.delete("orderId");
  if (confirmation) {
    url.searchParams.delete("paymentReference");
    url.searchParams.set("orderId", result.orderId!);
  } else {
    url.searchParams.set("paymentReference", state.paymentId);
  }
  if (result.failed) {
    url.searchParams.set("novalnetPaymentError", state.lang.toLowerCase().startsWith("de")
      ? "Zahlung fehlgeschlagen. Bitte versuchen Sie es erneut." : "Payment failed. Please try again.");
  } else {
    url.searchParams.delete("novalnetPaymentError");
  }
  log.info("[REDIRECT_DEBUG] Browser return prepared", {
    outcome: result.failed ? "failure" : "success",
    locale: state.lang,
    paymentReference: state.paymentId,
    hasLinkedOrder: Boolean(result.orderId),
    hasOrderId: url.searchParams.has("orderId"),
    hasPaymentError: url.searchParams.has("novalnetPaymentError"),
    ...redirectDebugTarget(url),
  });
  return url.href;
}
