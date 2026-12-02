describe("Novalnet payment configuration", () => {
  test("uses internal logger and health check defaults", () => {
    jest.isolateModules(() => {
      const { config } = require("../src/config/config");
      expect(config.loggerLevel).toBe("info");
      expect(config.healthCheckTimeout).toBe(5000);
    });
  });

  test.each(["0", "1"])("MB WAY test mode is loaded from the existing environment setting (%s)", (value) => {
    const previous = process.env.NOVALNET_MBWAY_TEST_MODE;
    try {
      process.env.NOVALNET_MBWAY_TEST_MODE = value;
      jest.isolateModules(() => {
        const { config } = require("../src/config/config");
        expect(config.novalnet_MBWAY_TestMode).toBe(value);
      });
    } finally {
      if (previous === undefined) delete process.env.NOVALNET_MBWAY_TEST_MODE;
      else process.env.NOVALNET_MBWAY_TEST_MODE = previous;
    }
  });
});
