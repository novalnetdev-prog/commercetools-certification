import { fixture, money, reference, tid, mockObjects, cart, address, transaction, privateData, gateway, respond, webhook, request } from "./utils/payment-service-fixtures";
import { config } from "../src/config/config";
import dns from "dns/promises";
import { log } from "../src/libs/logger";
import * as Context from "../src/libs/fastify/context/context";
import { createOrderPaymentCommentsType } from "../src/utils/custom-fields";

test.each([
  ["INVOICE", "CONFIRMED", "Charge", "Success"],
  ["PREPAYMENT", "PENDING", "Authorization", "Pending"],
  ["DIRECT_DEBIT_SEPA", "ON_HOLD", "Authorization", "Success"],
  ["DIRECT_DEBIT_ACH", "FAILURE", "Authorization", "Failure"],
  ["MULTIBANCO", "CONFIRMED", "Charge", "Success"],
])("direct payment %s records %s", async (type, status, ctType, state) => {
  respond(gateway(status, { payment_type: type, bank_details: { account_holder: "Novalnet", iban: "DE123", bic: "BANKDE", bank_name: "Bank", bank_place: "Berlin" }, partner_payment_reference: "123", service_supplier_id: "42", due_date: "2027-01-01" }, status === "FAILURE" ? "FAILURE" : "SUCCESS"));
  const result = await fixture.service.createDirectPayment(request(type, { accHolder: "Max", iban: "DE123", accountNumber: "123", routingNumber: "456" }));
  expect(result.paymentReference).toBe("payment");
  expect(fixture.mockPayment.transactions[0]).toMatchObject({ type: ctType, state });
  const payload = JSON.parse(fixture.mockFetch.mock.calls[0][1].body);
  expect(payload.transaction.system_url).toBe("https://merchant.example");
  expect(JSON.stringify(payload)).not.toContain("attacker.invalid");
  expect(mockObjects.size).toBe(1);
});

test("both entry points reject methods not allowed by the session before creating a Payment", async () => {
  (Context.getAllowedPaymentMethodsFromContext as jest.Mock).mockReturnValueOnce(["Invoice"]).mockReturnValueOnce([]);
  await expect(fixture.service.createDirectPayment(request("CREDITCARD"))).rejects.toThrow("not allowed");
  await expect(fixture.service.createRedirectPayment(request("PAYPAL"))).rejects.toThrow("not allowed");
  expect(fixture.ctPaymentService.createPayment).not.toHaveBeenCalled();
  expect(fixture.mockFetch).not.toHaveBeenCalled();
});

test.each(["PAYPAL", "EPS"])("%s redirect starts in Initial and saves a server-controlled return state", async (method) => {
  (Context.getAllowedPaymentMethodsFromContext as jest.Mock).mockReturnValueOnce([method]);
  const response = gateway("PENDING", { txn_secret: "secret", payment_type: method });
  Object.assign(response.result, { redirect_url: "https://psp.example/checkout" });
  fixture.mockFetch.mockImplementationOnce(async () => {
    expect(fixture.mockPayment.transactions[0]).toMatchObject({ type: "Authorization", state: "Initial" });
    return new Response(JSON.stringify(response));
  });
  const result = await fixture.service.createRedirectPayment(request(method));
  expect(fixture.mockPayment.transactions[0]).toMatchObject({ type: "Authorization", state: "Initial" });
  expect(result.txnSecret).toBe("https://psp.example/checkout");
  const payload = JSON.parse(fixture.mockFetch.mock.calls[0][1].body);
  const callback = new URL(payload.transaction.return_url);
  const state = callback.searchParams.get("state");
  expect([...callback.searchParams.keys()]).toEqual(["state"]);
  const saved = mockObjects.get("nn-redirect-state:" + state).value;
  expect(saved).toMatchObject({ paymentId: "payment", merchantReturnUrl: "https://merchant.example/return?existing=1" });
  expect(JSON.stringify(saved)).not.toContain('"secret"');
  if (method === "PAYPAL") expect(payload.cart_info.line_items[0].name).toBe("Product");
});

