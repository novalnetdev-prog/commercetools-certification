/** @type {import('ts-jest').JestConfigWithTsJest} */

module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  setupFiles: ["./test/jest.setup.ts"],
  roots: ["<rootDir>/src", "<rootDir>/test"],
  coverageThreshold: { global: { lines: 75, statements: 75 } },
  collectCoverageFrom: ["src/**/*.ts", "!src/**/*.d.ts"],

  transform: {
    "^.+\\.tsx?$": "ts-jest",
    "^.+/node_modules/(cookie/dist|jose/dist/webapi)/.*\\.js$": [
      "ts-jest",
      {
        tsconfig: {
          allowJs: true,
          module: "CommonJS",
        },
        diagnostics: false,
      },
    ],
  },

  transformIgnorePatterns: [
    "/node_modules/(?!(cookie|jose)/)",
  ],
};
