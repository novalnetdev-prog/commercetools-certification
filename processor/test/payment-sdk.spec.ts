import { getPaymentSDK, AppLogger } from "../src/payment-sdk";
import { log } from "../src/libs/logger";

jest.mock("../src/libs/logger", () => ({
  log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));
afterEach(() => jest.restoreAllMocks());

test("SDK uses a singleton and logger forwards all supported levels", () => {
  expect(getPaymentSDK()).toBe(getPaymentSDK());
  expect(getPaymentSDK().ctCartService).toBeDefined();
  const logger = new AppLogger();
  logger.debug({}, "debug");
  logger.info({}, "info");
  logger.warn({}, "warning");
  logger.error({}, "error");
  expect(log.debug).toHaveBeenCalledWith("debug", {});
  expect(log.info).toHaveBeenCalledWith("info", {});
  expect(log.warn).toHaveBeenCalledWith("warning", {});
  expect(log.error).toHaveBeenCalledWith("error", {});
});