test.each(["PAYPAL", "CREDITCARD"])("%s uses the configured fallback URL when the session return URL is empty", async (method) => {
  (Context.getMerchantReturnUrlFromContext as jest.Mock).mockReturnValueOnce("");
  config.merchantReturnUrl = "https://fallback.example/checkout?locale=de";
  config.novalnet_CREDITCARD_Enforce3d = "1";
  const response = gateway("PENDING", { txn_secret: "secret", payment_type: method });
  Object.assign(response.result, { redirect_url: "https://psp.example/checkout" });
  respond(response);
  const result = method === "CREDITCARD"
    ? await fixture.service.createDirectPayment(request(method, { panHash: "hash", uniqueId: "id" }))
    : await fixture.service.createRedirectPayment(request(method));
  expect(result.txnSecret).toBe("https://psp.example/checkout");
  const payload = JSON.parse(fixture.mockFetch.mock.calls[0][1].body);
  const callback = new URL(payload.transaction.return_url);
  const failure = new URL(payload.transaction.error_return_url);
  const state = callback.searchParams.get("state");
  expect(callback.pathname).toBe("/success");
  expect(failure.pathname).toBe("/failure");
  expect(failure.searchParams.get("state")).toBe(state);
  expect(mockObjects.get("nn-redirect-state:" + state).value.merchantReturnUrl).toBe(config.merchantReturnUrl);
  expect(JSON.stringify(payload)).not.toContain("attacker.invalid");
});

test("redirect payment with neither a session return URL nor a configured fallback stops before PSP processing", async () => {
  (Context.getMerchantReturnUrlFromContext as jest.Mock).mockReturnValueOnce("");
  config.merchantReturnUrl = "";
  await expect(fixture.service.createRedirectPayment(request("PAYPAL"))).rejects.toThrow("Merchant return URL is not configured");
  expect(fixture.mockFetch).not.toHaveBeenCalled();
  expect(fixture.ctPaymentService.createPayment).not.toHaveBeenCalled();
});

test("redirect API failure preserves the decline; missing secret logs only identifiers", async () => {
  respond(gateway("FAILURE", {}, "FAILURE"));
  expect(await fixture.service.createRedirectPayment(request("PAYPAL"))).toMatchObject({ transactionStatus: "FAILURE", transactionStatusText: "Declined" });
  expect(fixture.mockPayment.transactions[0].state).toBe("Failure");
  respond(gateway("PENDING", { payment_data: { token: "private-token" } }));
  await expect(fixture.service.createRedirectPayment(request("PAYPAL"))).rejects.toThrow("missing transaction secret");
  expect(JSON.stringify((log.error as jest.Mock).mock.calls)).not.toContain("private-token");
});

test("direct credit card 3DS stores redirect state and keeps authorization Initial", async () => {
  config.novalnet_CREDITCARD_Enforce3d = "1";
  const response = gateway("PENDING", { txn_secret: "secret", payment_type: "CREDITCARD" });
  Object.assign(response.result, { redirect_url: "https://psp.example/3ds" });
  respond(response);
  const result = await fixture.service.createDirectPayment(request("CREDITCARD", { panHash: "hash", uniqueId: "id" }));
  expect(result.txnSecret).toBe("https://psp.example/3ds");
  expect(fixture.mockPayment.transactions[0]).toMatchObject({ type: "Authorization", state: "Initial" });
  expect([...mockObjects.keys()][0]).toMatch(/^nn-redirect-state:/);
});

test.each(["Initial", "Pending"])("authenticated transaction details update redirect Payment and Order from %s", async (state) => {
  fixture.mockPayment.transactions = [transaction(state)];
  respond({ ...gateway("CONFIRMED", { bank_details: { iban: "DE123" } }), custom: { inputval1: "payment", inputval2: reference } });
  expect(await fixture.service.transactionUpdate({ data: { interfaceId: tid, ctPaymentId: "payment", pspReference: reference, lang: "en" } })).toMatchObject({ orderId: "order" });
  expect(fixture.mockPayment.transactions[0].state).toBe("Success");
  expect(fixture.mockPayment.transactions).toEqual(expect.arrayContaining([expect.objectContaining({ type: "Charge", state: "Success" })]));
  expect(fixture.mockOrder.custom.fields.paymentComments).toContain(tid);
  expect(mockObjects.get("nn-private-data:payment-" + reference).value.tid).toBe(tid);
});
test.each([
  { result: { status: "FAILURE" } },
  { transaction: { tid: "999", status: "CONFIRMED" } },
  { custom: { inputval1: "other-payment" } },
])("redirect verification denies conflicting PSP details", async (override) => {
  fixture.mockPayment.transactions = [transaction()];
  respond({ ...gateway("CONFIRMED"), ...override });
  await expect(fixture.service.transactionUpdate({ data: { interfaceId: tid, ctPaymentId: "payment", pspReference: reference } })).rejects.toThrow("Payment verification failed");
  expect(fixture.mockPayment.transactions[0].state).toBe("Pending");
});

