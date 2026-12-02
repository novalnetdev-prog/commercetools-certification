import { FastifyInstance } from "fastify";
import * as Server from "../src/server/server";
import { registerShutdownHandlers, start } from "../src/main";

jest.mock("../src/libs/logger", () => ({
  log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));
afterEach(() => jest.restoreAllMocks());

test.each(["unhandledRejection", "uncaughtException", "SIGTERM", "SIGINT"])("shutdown on %s closes the server and exits appropriately", async (event) => {
  const listeners: Record<string, (...args: any[]) => void> = {};
  jest.spyOn(process, "on").mockImplementation(((name: string, fn: any) => { listeners[name] = fn; return process; }) as any);
  const exit = jest.spyOn(process, "exit").mockImplementation((() => undefined) as any);
  const close = jest.fn(async () => {});
  const original = process.exitCode;
  try {
    process.exitCode = undefined;
    const shutdown = registerShutdownHandlers(() => ({ close } as unknown as FastifyInstance));
    expect(Object.keys(listeners)).toEqual(expect.arrayContaining(["unhandledRejection", "uncaughtException", "SIGTERM", "SIGINT"]));
    listeners[event](new Error("private failure"));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(event === "unhandledRejection" || event === "uncaughtException" ? 1 : 0);
    await shutdown(event);
    expect(close).toHaveBeenCalledTimes(1);
  } finally { process.exitCode = original; }
});
test("close failure leads to nonzero exit", async () => {
  jest.spyOn(process, "on").mockReturnValue(process);
  const exit = jest.spyOn(process, "exit").mockImplementation((() => undefined) as any);
  const original = process.exitCode;
  try {
    const shutdown = registerShutdownHandlers(() => ({ close: async () => { throw new Error("unable"); } } as unknown as FastifyInstance));
    await shutdown("SIGTERM");
    expect(exit).toHaveBeenCalledWith(1);
  } finally { process.exitCode = original; }
});

test("startup listens on the expected address, and failed listen initiates shutdown", async () => {
  jest.spyOn(process, "on").mockReturnValue(process);
  const exit = jest.spyOn(process, "exit").mockImplementation((() => undefined) as any);
  const listen = jest.fn(async () => {});
  const close = jest.fn(async () => {});
  jest.spyOn(Server, "setupFastify").mockResolvedValue({ listen, close } as any);
  const previous = process.exitCode;
  try {
    await start();
    expect(listen).toHaveBeenCalledWith({ port: 8080, host: "0.0.0.0" });
    listen.mockRejectedValueOnce(new Error("Port busy"));
    await start();
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  } finally { process.exitCode = previous; }
});
