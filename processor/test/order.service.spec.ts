import { getOrderIdFromOrderNumber } from "../src/services/order.service";

jest.mock("../src/libs/logger", () => ({ log: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));
jest.mock("../src/utils/ct-client", () => ({ projectApiRoot: {
  orders: () => ({ withOrderNumber: ({ orderNumber }: any) => ({ get: () => ({ execute: () => mockOrder(orderNumber) }) }) }),
} }));
const mockOrder = jest.fn();
beforeEach(() => jest.resetAllMocks());

test("order lookup handles missing order", async () => {
  mockOrder.mockResolvedValueOnce({ body: { id: "order" } }).mockRejectedValueOnce(new Error("not found"));
  expect(await getOrderIdFromOrderNumber("one")).toBe("order");
  expect(await getOrderIdFromOrderNumber("two")).toBeNull();
});