test.each([
  ["PAYMENT", "CONFIRMED", "Charge", "Success"],
  ["PAYMENT", "PENDING", "Authorization", "Pending"],
  ["TRANSACTION_CAPTURE", "CONFIRMED", "Charge", "Success"],
  ["TRANSACTION_CANCEL", "DEACTIVATED", "CancelAuthorization", "Success"],
  ["TRANSACTION_UPDATE", "CONFIRMED", "Charge", "Success"],
  ["PAYMENT_REMINDER_1", "PENDING", "Authorization", "Pending"],
  ["SUBMISSION_TO_COLLECTION_AGENCY", "PENDING", "Authorization", "Pending"],
])("signed %s webhook: %s", async (event, status, txType, state) => {
  fixture.mockPayment.transactions = [transaction()];
  privateData();
  const w = webhook(event, status, { update_type: "AMOUNT_DUE_DATE", due_date: "2027-01-01", bank_details: { iban: "DE123" } });
  const result = await fixture.service.createWebhook([w]);
  expect(result).toMatchObject({ success: true, eventType: event });
  expect(fixture.mockPayment.transactions).toEqual(expect.arrayContaining([expect.objectContaining({ type: txType, state })]));
  expect(fixture.mockOrder.custom.fields.paymentComments).toBeTruthy();
});

test("signed failure webhook updates the authorization (browser failure cannot)", async () => {
  fixture.mockPayment.transactions = [transaction()];
  await fixture.service.createWebhook([webhook("PAYMENT", "FAILURE", {}, {}, "FAILURE")]);
  expect(fixture.mockPayment.transactions[0].state).toBe("Failure");
});
test("shop-invoked and unsupported webhook events are skipped", async () => {
  const w = webhook("TRANSACTION_CAPTURE", "CONFIRMED");
  w.custom.shop_invoked = 1;
  expect(await fixture.service.createWebhook([w])).toMatchObject({ message: "Already handled in the shop / Payment Intent" });
  expect(await fixture.service.createWebhook([webhook("UNSUPPORTED", "CONFIRMED")])).toMatchObject({ skipped: true });
  expect(await fixture.service.createWebhook([webhook("TRANSACTION_CAPTURE", "FAILURE", {}, {}, "FAILURE")])).toMatchObject({ message: "Webhook ignored (non-success)" });
});
test("refund webhook is reconciled and a duplicate does not add another Refund", async () => {
  fixture.mockPayment.transactions = [transaction("Success", "Charge")];
  const w = webhook("TRANSACTION_REFUND", "CONFIRMED", {
    refund: { tid: "23456789", amount: 500, currency: "EUR" }, refunded_amount: 500,
  }, { tid: "23456789" });
  await fixture.service.createWebhook([w]);
  await fixture.service.createWebhook([w]);
  expect(fixture.mockPayment.transactions.filter((tx: any) => tx.type === "Refund")).toHaveLength(1);
  expect(fixture.mockPayment.transactions[1].amount.centAmount).toBe(500);
});

