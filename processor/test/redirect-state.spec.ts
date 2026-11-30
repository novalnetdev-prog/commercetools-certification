import { config } from "../src/config/config";
import { trustedMerchantReturnUrl, storeRedirectState, loadRedirectState, merchantRedirect, verifyRedirect } from "../src/utils/redirect-state";
import * as Context from "../src/libs/fastify/context/context";
import { createHash } from "node:crypto";
import customObjectService from "../src/services/ct-custom-object.service";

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
  expect(merchantRedirect(saved, { failed: true })).toContain("novalnetPaymentError=");
  expect(merchantRedirect(saved, { orderId: "order" })).toContain("orderId=order");
  const withStaleOrderId = { ...saved, merchantReturnUrl: "https://selected.example/return?orderId=old" };
  expect(new URL(merchantRedirect(withStaleOrderId, {})).searchParams.has("orderId")).toBe(false);
  await expect(storeRedirectState(key, "payment", "https://selected.example", "en", {})).rejects.toThrow("missing transaction secret");
});
