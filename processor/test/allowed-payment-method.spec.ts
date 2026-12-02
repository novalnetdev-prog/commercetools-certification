import { isAllowedPaymentMethod } from "../src/utils/allowed-payment-method";

test("allow-list recognizes exact supported code and component labels but rejects unknown methods", () => {
  expect(isAllowedPaymentMethod("CREDITCARD", ["Credit/Debit Cards"])).toBe(true);
  expect(isAllowedPaymentMethod("DIRECT_DEBIT_SEPA", ["DIRECT_DEBIT_SEPA"])).toBe(true);
  expect(isAllowedPaymentMethod("GUARANTEED_DIRECT_DEBIT_SEPA", ["Direct Debit SEPA"])).toBe(false);
  expect(isAllowedPaymentMethod("APPLEPAY", ["Apple Pay"])).toBe(false);
  expect(isAllowedPaymentMethod("PAYPAL", undefined)).toBe(false);
});