test("pre-credit partial refund reduces remaining payable, then credit settles the remainder", async () => {
  fixture.mockPayment.transactions = [transaction()];
  privateData();
  await fixture.service.createWebhook([webhook("TRANSACTION_REFUND", "PENDING", {
    amount: 2000, refund: { amount: 500, currency: "EUR" },
  })]);
  expect(mockObjects.get("nn-private-data:payment-" + reference).value.preCreditRemainingAmount).toBe(2000);
  await fixture.service.createWebhook([webhook("CREDIT", "CONFIRMED", { amount: 1000 }, { tid: "111" })]);
  expect(fixture.mockPayment.transactions[0].state).toBe("Pending");
  const finalCredit = webhook("CREDIT", "CONFIRMED", { amount: 1000 }, { tid: "222" });
  await fixture.service.createWebhook([finalCredit]);
  await fixture.service.createWebhook([finalCredit]);
  expect(fixture.mockPayment.transactions[0].state).toBe("Success");
  expect(fixture.mockPayment.transactions.filter((tx: any) => tx.type === "Charge")).toHaveLength(1);
  expect(fixture.mockPayment.transactions[1].amount.centAmount).toBe(2000);
});

test("chargeback adds a single Chargeback and retains original Charge", async () => {
  fixture.mockPayment.transactions = [transaction("Success", "Charge")];
  const w = webhook("CHARGEBACK", "CONFIRMED", { amount: 2500 }, { tid: "23456789" });
  await fixture.service.createWebhook([w]);
  await fixture.service.createWebhook([w]);
  expect(fixture.mockPayment.transactions[0].state).toBe("Success");
  expect(fixture.mockPayment.transactions.filter((tx: any) => tx.type === "Chargeback")).toHaveLength(1);
});
test("invalid payload, checksum, and webhook IP fail closed", async () => {
  await expect(fixture.service.createWebhook([])).rejects.toThrow("Invalid webhook payload");
  await expect(fixture.service.createWebhook([{}])).rejects.toThrow("Missing category");
  const w = webhook("PAYMENT", "CONFIRMED");
  w.event.checksum = "invalid";
  await expect(fixture.service.createWebhook([w])).rejects.toThrow("Checksum validation failed");
  const resolve = jest.spyOn(dns, "resolve4").mockResolvedValue(["192.0.2.10"] as any);
  config.novalnetWebhookHost = "webhooks.example";
  await expect(fixture.service.validateIpAddress({ ip: "192.0.2.10", headers: {} } as any)).resolves.toBeUndefined();
  await expect(fixture.service.validateIpAddress({ ip: "192.0.2.20", headers: {} } as any)).rejects.toThrow("Unauthorized access");
  expect(resolve).toHaveBeenCalledWith("webhooks.example");
  config.novalnetWebhookTestMode = "1";
  await expect(fixture.service.validateIpAddress({ ip: "192.0.2.20", headers: {} } as any)).resolves.toBeUndefined();
});

test("customer address uses authenticated cart and customer fallback", async () => {
  fixture.ctCartService.getCart.mockResolvedValue({ ...cart, customerId: "customer", customerEmail: undefined, shippingAddress: {} });
  expect(await fixture.service.getCustomerAddress({ ...request("INVOICE"), cartId: "cart" })).toMatchObject({ email: "buyer@example.test", firstName: "Max" });
  expect(await fixture.service.getCustomerAddress(request("INVOICE"))).toMatchObject({ paymentReference: "customAddress" });
  fixture.ctCartService.getCart.mockRejectedValueOnce(new Error("unavailable"));
  expect(await fixture.service.getCustomerAddress({ ...request("INVOICE"), cartId: "cart" })).toMatchObject({ paymentReference: "customAddress" });
});

test.each(["Initial", "Pending"])("failure return only records provider-confirmed failure on the matching %s Payment", async (state) => {
  fixture.mockPayment.transactions = [transaction(state)];
  respond(gateway("CONFIRMED"));
  await fixture.service.verifyRedirectFailure("payment", reference, tid, "en");
  expect(fixture.mockPayment.transactions[0].state).toBe(state);
  respond(gateway("FAILURE", { status_text: "Declined by provider" }));
  await fixture.service.verifyRedirectFailure("payment", reference, tid, "en");
  expect(fixture.mockPayment.transactions[0].state).toBe("Failure");
  expect(fixture.mockPayment.transactions[0].custom.fields.transactionComments).toContain("Declined by provider");
  fixture.mockPayment.transactions = [transaction("Success", "Charge")];
  respond(gateway("FAILURE"));
  await fixture.service.verifyRedirectFailure("payment", reference, tid, "en");
  expect(fixture.mockPayment.transactions[0].state).toBe("Success");
});

