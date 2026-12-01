import { bankTransferDetails, bankTransferReference, buildPayPalCartInfo, formatNovalnetAmount, mergeInitialPaymentComments, multibancoReferenceDetails, paymentTransactionComments, updateBankTransferReference, getNovalnetSystemInfo } from "../src/utils/novalnet-request";
import os from "node:os";

test("system information tolerates unavailable network interfaces and invalid storefront URL", () => {
  const spy = jest.spyOn(os, "networkInterfaces").mockImplementation(() => { throw new Error("unavailable"); });
  try {
    expect(getNovalnetSystemInfo("", "1.0.0")).toEqual({ system_name: "commercetools", system_version: "NN-1.0.0", system_ip: "" });
  } finally { spy.mockRestore(); }
});

test("formats localized amounts and normalizes supported due-date formats", () => {
  expect(formatNovalnetAmount(1500, "USD", "en")).toBe("$15.00");
  expect(formatNovalnetAmount(undefined, "EUR", "en")).toBe("");
  expect(formatNovalnetAmount("invalid", "EUR", "en")).toBe("invalid");
  expect(bankTransferReference({ amount: 1000, currency: "EUR", due_date: "01.02.2027" }, "en")).toContain("01-02-2027");
  expect(bankTransferReference({ amount: 1000, currency: "EUR", due_date: "invalid" }, "de")).not.toContain("invalid");
});
test("bank transfer comments retain bank details and references across repeated notifications", () => {
  const initial = "Novalnet Transaction ID: 123\nIBAN: DE123\n\n---\nCapture completed";
  expect(mergeInitialPaymentComments(initial, "Novalnet Transaction ID: 123")).toBe(initial);
  expect(mergeInitialPaymentComments("Novalnet Transaction ID: 123\nPartner Payment Reference: 123", "Novalnet Transaction ID: 123")).toContain("Partner Payment Reference");
  expect(bankTransferDetails({ currency: "EUR", amount: 1000 }, "en")).toBe("");
  const details = bankTransferDetails({ currency: "EUR", amount: 1000, bank_details: { iban: "DE123" }, invoice_ref: "INV1" }, "en");
  expect(details).toContain("INV1");
  expect(updateBankTransferReference("unrelated comment", { due_date: "2027-01-01" }, "en")).toBe("unrelated comment");
  expect(updateBankTransferReference(details, { currency: "EUR", amount: 1000, due_date: "2027-01-01" }, "en")).toContain("01-01-2027");
  expect(updateBankTransferReference(details, {}, "en")).toBe(details);
  expect(multibancoReferenceDetails({}, "en")).toBe("");
  expect(multibancoReferenceDetails({ partner_payment_reference: "123", amount: 1000, currency: "EUR" }, "en")).not.toContain("Entity");
});
test("PayPal cart data includes shipping, tax, discounts and custom line items", () => {
  const result = buildPayPalCartInfo({
    lineItems: [{ name: { fr: "Product" }, price: { value: { centAmount: 1000 } }, totalPrice: { centAmount: 800 }, quantity: 1 }],
    customLineItems: [{ name: { en: "Service" }, money: { centAmount: 500 }, totalPrice: { centAmount: 400 }, quantity: 1 }],
    discountOnTotalPrice: { discountedAmount: { centAmount: 100 } },
    shippingInfo: { discountedPrice: { value: { centAmount: 200 } }, price: { centAmount: 300 } },
    taxedPrice: { totalGross: { centAmount: 1400 }, totalNet: { centAmount: 1200 } },
  }, "de");
  expect(result.items_shipping_price).toBe(200);
  expect(result.items_tax_price).toBe(200);
  expect(result.line_items).toEqual(expect.arrayContaining([expect.objectContaining({ name: "Product" }), expect.objectContaining({ name: "Service" }), expect.objectContaining({ name: "Discount", price: -400 })]));
  expect(buildPayPalCartInfo({}, "en")).toEqual({ items_shipping_price: 0, items_tax_price: 0, line_items: [] });
});
test("transaction comments are aggregated without duplicates", () => {
  const tx = { custom: { fields: { transactionComments: "initial\n\n---\nrefund" } } };
  expect(paymentTransactionComments([{}, tx, tx])).toBe("initial\n\n---\nrefund");
});
