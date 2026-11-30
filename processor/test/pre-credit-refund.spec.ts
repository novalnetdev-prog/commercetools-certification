import { reconcilePreCreditRefund } from "../src/services/pre-credit-refund";

const base = {
  originalAmount: 2500,
  previouslyRefunded: 500,
  refundAmount: 500,
  expectedCurrency: "EUR",
  transaction: { status: "PENDING", amount: 1500, currency: "EUR", refund: { amount: 500, currency: "EUR" } },
};

test("reconciles a partial refund against the remaining amount", () => {
  expect(reconcilePreCreditRefund(base)).toEqual({ cancelled: false, remaining: 1500 });
});

test("reconciles a full cancellation of the remaining amount", () => {
  expect(reconcilePreCreditRefund({
    ...base,
    refundAmount: 2000,
    transaction: { ...base.transaction, status: "DEACTIVATED", amount: 0, refund: { amount: 2000, currency: "EUR" } },
  })).toEqual({ cancelled: true, remaining: 0 });
});

test.each([
  { originalAmount: 0 },
  { previouslyRefunded: -1 },
  { refundAmount: 0 },
  { refundAmount: 3000 },
])("rejects invalid pre-credit refund totals: %p", (override) => {
  expect(() => reconcilePreCreditRefund({ ...base, ...override })).toThrow("Invalid pre-credit refund total");
});

test.each([
  { status: "DEACTIVATED" },
  { status: "FAILURE" },
  { amount: 1000 },
])("rejects a conflicting remaining balance: %p", (override) => {
  expect(() => reconcilePreCreditRefund({ ...base, transaction: { ...base.transaction, ...override } })).toThrow("does not match the remaining balance");
});

test.each([
  { currency: "USD" },
  { refund: { amount: 400, currency: "EUR" } },
  { refund: { amount: 500, currency: "USD" } },
])("rejects a conflicting refund amount or currency: %p", (override) => {
  expect(() => reconcilePreCreditRefund({ ...base, transaction: { ...base.transaction, ...override } })).toThrow("amount or currency mismatch");
});