test("guarantee criteria are enforced and configured fallback still needs an allowed method", async () => {
  fixture.ctCartService.getCart.mockResolvedValue({ ...cart, billingAddress: { ...address, country: "US" } });
  await expect(fixture.service.createDirectPayment(request("GUARANTEED_INVOICE"))).rejects.toThrow("Zahlungsbedingungen");
  config.novalnet_GUARANTEED_INVOICE_ForceNonGuarantee = "1";
  (Context.getAllowedPaymentMethodsFromContext as jest.Mock).mockReturnValueOnce(["GUARANTEED_INVOICE"]).mockReturnValueOnce(["GUARANTEED_INVOICE"]);
  await expect(fixture.service.createDirectPayment(request("GUARANTEED_INVOICE"))).rejects.toThrow("Fallback payment method");
  respond(gateway("CONFIRMED"));
  await fixture.service.createDirectPayment(request("GUARANTEED_INVOICE"));
  expect(JSON.parse(fixture.mockFetch.mock.calls[0][1].body).transaction.payment_type).toBe("INVOICE");
});

test("capture respects configured authorization thresholds and uses configurable API URL", async () => {
  config.novalnet_INVOICE_PaymentAction = "authorize";
  config.novalnet_INVOICE_MinimumAmount = "1000";
  config.novalnetBaseUrl = "https://sandbox.example/v2";
  respond(gateway("ON_HOLD"));
  await fixture.service.createDirectPayment(request("INVOICE"));
  expect(fixture.mockFetch.mock.calls[0][0]).toBe("https://sandbox.example/v2/authorize");
  config.novalnet_INVOICE_MinimumAmount = "3000";
  respond(gateway("CONFIRMED"));
  await fixture.service.createDirectPayment(request("INVOICE"));
  expect(fixture.mockFetch.mock.calls[1][0]).toBe("https://sandbox.example/v2/payment");
});

test.each([["PENDING", "Pending"], ["CONFIRMED", "Success"]])("verified redirect details (%s) are saved even when the Order is not linked yet", async (gatewayStatus, expectedState) => {
  fixture.mockPayment.transactions = [transaction("Initial")];
  fixture.mockOrder = null;
  respond(gateway(gatewayStatus));
  expect(await fixture.service.transactionUpdate({ data: { interfaceId: tid, ctPaymentId: "payment", pspReference: reference } })).toEqual({ paymentReference: "payment" });
  expect(fixture.mockPayment.transactions[0].state).toBe(expectedState);
  expect(mockObjects.get("nn-private-data:payment-" + reference).value.tid).toBe(tid);
});
test("successful redirect replay does not replace later settlement or refund data", async () => {
  fixture.mockPayment.transactions = [transaction("Success", "Charge"), { type: "Refund", state: "Success", amount: { ...money, centAmount: 500 } }];
  privateData({ refundedAmount: 500 });
  respond(gateway("CONFIRMED"));
  expect(await fixture.service.transactionUpdate({ data: { interfaceId: tid, ctPaymentId: "payment", pspReference: reference } })).toMatchObject({ orderId: "order" });
  expect(mockObjects.get("nn-private-data:payment-" + reference).value.refundedAmount).toBe(500);
  expect(fixture.mockPayment.transactions).toHaveLength(2);
});
test.each([
  ["FAILURE", "wrong-tid"], ["CONFIRMED", tid], ["PENDING", tid],
])("failure return leaves Payment pending for unverified status %s and tid %s", async (status, responseTid) => {
  fixture.mockPayment.transactions = [transaction()];
  respond(gateway(status, { tid: responseTid }));
  await fixture.service.verifyRedirectFailure("payment", reference, tid, "en");
  expect(fixture.mockPayment.transactions[0].state).toBe("Pending");
});


test.each(["0", "1"])("MB WAY sends configured test mode %s", async (testMode) => {
  (Context.getAllowedPaymentMethodsFromContext as jest.Mock).mockReturnValueOnce(["MBWAY"]);
  config.novalnet_MBWAY_TestMode = testMode;
  const response = gateway("PENDING", { txn_secret: "secret", payment_type: "MBWAY" });
  Object.assign(response.result, { redirect_url: "https://psp.example/checkout" });
  respond(response);
  await fixture.service.createRedirectPayment(request("MBWAY"));
  expect(JSON.parse(fixture.mockFetch.mock.calls[0][1].body).transaction.test_mode).toBe(testMode);
});

