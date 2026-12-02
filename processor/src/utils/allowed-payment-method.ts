import { PaymentMethodType } from "../dtos/novalnet-payment.dto";

const supportedMethods: Record<string, PaymentMethodType> = {
  INVOICE: PaymentMethodType.INVOICE,
  PREPAYMENT: PaymentMethodType.PREPAYMENT,
  GUARANTEED_INVOICE: PaymentMethodType.GUARANTEED_INVOICE,
  GUARANTEED_DIRECT_DEBIT_SEPA: PaymentMethodType.GUARANTEED_SEPA,
  DIRECT_DEBIT_SEPA: PaymentMethodType.SEPA,
  DIRECT_DEBIT_ACH: PaymentMethodType.ACH,
  CREDITCARD: PaymentMethodType.CREDITCARD,
  IDEAL: PaymentMethodType.IDEAL,
  PAYPAL: PaymentMethodType.PAYPAL,
  ONLINE_BANK_TRANSFER: PaymentMethodType.ONLINE_BANK_TRANSFER,
  ALIPAY: PaymentMethodType.ALIPAY,
  BANCONTACT: PaymentMethodType.BANCONTACT,
  BLIK: PaymentMethodType.BLIK,
  EPS: PaymentMethodType.EPS,
  MBWAY: PaymentMethodType.MBWAY,
  MULTIBANCO: PaymentMethodType.MULTIBANCO,
  POSTFINANCE: PaymentMethodType.POSTFINANCE,
  POSTFINANCE_CARD: PaymentMethodType.POSTFINANCE_CARD,
  PRZELEWY24: PaymentMethodType.PRZELEWY24,
  TRUSTLY: PaymentMethodType.TRUSTLY,
  TWINT: PaymentMethodType.TWINT,
  WECHATPAY: PaymentMethodType.WECHATPAY,
  PIX: PaymentMethodType.PIX,
  BOLETO: PaymentMethodType.BOLETO,
  BIZUM: PaymentMethodType.BIZUM,
  BANCOMATPAY: PaymentMethodType.BANCOMATPAY,
  KAKAOPAY: PaymentMethodType.KAKAOPAY,
  NAVERPAY: PaymentMethodType.NAVERPAY,
};

const normalize = (value: string) => value.trim().toLowerCase();

export function isAllowedPaymentMethod(type: string, allowed: string[] | undefined): boolean {
  if (!Array.isArray(allowed) || typeof type !== "string" ||
      !Object.hasOwn(supportedMethods, type)) return false;
  return allowed.some((method) => typeof method === "string" &&
    (normalize(method) === normalize(type) || normalize(method) === normalize(supportedMethods[type])));
}
