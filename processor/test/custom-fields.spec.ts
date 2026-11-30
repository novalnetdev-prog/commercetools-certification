import { config } from "../src/config/config";
import { initCustomTypes, createTransactionCommentsType } from "../src/utils/custom-fields";

jest.mock("../src/libs/logger", () => ({ log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));
jest.mock("../src/utils/ct-client", () => ({ projectApiRoot: {
  types: () => ({
    withKey: ({ key }: any) => ({
      get: () => ({ execute: () => mockGet(key) }),
      post: ({ body }: any) => ({ execute: () => mockUpdate(key, body) }),
    }),
    post: ({ body }: any) => ({ execute: () => mockCreate(body) }),
  }),
} }));
const mockGet = jest.fn();
const mockUpdate = jest.fn();
const mockCreate = jest.fn();
const original = { ...config };
beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(config, original);
});
afterEach(() => jest.restoreAllMocks());

test("post-deploy creates missing Types using configured keys", async () => {
  config.transactionCustomTypeKey = "existing-merchant-tx";
  config.orderCustomTypeKey = "existing-merchant-order";
  mockGet.mockRejectedValue({ statusCode: 404 });
  mockCreate.mockResolvedValue({});
  await initCustomTypes();
  expect(mockCreate).toHaveBeenCalledTimes(2);
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ key: "existing-merchant-tx", resourceTypeIds: ["transaction"] }));
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ key: "existing-merchant-order", resourceTypeIds: ["order"] }));
});

test("shared Types are reused and only missing comment fields are added", async () => {
  mockGet.mockImplementation(async (key) => ({ body: { version: 7, resourceTypeIds: key === config.transactionCustomTypeKey ? ["transaction"] : ["order"], fieldDefinitions: [{ name: "existingField", type: { name: "String" } }] } }));
  mockUpdate.mockResolvedValue({});
  await initCustomTypes();
  expect(mockCreate).not.toHaveBeenCalled();
  expect(mockUpdate).toHaveBeenCalledWith(config.transactionCustomTypeKey, { version: 7, actions: [{ action: "addFieldDefinition", fieldDefinition: expect.objectContaining({ name: "transactionComments", required: false }) }] });
  expect(mockUpdate).toHaveBeenCalledWith(config.orderCustomTypeKey, { version: 7, actions: [{ action: "addFieldDefinition", fieldDefinition: expect.objectContaining({ name: "paymentComments" }) }] });
});

test("existing compatible field is not overwritten and incompatible Types fail", async () => {
  mockGet.mockResolvedValueOnce({ body: { resourceTypeIds: ["transaction"], fieldDefinitions: [{ name: "transactionComments", type: { name: "String" }, required: false }] } });
  await createTransactionCommentsType();
  expect(mockCreate).not.toHaveBeenCalled();
  expect(mockUpdate).not.toHaveBeenCalled();
  mockGet.mockResolvedValueOnce({ body: { resourceTypeIds: ["order"], fieldDefinitions: [] } });
  await expect(createTransactionCommentsType()).rejects.toThrow("incompatible resource type");
  mockGet.mockResolvedValueOnce({ body: { resourceTypeIds: ["transaction"], fieldDefinitions: [{ name: "transactionComments", type: { name: "Number" } }] } });
  await expect(createTransactionCommentsType()).rejects.toThrow("incompatible comment field");
  mockGet.mockRejectedValueOnce({ statusCode: 403 });
  await expect(createTransactionCommentsType()).rejects.toEqual({ statusCode: 403 });
});

test("concurrent Type creation is retried after conflict", async () => {
  mockGet.mockRejectedValueOnce({ statusCode: 404 }).mockResolvedValueOnce({ body: { resourceTypeIds: ["transaction"], fieldDefinitions: [{ name: "transactionComments", type: { name: "String" } }] } });
  mockCreate.mockRejectedValueOnce({ statusCode: 409 });
  await createTransactionCommentsType();
  expect(mockGet).toHaveBeenCalledTimes(2);
});
