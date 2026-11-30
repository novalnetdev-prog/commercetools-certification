import { createApplicationLogger } from "@commercetools-backend/loggers";
import { defaultFieldsFormatter } from "@commercetools/connect-payments-sdk";
import { getRequestContext } from "../fastify/context/context";
import { config } from "../../config/config";

export const log = createApplicationLogger({
  level: config.loggerLevel === "fatal" ? "error" : config.loggerLevel === "trace" ? "debug" : config.loggerLevel === "silent" ? "info" : config.loggerLevel,
  silent: config.loggerLevel === "silent",
  formatters: [
    defaultFieldsFormatter({
      projectKey: config.projectKey,
      version: process.env.npm_package_version,
      name: process.env.npm_package_name,
      correlationId: () => getRequestContext().correlationId,
      pathTemplate: () => getRequestContext().pathTemplate,
      path: () => getRequestContext().path,
    }),
  ],
});