test("redirect network error leaves the transaction Initial rather than recording an unverified failure", async () => {
  fixture.mockFetch.mockRejectedValueOnce(new Error("timeout"));
  await expect(fixture.service.createRedirectPayment(request("PAYPAL"))).rejects.toThrow("Payment initialization failed");
  expect(fixture.mockPayment.transactions[0].state).toBe("Initial");
});

test.each(["INVOICE", "PAYPAL"])("%s sends the SDK planned remaining amount and preserves Checkout transaction identity", async (method) => {
  const planned = { ...money, centAmount: 1500 };
  fixture.mockPayment.amountPlanned = planned;
  fixture.ctCartService.getPaymentAmount.mockResolvedValueOnce(planned);
  (Context.getPaymentInterfaceFromContext as jest.Mock).mockReturnValueOnce("merchant-integration");
  (Context.getCheckoutTransactionItemIdFromContext as jest.Mock).mockReturnValueOnce("checkout-item-1");
  const response = gateway(method === "PAYPAL" ? "PENDING" : "CONFIRMED", { amount: 1500, payment_type: method, txn_secret: "secret" });
  Object.assign(response.result, { redirect_url: "https://psp.example/checkout" });
  respond(response);
  if (method === "PAYPAL") await fixture.service.createRedirectPayment(request(method));
  else await fixture.service.createDirectPayment(request(method));
  expect(fixture.ctPaymentService.createPayment).toHaveBeenCalledWith(expect.objectContaining({
    amountPlanned: planned, checkoutTransactionItemId: "checkout-item-1",
    paymentMethodInfo: expect.objectContaining({ paymentInterface: "merchant-integration" }),
  }));
  const payload = JSON.parse(fixture.mockFetch.mock.calls[0][1].body);
  expect(payload.transaction).toMatchObject({ amount: "1500", currency: "EUR" });
  expect(payload).not.toHaveProperty("cart_info");
  expect(fixture.mockPayment.transactions[0].amount).toEqual(planned);
});

test("direct payment without taxedPrice uses SDK amount and currency", async () => {
  fixture.ctCartService.getCart.mockResolvedValueOnce({ ...cart, taxedPrice: undefined, totalPrice: money });
  respond(gateway("CONFIRMED"));
  await fixture.service.createDirectPayment(request("INVOICE"));
  expect(JSON.parse(fixture.mockFetch.mock.calls[0][1].body).transaction).toMatchObject({ amount: "2500", currency: "EUR" });
});

test.each([{ amount: 2499 }, { currency: "USD" }, { amount: undefined }])("redirect confirmation rejects mismatched amount/currency %j before mutation", async (override) => {
  fixture.mockPayment.transactions = [transaction("Initial")];
  respond(gateway("CONFIRMED", override));
  await expect(fixture.service.transactionUpdate({ data: { interfaceId: tid, ctPaymentId: "payment", pspReference: reference } })).rejects.toThrow("Payment amount or currency verification failed");
  expect(fixture.mockPayment.transactions[0].state).toBe("Initial");
  expect(fixture.mockPayment.transactions).toHaveLength(1);
});

test("direct confirmation rejects an incorrect amount", async () => {
  respond(gateway("CONFIRMED", { amount: 1 }));
  await expect(fixture.service.createDirectPayment(request("INVOICE"))).rejects.toThrow("Payment amount or currency verification failed");
  expect(fixture.mockPayment.transactions).toHaveLength(0);
});

test("verified successful redirect returns even when optional Order comment type synchronization fails", async () => {
  fixture.mockPayment.transactions = [transaction("Initial")];
  (createOrderPaymentCommentsType as jest.Mock).mockRejectedValueOnce(new Error("order type unavailable"));
  respond(gateway("CONFIRMED"));
  expect(await fixture.service.transactionUpdate({ data: { interfaceId: tid, ctPaymentId: "payment", pspReference: reference } })).toEqual({ paymentReference: "payment" });
  expect(fixture.mockPayment.transactions[0].state).toBe("Success");
  expect(mockObjects.get("nn-private-data:payment-" + reference).value.tid).toBe(tid);
});

