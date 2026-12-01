import { createHash } from "crypto";
import { NovalnetPaymentService } from "../../src/services/novalnet-payment.service";
import { config } from "../../src/config/config";
import { PaymentOutcome } from "../../src/dtos/novalnet-payment.dto";

jest.mock("../../src/libs/logger", () => ({
  log: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock("../../src/payment-sdk", () => ({
  paymentSDK: { ctCartService: { getOneShippingAddress: ({ cart }: any) => cart.shippingAddress } },
  appLogger: {},
}));
jest.mock("../../src/utils/custom-fields", () => ({
  ...jest.requireActual("../../src/utils/custom-fields"),
  createTransactionCommentsType: jest.fn(async () => {}),
  createOrderPaymentCommentsType: jest.fn(async () => {}),
}));
jest.mock("../../src/utils/ct-client", () => ({
  projectApiRoot: {
    payments: () => ({ withId: () => ({
      get: () => ({ execute: async () => ({ body: structuredClone(fixture.mockPayment) }) }),
      post: ({ body }: any) => ({ execute: async () => {
        for (const action of body.actions) {
          const tx = fixture.mockPayment.transactions.find((t: any) => t.id === action.transactionId);
          switch (action.action) {
            case "setTransactionCustomType": tx.custom = { type: action.type, fields: {} }; break;
            case "setTransactionCustomField":
              tx.custom ??= { type: { id: "tx-type" }, fields: {} };
              tx.custom.fields[action.name] = action.value; break;
            case "changeTransactionState": tx.state = action.state; break;
            case "setStatusInterfaceCode": fixture.mockPayment.paymentStatus.interfaceCode = action.interfaceCode; break;
            case "addTransaction": fixture.mockPayment.transactions.push({ ...action.transaction, id: "tx-" + fixture.mockPayment.transactions.length }); break;
            default: throw new Error("Unexpected Payment action " + action.action);
          }
        }
        fixture.mockPayment.version++;
        return { body: structuredClone(fixture.mockPayment) };
      } }),
    }) }),
    orders: () => ({
      get: () => ({ execute: async () => ({ body: { results: fixture.mockOrder ? [structuredClone(fixture.mockOrder)] : [] } }) }),
      withOrderNumber: ({ orderNumber }: any) => ({ get: () => ({
        execute: async () => {
          if (!fixture.mockOrderByNumber || fixture.mockOrderByNumber.orderNumber !== orderNumber) throw { statusCode: 404 };
          return { body: structuredClone(fixture.mockOrderByNumber) };
        },
      }) }),
      withId: () => ({
        get: () => ({ execute: async () => ({ body: structuredClone(fixture.mockOrder) }) }),
        post: ({ body }: any) => ({ execute: async () => {
          for (const action of body.actions) {
            if (action.action === "setCustomType") fixture.mockOrder.custom = { type: { id: "order-type" }, fields: {} };
            if (action.action === "setCustomField") fixture.mockOrder.custom.fields[action.name] = action.value;
            if (action.action === "changePaymentState") fixture.mockOrder.paymentState = action.paymentState;
          }
          fixture.mockOrder.version++;
          return { body: structuredClone(fixture.mockOrder) };
        } }),
      }),
    }),
    types: () => ({ withKey: () => ({ get: () => ({ execute: async () => ({ body: { id: "order-type" } }) }) }) }),
    customers: () => ({ withId: () => ({ get: () => ({ execute: async () => ({ body: { firstName: "Max", lastName: "Test", email: "buyer@example.test" } }) }) }) }),
    customObjects: () => ({
      withContainerAndKey: ({ container, key }: any) => ({ get: () => ({
        execute: async () => {
          const value = mockObjects.get(container + ":" + key);
          if (!value) throw { statusCode: 404 };
          return { body: structuredClone(value) };
        }
      }) }),
      get: ({ queryArgs }: any) => ({ execute: async () => {
        const [, container, key] = queryArgs.where.match(/container="([^"]+)" and key="([^"]+)"/) ?? [];
        const value = mockObjects.get(container + ":" + key);
        return { body: { results: value ? [structuredClone(value)] : [] } };
      } }),
      post: ({ body }: any) => ({ execute: async () => {
        const key = body.container + ":" + body.key;
        const value = { ...body, version: (mockObjects.get(key)?.version ?? 0) + 1 };
        mockObjects.set(key, structuredClone(value));
        return { body: value };
      } }),
    }),
  },
}));
jest.mock("../../src/libs/fastify/context/context", () => ({
  getCartIdFromContext: jest.fn(() => "cart"),
  getAllowedPaymentMethodsFromContext: jest.fn(() => ["INVOICE", "PREPAYMENT", "DIRECT_DEBIT_SEPA", "DIRECT_DEBIT_ACH", "GUARANTEED_INVOICE", "GUARANTEED_DIRECT_DEBIT_SEPA", "CREDITCARD", "PAYPAL", "MULTIBANCO", "IDEAL"]),
  getMerchantReturnUrlFromContext: jest.fn(() => "https://merchant.example/return?existing=1"),
  getFutureOrderNumberFromContext: jest.fn(() => "order-number"),
  getPaymentInterfaceFromContext: jest.fn(() => "novalnet"),
  getCheckoutTransactionItemIdFromContext: jest.fn(() => undefined),
  getProcessorUrlFromContext: jest.fn(() => "https://processor.example"),
  getCtSessionIdFromContext: jest.fn(() => "secret-session"),
}));

const money = { centAmount: 2500, currencyCode: "EUR" };
const reference = "39ead641-7418-4767-a789-2f1038d8aec9";
const tid = "12345678901234567";
const mockObjects = new Map<string, any>();
const fixture = {} as { mockPayment: any; mockOrder: any; mockOrderByNumber?: any; ctCartService: any; ctPaymentService: any; service: NovalnetPaymentService; mockFetch: jest.SpyInstance };
const address = { firstName: "Max", lastName: "Test", city: "Berlin", country: "DE", streetName: "Main Street, 10", postalCode: "10115" };
const cart = { id: "cart", version: 1, customerEmail: "buyer@example.test", shippingAddress: address, billingAddress: address, taxedPrice: { totalGross: money }, lineItems: [{ name: { en: "Product" }, quantity: 1, price: { value: money }, totalPrice: money }] };
const originalConfig = { ...config };
function transaction(state = "Pending", type = "Authorization") {
  return { id: "original", interactionId: reference, type, state, amount: { ...money } };
}
function privateData(extra: any = {}) {
  mockObjects.set("nn-private-data:payment-" + reference, { value: { tid, ...extra }, version: 1 });
}
function gateway(status: string, extras: any = {}, result = "SUCCESS") {
  return { result: { status: result, status_text: result === "SUCCESS" ? "OK" : "Declined" }, transaction: { tid, status, status_code: status === "CONFIRMED" ? "100" : "98", amount: 2500, currency: "EUR", payment_type: "INVOICE", ...extras } };
}
function respond(body: any, status = 200) {
  fixture.mockFetch.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}
function webhook(type: string, status: string, extras: any = {}, eventExtras: any = {}, result = "SUCCESS") {
  const data: any = {
    ...gateway(status, extras, result),
    event: { type, tid, parent_tid: tid, ...eventExtras },
    merchant: { vendor: "1", project: "2" },
    custom: { "ctpayment-id": "payment", pspReference: reference, inputval1: "payment", inputval2: reference, lang: "EN" },
  };
  data.event.checksum = createHash("sha256").update(
    String(data.event.tid) + type + result + String(data.transaction.amount) + data.transaction.currency +
    config.novalnetPrivateKey.split("").reverse().join(""),
  ).digest("hex");
  return data;
}
function request(type: string, extra: any = {}) {
  return { data: { paymentMethod: { type, ...extra }, paymentOutcome: PaymentOutcome.AUTHORIZED, path: "https://attacker.invalid", lang: "de-DE" } };
}

beforeEach(() => {
  Object.assign(config, originalConfig);
  jest.clearAllMocks();
  mockObjects.clear();
  fixture.mockPayment = { id: "payment", version: 1, amountPlanned: money, paymentStatus: { interfaceCode: "91" }, transactions: [] };
  fixture.mockOrder = { id: "order", version: 1, paymentState: "Pending" };
  fixture.mockOrderByNumber = undefined;
  fixture.ctCartService = { getCart: jest.fn(async () => cart), addPayment: jest.fn(async () => cart), getPaymentAmount: jest.fn(async () => money) };
  fixture.ctPaymentService = {
    getPayment: jest.fn(async () => structuredClone(fixture.mockPayment)),
    createPayment: jest.fn(async () => structuredClone(fixture.mockPayment)),
    updatePayment: jest.fn(async ({ transaction }: any) => {
      fixture.mockPayment.transactions.push({ id: "original", ...transaction });
      return structuredClone(fixture.mockPayment);
    }),
  };
  fixture.service = new NovalnetPaymentService({ ctCartService: fixture.ctCartService, ctPaymentService: fixture.ctPaymentService });
  fixture.mockFetch = jest.spyOn(global, "fetch").mockRejectedValue(new Error("Unexpected fetch"));
});
afterEach(() => jest.restoreAllMocks());

export { fixture, money, reference, tid, mockObjects, cart, address, transaction, privateData, gateway, respond, webhook, request };
