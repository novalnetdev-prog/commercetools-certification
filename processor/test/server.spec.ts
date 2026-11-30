import { setupFastify } from "../src/server/server";
import { config } from "../src/config/config";

jest.mock("../src/libs/logger", () => ({
  log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));
afterEach(() => jest.restoreAllMocks());

test("real Fastify server registers protected processor and operations routes", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue(new Response("Unauthorized", { status: 401 }));
  const previous = config.loggerLevel;
  config.loggerLevel = "silent";
  const server = await setupFastify();
  try {
    await server.ready();
    expect((await server.inject({ method: "POST", url: "/getCreditcardConfig" })).statusCode).toBe(401);
    expect((await server.inject({ method: "POST", url: "/getCustomerAddress" })).statusCode).toBe(401);
    expect((await server.inject("/operations/config")).statusCode).toBe(401);
    expect((await server.inject("/operations/status")).statusCode).toBe(401);
    const options = await server.inject({ method: "OPTIONS", url: "/getCreditcardConfig", headers: { origin: "https://shop.example", "access-control-request-method": "POST", "access-control-request-headers": "X-Session-ID" } });
    expect(options.statusCode).toBe(204);
    expect(options.headers["access-control-allow-headers"]).toMatch(/X-Session-ID/i);
  } finally {
    await server.close();
    config.loggerLevel = previous;
  }
});