test("PAYMENT webhook before redirect return does not create duplicate Charge", async () => {
  fixture.mockPayment.transactions = [transaction("Initial")];
  await fixture.service.createWebhook([webhook("PAYMENT", "CONFIRMED")]);
  respond(gateway("CONFIRMED"));
  await fixture.service.transactionUpdate({ data: { interfaceId: tid, ctPaymentId: "payment", pspReference: reference } });
  expect(fixture.mockPayment.transactions.filter((tx: any) => tx.type === "Charge")).toHaveLength(1);
  expect(fixture.mockPayment.transactions[0].state).toBe("Success");
});

test("initial PAYMENT webhook cannot confirm mismatched amount", async () => {
  fixture.mockPayment.transactions = [transaction("Initial")];
  await expect(fixture.service.createWebhook([webhook("PAYMENT", "CONFIRMED", { amount: 1 })])).rejects.toThrow("Payment amount or currency verification failed");
  expect(fixture.mockPayment.transactions[0].state).toBe("Initial");
});

test("authenticated legacy session interface is retained; fallback is Novalnet rather than mock", async () => {
  (Context.getPaymentInterfaceFromContext as jest.Mock).mockReturnValueOnce(undefined);
  respond(gateway("CONFIRMED"));
  await fixture.service.createDirectPayment(request("INVOICE"));
  expect(fixture.ctPaymentService.createPayment).toHaveBeenCalledWith(expect.objectContaining({
    paymentMethodInfo: expect.objectContaining({ paymentInterface: "novalnet" }),
  }));
});

test("direct confirmation resolves an Order linked to the verified successful authorization", async () => {
  fixture.mockPayment.transactions = [transaction("Success")];
  fixture.mockOrder.paymentInfo = { payments: [{ id: "payment" }] };
  fixture.mockOrder.totalPrice = money;
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference, "future-order")).toBe("order");
});

test("direct confirmation falls back to trusted order number only when the Order references the same Payment", async () => {
  fixture.mockPayment.transactions = [transaction("Success")];
  fixture.mockOrder = null;
  fixture.mockOrderByNumber = { id: "order-by-number", orderNumber: "future-order", totalPrice: money, paymentInfo: { payments: [{ id: "payment" }] } };
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference, "future-order")).toBe("order-by-number");
  fixture.mockOrderByNumber.paymentInfo.payments[0].id = "another-payment";
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference, "future-order")).toBeUndefined();
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference, "missing")).toBeUndefined();
});

test.each(["Initial", "Pending", "Failure"])("direct confirmation is unavailable for %s authorization", async (state) => {
  fixture.mockPayment.transactions = [transaction(state)];
  fixture.mockOrder.paymentInfo = { payments: [{ id: "payment" }] };
  fixture.mockOrder.totalPrice = money;
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference)).toBeUndefined();
});

test("direct confirmation does not select an unrelated payment or a later refunded transaction", async () => {
  fixture.mockPayment.transactions = [transaction("Success")];
  fixture.mockOrder.paymentInfo = { payments: [{ id: "another-payment" }] };
  fixture.mockOrder.totalPrice = money;
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference)).toBeUndefined();
  fixture.mockOrder.paymentInfo.payments[0].id = "payment";
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", "another-reference")).toBeUndefined();
  fixture.mockPayment.transactions.push({ type: "Refund", state: "Success" });
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference)).toBeUndefined();
});

test("direct confirmation leaves partial authorizations or cancelled Orders to normal Checkout recovery", async () => {
  fixture.mockPayment.transactions = [transaction("Success")];
  fixture.mockOrder.paymentInfo = { payments: [{ id: "payment" }] };
  fixture.mockOrder.totalPrice = { ...money, centAmount: 5000 };
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference)).toBeUndefined();
  fixture.mockOrder.totalPrice = money;
  fixture.mockOrder.orderState = "Cancelled";
  expect(await fixture.service.resolveRedirectConfirmationOrder("payment", reference)).toBeUndefined();
});
