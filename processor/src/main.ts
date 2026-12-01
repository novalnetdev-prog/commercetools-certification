import * as dotenv from "dotenv";
dotenv.config();

import type { FastifyInstance } from "fastify";
import { log } from "./libs/logger";

export function registerShutdownHandlers(getServer: () => FastifyInstance | undefined) {
  let shuttingDown = false;
  const shutdown = async (event: string, error?: unknown) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const fatal = event === "unhandledRejection" || event === "uncaughtException" || event === "startup";
    if (fatal) {
      log.error("Processor fatal error", {
        event,
        errorType: error instanceof Error ? error.name : typeof error,
        stackFrames: error instanceof Error ? error.stack?.split("\n").slice(1).filter((line) => /^\s+at /.test(line)) : undefined,
      });
      process.exitCode = 1;
    } else {
      log.info("Processor shutting down", { event });
    }
    const timer = setTimeout(() => process.exit(1), 10000);
    timer.unref();
    try {
      await getServer()?.close();
    } catch {
      log.error("Processor graceful shutdown failed");
      process.exitCode = 1;
    } finally {
      clearTimeout(timer);
      process.exit(process.exitCode ?? 0);
    }
  };
  process.on("unhandledRejection", (error) => { void shutdown("unhandledRejection", error); });
  process.on("uncaughtException", (error) => { void shutdown("uncaughtException", error); });
  process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
  process.on("SIGINT", () => { void shutdown("SIGINT"); });
  return shutdown;
}

export async function start() {
  let server: FastifyInstance | undefined;
  const shutdown = registerShutdownHandlers(() => server);
  try {
    log.info("[startup] Initializing Novalnet processor service");
    const { setupFastify } = await import("./server/server");
    server = await setupFastify();
    await server.listen({ port: 8080, host: "0.0.0.0" });
    log.info("[startup] Server listening on 0.0.0.0:8080");
  } catch (error) {
    await shutdown("startup", error);
  }
}

if (require.main === module) void start();
