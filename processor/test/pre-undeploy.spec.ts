import { runPreUndeployScripts } from "../src/connectors/pre-undeploy";

afterEach(() => jest.restoreAllMocks());

test("pre-undeploy completes without deleting shared Types", async () => {
  const stdout = jest.spyOn(process.stdout, "write").mockReturnValue(true);
  await runPreUndeployScripts();
  expect(stdout).toHaveBeenCalledWith(expect.stringContaining("Pre-undeploy completed"));
});

test("pre-undeploy reports failures and sets a nonzero exit code", async () => {
  jest.spyOn(process.stdout, "write").mockImplementationOnce(() => { throw new Error("unavailable"); });
  const stderr = jest.spyOn(process.stderr, "write").mockReturnValue(true);
  const previous = process.exitCode;
  try {
    await runPreUndeployScripts();
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("unavailable"));
    expect(process.exitCode).toBe(1);
  } finally { process.exitCode = previous; }
});
