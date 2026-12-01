import { runPostDeployScripts } from "../src/connectors/post-deploy";
import { initCustomTypes } from "../src/utils/custom-fields";

jest.mock("../src/utils/custom-fields", () => ({ initCustomTypes: jest.fn() }));
afterEach(() => jest.restoreAllMocks());

test("post-deploy initializes shared Custom Types and reports provisioning failure", async () => {
  const stdout = jest.spyOn(process.stdout, "write").mockReturnValue(true);
  const stderr = jest.spyOn(process.stderr, "write").mockReturnValue(true);
  const previous = process.exitCode;
  try {
    (initCustomTypes as jest.Mock).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Forbidden"));
    await runPostDeployScripts();
    expect(initCustomTypes).toHaveBeenCalledTimes(1);
    expect(stdout).toHaveBeenCalledWith(expect.stringContaining("completed successfully"));
    await runPostDeployScripts();
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("Forbidden"));
    expect(process.exitCode).toBe(1);
  } finally { process.exitCode = previous; }
});
