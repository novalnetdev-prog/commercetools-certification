import { CustomObjectService } from "../src/services/ct-custom-object.service";

jest.mock("../src/utils/custom-fields", () => ({
  apiRoot: {
    customObjects: () => ({
      get: (request: unknown) => ({ execute: () => mockGet(request) }),
      post: (request: unknown) => ({ execute: () => mockPost(request) }),
    }),
  },
}));

const mockGet = jest.fn();
const mockPost = jest.fn();
const service = new CustomObjectService();
const resource = { id: "object", version: 1, container: "nn-private-data", key: "payment", value: { tid: "123" } };

beforeEach(() => jest.resetAllMocks());

test("loads the exact container and key", async () => {
  mockGet.mockResolvedValue({ body: { results: [resource] } });
  expect(await service.get(resource.container, resource.key)).toEqual(resource);
  expect(mockGet).toHaveBeenCalledWith({ queryArgs: { where: 'container="nn-private-data" and key="payment"', limit: 1 } });
});

test("returns null for missing records and request errors", async () => {
  mockGet.mockResolvedValueOnce({ body: { results: [] } }).mockRejectedValueOnce(new Error("not found"));
  expect(await service.findByContainerAndKey(resource.container, resource.key)).toBeNull();
  expect(await service.get(resource.container, resource.key)).toBeNull();
});

test.each(["create", "upsert"] as const)("%s sends the requested container, key and value", async (method) => {
  mockPost.mockResolvedValue({ body: resource });
  expect(await service[method](resource.container, resource.key, resource.value)).toEqual({ body: resource });
  expect(mockPost).toHaveBeenCalledWith({ body: { container: resource.container, key: resource.key, value: resource.value } });
});
