import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { operationsRoute } from "../src/routes/operation.route";
import { requestContextPlugin } from "../src/libs/fastify/context/context";

jest.mock("../src/libs/logger", () => ({ log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));

let app: FastifyInstance;
let service: any;
const hook = {
  authenticate: () => async (req: FastifyRequest, res: FastifyReply) => {
    if (!req.headers["x-session-id"]) return res.code(401).send({ message: "Missing session" });
  },
};
const jwtHook = {
  authenticate: () => async (req: FastifyRequest, res: FastifyReply) => {
    if (!req.headers.authorization) return res.code(401).send({ message: "Missing authorization" });
  },
};
const sessionHeaders = { "x-session-id": "valid" };
const authHeader = { authorization: "Bearer test" };

beforeEach(async () => {
  service = {
    config: jest.fn(async () => ({})),
    status: jest.fn(async () => ({ status: "OK", timestamp: "now", version: "1.0.0", checks: [{ name: "Novalnet API", status: "UP" }] })),
    getSupportedPaymentComponents: jest.fn(async () => ({ components: [{ type: "Invoice" }] })),
    modifyPayment: jest.fn(async () => ({ outcome: "approved", paymentReference: "payment" })),
  };
  app = Fastify();
  await app.register(requestContextPlugin);
  await app.register(operationsRoute, { prefix: "/operations", sessionHeaderAuthHook: hook, jwtAuthHook: jwtHook, oauth2AuthHook: jwtHook, authorizationHook: { authorize: () => async () => {} }, paymentService: service } as any);
});
afterEach(async () => { await app.close(); });

test("operation endpoints enforce authentication and return expected DTOs", async () => {
  expect((await app.inject("/operations/config")).statusCode).toBe(401);
  expect((await app.inject({ url: "/operations/config", headers: sessionHeaders })).json()).toEqual({});
  for (const url of ["/operations/status", "/operations/payment-components"]) {
    expect((await app.inject(url)).statusCode).toBe(401);
    expect((await app.inject({ url, headers: authHeader })).statusCode).toBe(200);
  }
  const input = { method: "POST" as const, url: "/operations/payment-intents/payment", payload: { actions: [{ action: "cancelPayment" }] } };
  expect((await app.inject(input)).statusCode).toBe(401);
  expect((await app.inject({ ...input, headers: authHeader })).json()).toMatchObject({ outcome: "approved" });
  service.modifyPayment.mockRejectedValueOnce(new Error("Invalid amount"));
  expect((await app.inject({ ...input, headers: authHeader })).json()).toMatchObject({ message: "Invalid amount" });
});
