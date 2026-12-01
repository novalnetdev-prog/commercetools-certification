import { fixture, money, reference, mockObjects, transaction, privateData, gateway, respond } from "./utils/payment-service-fixtures";
import { config } from "../src/config/config";
import { executePaymentIntent } from "../src/services/payment-intent.service";

test.each([
  ["capturePayment", "CONFIRMED", "Charge", "capture"],
  ["cancelPayment", "DEACTIVATED", "CancelAuthorization", "cancel"],
])("payment intent %s calls PSP and persists transaction", async (action, status, ctType, endpoint) => {
  fixture.mockPayment.transactions = [transaction("Success")];
  privateData();
  respond(gateway(status));
  const res = await executePaymentIntent(fixture.ctPaymentService, "payment", { actions: [{ action, ...(action === "capturePayment" && { amount: money }) }] } as any);
  expect(res.outcome).toBe("approved");
  expect(fixture.mockFetch.mock.calls[0][0]).toBe(config.novalnetBaseUrl + "/transaction/" + endpoint);
  expect(fixture.mockPayment.transactions).toEqual(expect.arrayContaining([expect.objectContaining({ type: ctType, state: "Success" })]));
  expect(fixture.mockOrder.custom.fields.paymentComments).toBeTruthy();
});

test.each(["refundPayment", "reversePayment"])("payment intent %s refunds successful Charge", async (action) => {
  fixture.mockPayment.transactions = [transaction("Success", "Charge")];
  privateData();
  const amount = action === "refundPayment" ? 500 : 2500;
  respond(gateway("CONFIRMED", { refund: { tid: "987654321", amount, currency: "EUR" }, refunded_amount: amount }));
  const result = await fixture.service.modifyPayment({ paymentId: "payment", data: { actions: [{ action, ...(action === "refundPayment" && { amount: { ...money, centAmount: amount } }) }] } as any });
  expect(result.outcome).toBe("approved");
  expect(fixture.mockPayment.transactions[1]).toMatchObject({ type: "Refund", amount: { centAmount: amount, currencyCode: "EUR" } });
});

test.each([["PENDING", 500, 2000], ["DEACTIVATED", 2500, 0]])("payment intent pre-credit %s reduction", async (status, amount, remaining) => {
  fixture.mockPayment.transactions = [transaction()];
  privateData();
  respond(gateway(String(status), { amount: remaining, refund: { amount, currency: "EUR" } }));
  const result = await executePaymentIntent(fixture.ctPaymentService, "payment", { actions: [{ action: "refundPayment", amount: { ...money, centAmount: amount } }] } as any);
  expect(result.outcome).toBe("approved");
  expect(mockObjects.get("nn-private-data:payment-" + reference).value.preCreditRemainingAmount).toBe(remaining);
});

test.each([["FAILURE", "FAILURE", "rejected"], ["SUCCESS", "PENDING", "received"], ["SUCCESS", "UNKNOWN", "received"]])("non-final intent %s %s does not mutate the Payment", async (api, status, outcome) => {
  fixture.mockPayment.transactions = [transaction("Success")];
  privateData();
  respond(gateway(status, {}, api));
  expect(await executePaymentIntent(fixture.ctPaymentService, "payment", { actions: [{ action: "capturePayment", amount: money }] })).toMatchObject({ outcome });
  expect(fixture.mockPayment.transactions).toHaveLength(1);
});

test.each([
  [{ action: "capturePayment", amount: { ...money, centAmount: 0 } }, "Invalid amount"],
  [{ action: "capturePayment", amount: { ...money, currencyCode: "USD" } }, "Currency mismatch"],
  [{ action: "capturePayment", amount: { ...money, centAmount: 100 } }, "full authorization"],
  [{ action: "refundPayment", amount: { ...money, centAmount: 99999 } }, "Refund exceeds"],
])("invalid payment intent rejects before dispatch", async (action, error) => {
  fixture.mockPayment.transactions = [transaction("Success")];
  privateData();
  await expect(executePaymentIntent(fixture.ctPaymentService, "payment", { actions: [action] } as any)).rejects.toThrow(error as string);
  expect(fixture.mockFetch).not.toHaveBeenCalled();
});

test("intent fails safely for API rejection and mismatched PSP TID", async () => {
  fixture.mockPayment.transactions = [transaction("Success")];
  privateData();
  respond({}, 503);
  await expect(executePaymentIntent(fixture.ctPaymentService, "payment", { actions: [{ action: "capturePayment", amount: money }] })).rejects.toThrow("Novalnet HTTP 503");
  respond(gateway("CONFIRMED", { tid: "999" }));
  await expect(executePaymentIntent(fixture.ctPaymentService, "payment", { actions: [{ action: "capturePayment", amount: money }] })).rejects.toThrow("TID does not match");
  expect(fixture.mockPayment.transactions).toHaveLength(1);
});
test("refund missing a refund TID remains received and is reconciled by webhook", async () => {
  fixture.mockPayment.transactions = [transaction("Success", "Charge")];
  privateData();
  respond(gateway("CONFIRMED", { refund: { status: "CONFIRMED", amount: 500, currency: "EUR" } }));
  expect(await executePaymentIntent(fixture.ctPaymentService, "payment", { actions: [{ action: "refundPayment", amount: { ...money, centAmount: 500 } }] })).toMatchObject({ outcome: "received" });
  expect(fixture.mockPayment.transactions).toHaveLength(1);
});
