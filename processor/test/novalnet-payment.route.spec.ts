import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { createHash } from "node:crypto";
import { paymentRoutes } from "../src/routes/novalnet-payment.route";
import { CheckoutPaymentError } from "../src/services/novalnet-payment.service";
import { config } from "../src/config/config";
import { loadRedirectState, RedirectState } from "../src/utils/redirect-state";
import { log } from "../src/libs/logger";
import { requestContextPlugin } from "../src/libs/fastify/context/context";

jest.mock("../src/libs/logger", () => ({ log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));
jest.mock("../src/payment-sdk", () => ({ paymentSDK: {}, appLogger: {} }));
jest.mock("../src/utils/redirect-state", () => ({
  ...jest.requireActual("../src/utils/redirect-state"),
  loadRedirectState: jest.fn(),
}));

const stateId = "f030e882-5180-444d-9778-83e722875257";
const tid = "12345678901234567";
const secret = "test-txn-secret";
const signature = createHash("sha256").update(tid + secret + "SUCCESS" + config.novalnetPrivateKey.split("").reverse().join("")).digest("hex");
const state: RedirectState = { paymentId: "trusted-payment", pspReference: stateId, merchantReturnUrl: "https://merchant.example/return?existing=1", lang: "de", secretHash: createHash("sha256").update(secret).digest("hex"), tid, expiresAt: Date.now() + 60000 };
const sessionHeaders = { "x-session-id": "valid" };
const body = { paymentMethod: { type: "INVOICE" }, paymentOutcome: "Authorized" };
let app: FastifyInstance;
let service: any;
const hook = {
  authenticate: () => async (req: FastifyRequest, res: FastifyReply) => {
    if (!req.headers["x-session-id"]) return res.code(401).send({ message: "Missing session" });
  },
};

beforeEach(async () => {
  jest.clearAllMocks();
  service = {
    createDirectPayment: jest.fn(async () => ({ paymentReference: "payment", transactionStatus: "CONFIRMED" })),
    createRedirectPayment: jest.fn(async () => ({ paymentReference: "payment", txnSecret: "https://psp.example" })),
    verifyRedirectFailure: jest.fn(async () => {}),
    transactionUpdate: jest.fn(async () => ({ orderId: "order" })),
    createWebhook: jest.fn(async () => ({ success: true })),
    getPaymentFeatures: jest.fn(async () => ({ oneClick: true, savedPayments: [] })),
    deleteSavedPayment: jest.fn(async () => {}),
    getCustomerAddress: jest.fn(async () => ({ paymentReference: "customAddress" })),
    config: jest.fn(async () => ({})),
  };
  (loadRedirectState as jest.Mock).mockResolvedValue(state);
  app = Fastify();
  await app.register(requestContextPlugin);
  await app.register(paymentRoutes, { paymentService: service, sessionHeaderAuthHook: hook } as any);
});
afterEach(async () => { await app.close(); });

test.each(["/directPayment", "/redirectPayment", "/getCreditcardConfig", "/getCustomerAddress"])("%s requires session authentication", async (url) => {
  expect((await app.inject({ method: "POST", url, payload: body })).statusCode).toBe(401);
  expect((await app.inject({ method: "POST", url, payload: body, headers: sessionHeaders })).statusCode).toBe(200);
});
test("payment feature and delete require authentication and validate schema", async () => {
  expect((await app.inject("/paymentFeatures?paymentMethod=CREDITCARD")).statusCode).toBe(401);
  expect((await app.inject({ url: "/paymentFeatures?paymentMethod=CREDITCARD&lang=de", headers: sessionHeaders })).json()).toEqual({ oneClick: true, savedPayments: [] });
  const payload = { paymentMethod: "CREDITCARD", savedPaymentId: "a".repeat(64) };
  expect((await app.inject({ method: "POST", url: "/deleteSavedPayment", payload })).statusCode).toBe(401);
  expect((await app.inject({ method: "POST", url: "/deleteSavedPayment", headers: sessionHeaders, payload })).statusCode).toBe(204);
  service.deleteSavedPayment.mockRejectedValueOnce(new CheckoutPaymentError("Not owned"));
  expect((await app.inject({ method: "POST", url: "/deleteSavedPayment", headers: sessionHeaders, payload })).statusCode).toBe(400);
  expect((await app.inject({ method: "POST", url: "/deleteSavedPayment", headers: sessionHeaders, payload: { ...payload, savedPaymentId: "invalid" } })).statusCode).toBe(400);
});

test.each([["/directPayment", "createDirectPayment"], ["/redirectPayment", "createRedirectPayment"]])("%s sends safe application and internal error responses", async (url, method) => {
  service[method].mockRejectedValueOnce(new CheckoutPaymentError("Payment method not allowed"));
  const input = { method: "POST" as const, url, headers: sessionHeaders, payload: body };
  let res = await app.inject(input);
  expect(res.json()).toMatchObject({ transactionStatus: "FAILURE", transactionStatusText: "Payment method not allowed" });
  service[method].mockRejectedValueOnce(new Error("internal detail"));
  res = await app.inject(input);
  expect(res.statusCode).toBe(500);
  expect(res.body).not.toContain("internal detail");
  service[method].mockResolvedValueOnce({ paymentReference: "payment", transactionStatus: "FAILURE", transactionStatusText: "Declined" });
  expect((await app.inject(input)).json()).toMatchObject({ transactionStatusText: "Declined" });
});

test("success verifies checksum and binds callback to server-stored Payment and merchant", async () => {
  const params = new URLSearchParams({ state: stateId, tid, status: "SUCCESS", txn_secret: secret, checksum: signature, path: "https://attacker.invalid", ctPaymentID: "victim", pspReference: "victim-ref" });
  const res = await app.inject("/success?" + params);
  expect(res.statusCode).toBe(302);
  const url = new URL(res.headers.location!);
  expect(url.origin).toBe("https://merchant.example");
  expect(url.pathname).toBe("/return");
  expect(url.searchParams.get("paymentReference")).toBe("trusted-payment");
  expect(url.searchParams.has("orderId")).toBe(false);
  expect(url.searchParams.get("existing")).toBe("1");
  expect(service.transactionUpdate).toHaveBeenCalledWith({ data: { interfaceId: tid, ctPaymentId: "trusted-payment", pspReference: stateId, lang: "de" } });
  expect(JSON.stringify((log.info as jest.Mock).mock.calls)).not.toContain(signature);
  expect(JSON.stringify((log.info as jest.Mock).mock.calls)).not.toContain(secret);
});

test.each(["de", "en", "fr-FR"])("verified payment returns to %s storefront recovery; forged browser values are ignored", async (locale) => {
  (loadRedirectState as jest.Mock).mockResolvedValue({ ...state, merchantReturnUrl: `https://merchant.example/${locale}/checkout/?existing=1` });
  const params = new URLSearchParams({ state: stateId, tid, status: "SUCCESS", txn_secret: secret, checksum: signature, path: "https://attacker.invalid", orderId: "forged-order", lang: "another-locale" });
  const res = await app.inject("/success?" + params);
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe(`https://merchant.example/${locale}/checkout/?existing=1&paymentReference=trusted-payment`);
  service.transactionUpdate.mockResolvedValueOnce({});
  const noOrder = await app.inject("/success?" + params);
  expect(noOrder.headers.location).toBe(`https://merchant.example/${locale}/checkout/?existing=1&paymentReference=trusted-payment`);
  const failed = await app.inject("/failure?" + params);
  const target = new URL(failed.headers.location!);
  expect(target.pathname).toBe(`/${locale}/checkout/`);
  expect(target.searchParams.get("paymentReference")).toBe("trusted-payment");
  expect(target.searchParams.has("orderId")).toBe(false);
  expect(target.searchParams.get("paymentStatus")).toBe("failed");
  expect(target.searchParams.has("novalnetPaymentError")).toBe(true);
});

test("success rejects mismatched TID or checksum and invalid state without mutation", async () => {
  const params = new URLSearchParams({ state: stateId, tid, status: "SUCCESS", txn_secret: secret, checksum: "a".repeat(64) });
  expect((await app.inject("/success?" + params)).statusCode).toBe(400);
  params.set("checksum", signature); params.set("tid", "999");
  expect((await app.inject("/success?" + params)).statusCode).toBe(400);
  (loadRedirectState as jest.Mock).mockResolvedValueOnce(null);
  expect((await app.inject("/success?" + params)).statusCode).toBe(400);
  expect(service.transactionUpdate).not.toHaveBeenCalled();
});
test("failure redirects to the recorded merchant and only uses trusted state for PSP verification", async () => {
  const res = await app.inject("/failure?state=" + stateId + "&path=https://attacker.invalid&ctPaymentID=victim&status_text=forged");
  expect(res.statusCode).toBe(302);
  const url = new URL(res.headers.location!);
  expect(url.origin).toBe("https://merchant.example");
  expect(url.pathname).toBe("/return");
  expect(url.searchParams.get("paymentReference")).toBe("trusted-payment");
  expect(url.searchParams.get("paymentStatus")).toBe("failed");
  expect(url.searchParams.get("novalnetPaymentError")).toContain("Zahlung");
  expect(url.href).not.toContain("victim");
  expect(url.href).not.toContain("forged");
  expect(service.transactionUpdate).not.toHaveBeenCalled();
  expect(service.verifyRedirectFailure).toHaveBeenCalledWith("trusted-payment", stateId, tid, "de");
  (loadRedirectState as jest.Mock).mockResolvedValueOnce(null);
  expect((await app.inject("/failure")).statusCode).toBe(400);
  (loadRedirectState as jest.Mock).mockRejectedValueOnce(new Error("unavailable"));
  expect((await app.inject("/failure?state=" + stateId)).statusCode).toBe(400);
});
test.each([["Checksum validation failed", 400], ["Unauthorized access", 403], ["Missing parameter", 400], ["Invalid webhook payload", 400], ["unexpected", 500]])("webhook errors %s map to %s", async (message, status) => {
  service.createWebhook.mockRejectedValueOnce(new Error(message));
  expect((await app.inject({ method: "POST", url: "/novalnletWebhook", payload: { event: { type: "PAYMENT" } } })).statusCode).toBe(status);
});
test("webhook response and empty payload", async () => {
  expect((await app.inject({ method: "POST", url: "/novalnletWebhook", payload: { event: { type: "PAYMENT" } } })).json()).toMatchObject({ success: true });
  expect((await app.inject({ method: "POST", url: "/novalnletWebhook", payload: [] })).statusCode).toBe(400);
});

test("verified cancellation uses the same checkout URL and only provider-confirmed outcome", async () => {
  const merchantReturnUrl = "https://merchant.example/de/checkout/?existing=1";
  (loadRedirectState as jest.Mock).mockResolvedValue({ ...state, merchantReturnUrl });
  service.verifyRedirectFailure.mockResolvedValueOnce("cancelled");
  const res = await app.inject("/failure?state=" + stateId + "&paymentStatus=failed&status_text=forged");
  expect(res.statusCode).toBe(302);
  const target = new URL(res.headers.location!);
  expect(target.origin + target.pathname).toBe("https://merchant.example/de/checkout/");
  expect(target.searchParams.get("paymentReference")).toBe("trusted-payment");
  expect(target.searchParams.get("paymentStatus")).toBe("cancelled");
  expect(target.searchParams.get("novalnetPaymentError")).toContain("abgebrochen");
  expect(target.searchParams.get("existing")).toBe("1");
  expect(target.href).not.toContain("forged");
});

test("unverified cancellation claims never change the Payment or become verified cancellation", async () => {
  (loadRedirectState as jest.Mock).mockResolvedValue({ ...state, tid: undefined });
  const unverified = await app.inject("/failure?state=" + stateId + "&status=CANCELLED&paymentStatus=cancelled&tid=123&status_text=forged");
  expect(unverified.statusCode).toBe(302);
  expect(new URL(unverified.headers.location!).searchParams.get("paymentStatus")).toBe("failed");
  expect(service.verifyRedirectFailure).not.toHaveBeenCalled();
  expect(service.transactionUpdate).not.toHaveBeenCalled();
  (loadRedirectState as jest.Mock).mockResolvedValue(state);
  service.verifyRedirectFailure.mockRejectedValueOnce(new Error("unavailable"));
  const unavailable = await app.inject("/failure?state=" + stateId);
  expect(unavailable.statusCode).toBe(302);
  expect(new URL(unavailable.headers.location!).searchParams.get("paymentStatus")).toBe("failed");
});

test("all outcomes ignore obsolete redirect destinations and browser-supplied Order IDs", async () => {
  (loadRedirectState as jest.Mock).mockResolvedValue({
    ...state,
    merchantReturnUrl: "https://merchant.example/de/checkout/",
    checkoutRecoveryUrl: "https://attacker.invalid/other",
    futureOrderNumber: "old-order-number",
  });
  const params = new URLSearchParams({ state: stateId, tid, status: "SUCCESS", txn_secret: secret, checksum: signature, path: "https://attacker.invalid", orderNumber: "forged", orderId: "forged" });
  const success = await app.inject("/success?" + params);
  expect(success.headers.location).toBe("https://merchant.example/de/checkout/?paymentReference=trusted-payment");
  const failure = await app.inject("/failure?" + params);
  const target = new URL(failure.headers.location!);
  expect(target.origin + target.pathname).toBe("https://merchant.example/de/checkout/");
  expect(target.searchParams.has("orderId")).toBe(false);
  expect(target.searchParams.get("paymentStatus")).toBe("failed");
});
