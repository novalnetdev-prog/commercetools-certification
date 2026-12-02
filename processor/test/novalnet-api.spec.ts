import { config } from "../src/config/config";
import { healthCheckNovalnet, novalnetApiUrl } from "../src/utils/novalnet-api";

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
  jest.restoreAllMocks();
});

test("configurable URL, authentication, and safe Novalnet health results", async () => {
  config.novalnetBaseUrl = "https://sandbox.example/v2/";
  config.novalnetPublicKey = "signature";
  config.novalnetTariff = "tariff";
  const fetch = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(new Response(JSON.stringify({ result: { status: "SUCCESS", status_code: 100 }, merchant: { tariff: "another-tariff", auth_code: "dummy-secret", client_key: "dummy-client-key" } })))
    .mockResolvedValueOnce(new Response("error", { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ result: { status: "FAILURE", status_code: 100, status_text: "secret" } })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ result: { status: "SUCCESS", status_code: 101 } })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ result: { status: "SUCCESS" } })))
    .mockResolvedValueOnce(new Response("not JSON"))
    .mockRejectedValueOnce(new Error("secret"));
  expect(novalnetApiUrl("/payment")).toBe("https://sandbox.example/v2/payment");
  expect(await healthCheckNovalnet()).toEqual({ name: "Novalnet API", status: "UP", message: "Novalnet merchant check succeeded" });
  expect(fetch.mock.calls[0][0]).toBe("https://sandbox.example/v2/merchant/details");
  expect(fetch.mock.calls[0][1]?.method).toBe("POST");
  expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({ merchant: { signature: "signature" }, custom: { lang: "EN" } });
  expect((fetch.mock.calls[0][1]!.headers as any)["X-NN-Access-Key"]).toBe(Buffer.from(config.novalnetPrivateKey).toString("base64"));
  expect(await healthCheckNovalnet()).toMatchObject({ status: "DOWN", details: { httpStatus: 503 } });
  expect(await healthCheckNovalnet()).toMatchObject({ status: "DOWN", details: { reason: "api_rejected" } });
  expect(await healthCheckNovalnet()).toMatchObject({ status: "DOWN", details: { reason: "api_rejected" } });
  expect(await healthCheckNovalnet()).toMatchObject({ status: "DOWN", details: { reason: "api_rejected" } });
  expect(await healthCheckNovalnet()).toMatchObject({ status: "DOWN", details: { reason: "connection_or_response_error" } });
  expect(await healthCheckNovalnet()).toMatchObject({ status: "DOWN", details: { reason: "connection_or_response_error" } });
  config.novalnetPublicKey = "";
  expect(await healthCheckNovalnet()).toMatchObject({ status: "DOWN", details: { reason: "missing_credentials" } });
  config.novalnetBaseUrl = "http://example.com/v2";
  expect(() => novalnetApiUrl("payment")).toThrow("Invalid Novalnet API base URL");
});
