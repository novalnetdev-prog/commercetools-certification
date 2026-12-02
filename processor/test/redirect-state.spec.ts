import { config } from "../src/config/config";
import { trustedMerchantReturnUrl, storeRedirectState, loadRedirectState, merchantRedirect, verifyRedirect } from "../src/utils/redirect-state";
import * as Context from "../src/libs/fastify/context/context";
import { createHash } from "node:crypto";
import customObjectService from "../src/services/ct-custom-object.service";
import { log } from "../src/libs/logger";

jest.mock("../src/libs/logger", () => ({ log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
  jest.restoreAllMocks();
});

test("redirect state uses session first and supports configured fallback, expiry, and secret binding", async () => {
  const key = "7362a182-0fe8-4bf5-8f51-1e8cbe90f05d";
  const context = jest.spyOn(Context, "getMerchantReturnUrlFromContext").mockReturnValue("https://selected.example/thanks");
  config.merchantReturnUrl = "https://fallback.example/return";
  expect(trustedMerchantReturnUrl()).toBe("https://selected.example/thanks");
  context.mockReturnValue("   ");
  expect(trustedMerchantReturnUrl()).toBe("https://fallback.example/return");
  context.mockReturnValue(undefined);
  config.merchantReturnUrl = "https://fallback.example/return";
  expect(trustedMerchantReturnUrl()).toBe(config.merchantReturnUrl);
  context.mockReturnValue("https://user:password@selected.example/return");
  expect(() => trustedMerchantReturnUrl()).toThrow("Invalid merchant return URL");
  context.mockReturnValue(undefined);
  config.merchantReturnUrl = "javascript:alert(1)";
  expect(() => trustedMerchantReturnUrl()).toThrow();
  config.merchantReturnUrl = "";
  expect(() => trustedMerchantReturnUrl()).toThrow("not configured");
  const upsert = jest.spyOn(customObjectService, "upsert").mockResolvedValue({} as any);
  await storeRedirectState(key, "payment", "https://selected.example/thanks", "en", { txn_secret: "secret", tid: "123" });
  const saved = upsert.mock.calls[0][2] as any;
  const get = jest.spyOn(customObjectService, "get").mockResolvedValue({ value: saved } as any);
  expect(await loadRedirectState(key)).toEqual(saved);
  expect(await loadRedirectState("forged")).toBeNull();
  get.mockResolvedValueOnce({ value: { ...saved, expiresAt: 0 } } as any);
  expect(await loadRedirectState(key)).toBeNull();
  const checksum = createHash("sha256").update("123secretSUCCESS" + config.novalnetPrivateKey.split("").reverse().join("")).digest("hex");
  expect(verifyRedirect(saved, { tid: "123", status: "SUCCESS", txn_secret: "secret", checksum })).toBe(true);
  expect(verifyRedirect(saved, { tid: "123", status: "SUCCESS", txn_secret: "other", checksum })).toBe(false);
  expect(merchantRedirect(saved, "failed")).toContain("novalnetPaymentError=");
  expect(new URL(merchantRedirect(saved)).searchParams.get("paymentReference")).toBe("payment");
  expect(new URL(merchantRedirect(saved)).searchParams.has("orderId")).toBe(false);
  const withStaleOrderId = { ...saved, merchantReturnUrl: "https://selected.example/return?orderId=old" };
  expect(new URL(merchantRedirect(withStaleOrderId)).searchParams.has("orderId")).toBe(false);
  await expect(storeRedirectState(key, "payment", "https://selected.example", "en", {})).rejects.toThrow("missing transaction secret");
});

test("redirect diagnostics show URL source and outcome without exposing secret URL values", () => {
  const info = log.info as jest.Mock;
  info.mockClear();
  const sessionUrl = jest.spyOn(Context, "getMerchantReturnUrlFromContext")
    .mockReturnValue("https://merchant.example/de/checkout/?token=private-query#private-fragment");
  config.merchantReturnUrl = "https://merchant.example/en/checkout/";
  const target = trustedMerchantReturnUrl();
  expect(info).toHaveBeenLastCalledWith("[REDIRECT_DEBUG] Merchant return URL selected", {
    source: "checkout-session",
    destinationOrigin: "https://merchant.example",
    destinationPath: "/de/checkout/",
  });
  const state = {
    merchantReturnUrl: target,
    paymentId: "test-payment",
    pspReference: "test-reference",
    lang: "de",
    secretHash: "private-secret-hash",
    expiresAt: Date.now() + 60000,
  };
  const returned = merchantRedirect(state);
  expect(new URL(returned).searchParams.get("paymentReference")).toBe("test-payment");
  expect(new URL(returned).searchParams.has("orderId")).toBe(false);
  expect(info).toHaveBeenLastCalledWith("[REDIRECT_DEBUG] Browser return prepared", {
    outcome: "success",
    locale: "de",
    paymentReference: "test-payment",
    destinationOrigin: "https://merchant.example",
    destinationPath: "/de/checkout/",
  });
  expect(new URL(merchantRedirect(state, "failed")).searchParams.has("orderId")).toBe(false);
  expect(info).toHaveBeenLastCalledWith("[REDIRECT_DEBUG] Browser return prepared", expect.objectContaining({
    outcome: "failed",
  }));
  sessionUrl.mockReturnValue(undefined);
  expect(trustedMerchantReturnUrl()).toBe(config.merchantReturnUrl);
  expect(info).toHaveBeenLastCalledWith("[REDIRECT_DEBUG] Merchant return URL selected", expect.objectContaining({
    source: "connector-configuration",
  }));
  sessionUrl.mockReturnValue("https://merchant.example/payment/private-path");
  trustedMerchantReturnUrl();
  expect(info).toHaveBeenLastCalledWith("[REDIRECT_DEBUG] Merchant return URL selected", expect.objectContaining({
    destinationPath: "[custom path]",
  }));
  const logs = JSON.stringify(info.mock.calls);
  for (const value of ["private-query", "private-fragment", "private-secret-hash", "private-path", "test-order"]) {
    expect(logs).not.toContain(value);
  }
});

const returnState = {
  paymentId: "payment",
  pspReference: "reference",
  lang: "en",
  secretHash: "hash",
  expiresAt: Date.now() + 60000,
};

test.each(["/de/checkout/", "/en/checkout", "/fr-FR/checkout/", "/region/fr/checkout/", "/custom-return"])(
  "standard recovery preserves the trusted storefront path %s regardless of linked order", (checkout) => {
    const state = {
      ...returnState,
      merchantReturnUrl: "https://merchant.example" + checkout + "?orderId=forged&extra=1",
    };
    for (const result of [undefined, "failed", "cancelled"] as const) {
      const recovery = new URL(merchantRedirect(state, result));
      expect(recovery.origin).toBe("https://merchant.example");
      expect(recovery.pathname).toBe(checkout);
      expect(recovery.searchParams.get("paymentReference")).toBe("payment");
      expect(recovery.searchParams.has("orderId")).toBe(false);
      expect(recovery.searchParams.get("extra")).toBe("1");
      expect(recovery.searchParams.get("paymentStatus")).toBe(result ?? null);
      expect(recovery.searchParams.has("novalnetPaymentError")).toBe(Boolean(result));
    }
  },
);

test("standard recovery replaces stale payment reference and clears stale outcome parameters", () => {
  const returnUrl = "https://merchant.example/de/checkout/?orderId=old&novalnetPaymentError=old&paymentStatus=cancelled&errorCode=old&paymentReference=old&extra=1";
  const recovered = new URL(merchantRedirect({ ...returnState, merchantReturnUrl: returnUrl }));
  expect(recovered.pathname).toBe("/de/checkout/");
  expect(recovered.searchParams.get("paymentReference")).toBe("payment");
  expect(recovered.searchParams.get("extra")).toBe("1");
  expect(recovered.searchParams.has("orderId")).toBe(false);
  expect(recovered.searchParams.has("novalnetPaymentError")).toBe(false);
  expect(recovered.searchParams.has("paymentStatus")).toBe(false);
  expect(recovered.searchParams.has("errorCode")).toBe(false);
});

test.each(["de", "en", "fr-FR", "ja-JP"])("session-specific checkout URL takes priority for all outcomes in %s", async (locale) => {
  const sessionUrl = `https://merchant.example/${locale}/checkout/?existing=1&paymentReference=old`;
  jest.spyOn(Context, "getMerchantReturnUrlFromContext").mockReturnValue(sessionUrl);
  config.merchantReturnUrl = "https://fallback.example/default/checkout";
  const upsert = jest.spyOn(customObjectService, "upsert").mockResolvedValue({} as any);
  await storeRedirectState("7362a182-0fe8-4bf5-8f51-1e8cbe90f05d", "payment", trustedMerchantReturnUrl(), locale, { txn_secret: "secret" });
  const saved = upsert.mock.calls[0][2] as any;
  expect(saved.merchantReturnUrl).toBe(sessionUrl);
  expect(saved).not.toHaveProperty("checkoutRecoveryUrl");
  expect(saved).not.toHaveProperty("futureOrderNumber");
  for (const paymentStatus of [undefined, "failed", "cancelled"] as const) {
    const target = new URL(merchantRedirect(saved, paymentStatus));
    expect(target.origin).toBe("https://merchant.example");
    expect(target.pathname).toBe(`/${locale}/checkout/`);
    expect(target.searchParams.get("paymentReference")).toBe("payment");
    expect(target.searchParams.get("paymentStatus")).toBe(paymentStatus ?? null);
    expect(target.searchParams.get("existing")).toBe("1");
    expect(target.searchParams.has("orderId")).toBe(false);
  }
});

test("a valid session URL does not require the fallback to be configured or share its origin", () => {
  jest.spyOn(Context, "getMerchantReturnUrlFromContext").mockReturnValue("https://b2b.example/custom/checkout");
  config.merchantReturnUrl = "";
  expect(trustedMerchantReturnUrl()).toBe("https://b2b.example/custom/checkout");
  config.merchantReturnUrl = "https://b2c.example/de/checkout";
  expect(trustedMerchantReturnUrl()).toBe("https://b2b.example/custom/checkout");
});

test.each(["javascript:alert(1)", "//attacker.invalid/checkout", "http://attacker.invalid/checkout", "https://merchant:password@merchant.example/checkout"])(
  "an invalid session return URL is rejected instead of redirecting (%s)", (url) => {
    jest.spyOn(Context, "getMerchantReturnUrlFromContext").mockReturnValue(url);
    config.merchantReturnUrl = "https://safe.example/checkout";
    expect(() => trustedMerchantReturnUrl()).toThrow();
  },
);
