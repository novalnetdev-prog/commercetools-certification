import { BaseComponent } from "../src/components/base";
import { Invoice } from "../src/components/payment-methods/invoice/invoice";
import { Paypal } from "../src/components/payment-methods/paypal/paypal";
import { PaymentMethod } from "../src/payment-enabler/payment-enabler";

class LocaleProbe extends BaseComponent {
  constructor(locale?: string) {
    super(
      PaymentMethod.creditcard,
      {
        processorUrl: "https://processor.example",
        sessionId: "session",
        locale,
        onComplete: () => {},
        onError: () => {},
      },
      {},
    );
  }
  mount(_selector: string): void {}
  submit(): void {}
  language(): "en" | "de" { return this.getLanguage(); }
}

describe("enabler storefront locales", () => {
  beforeEach(() => {
    (globalThis as any).window = { location: { pathname: "/" } };
    (globalThis as any).document = { documentElement: { lang: "en" } };
  });
  afterEach(() => {
    delete (globalThis as any).window;
    delete (globalThis as any).document;
    jest.restoreAllMocks();
  });

  test.each([
    ["en", "en"],
    ["en-us", "en"],
    ["de", "de"],
    ["de-de", "de"],
    ["fr-FR", "en"],
  ] as const)("explicit locale %s becomes %s", (input, expected) => {
    expect(new LocaleProbe(input).language()).toBe(expected);
  });

  test.each([
    ["/en-us/checkout", "en"],
    ["/de-de/checkout", "de"],
    ["/checkout", "en"],
  ] as const)("URL %s resolves to %s", (pathname, expected) => {
    (globalThis as any).window.location.pathname = pathname;
    expect(new LocaleProbe().language()).toBe(expected);
  });

  test("uses the html locale as a fallback and defaults to English", () => {
    (globalThis as any).document.documentElement.lang = "de-DE";
    expect(new LocaleProbe().language()).toBe("de");
    (globalThis as any).document.documentElement.lang = "";
    expect(new LocaleProbe().language()).toBe("en");
  });

  test.each([
    ["de-DE", "/en/checkout", "de"],
    ["en-GB", "/de/checkout", "en"],
    ["de-AT", "/checkout", "de"],
    ["fr-FR", "/fr/checkout", "en"],
  ])("direct and redirect payments use SDK locale %s on %s", async (locale, pathname, expected) => {
    window.location.pathname = pathname;
    window.location.href = "https://merchant.example" + pathname;
    const onComplete = jest.fn();
    const onError = jest.fn();
    const options = {
      processorUrl: "https://processor.example",
      sessionId: "session",
      locale,
      onComplete,
      onError,
    };
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ paymentReference: "payment" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ paymentReference: "payment", txnSecret: "https://psp.example/redirect" }),
      } as Response);

    await new Invoice(options, {}).submit();
    expect(fetchMock.mock.calls[0][0]).toBe("https://processor.example/directPayment");
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string).lang).toBe(expected);
    expect(onComplete).toHaveBeenCalledWith({ isSuccess: true, paymentReference: "payment" });

    await new Paypal(options, {}).submit();
    expect(fetchMock.mock.calls[1][0]).toBe("https://processor.example/redirectPayment");
    expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string).lang).toBe(expected);
    expect(window.location.href).toBe("https://psp.example/redirect");
    expect(onError).not.toHaveBeenCalled();
  });
});
