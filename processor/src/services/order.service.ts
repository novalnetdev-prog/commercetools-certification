import { projectApiRoot } from "../utils/ct-client";
import { log } from "../libs/logger";

export async function getOrderByOrderNumber(
  orderNumber: string,
): Promise<any | null> {
  try {
    const response = await projectApiRoot
      .orders()
      .withOrderNumber({ orderNumber })
      .get()
      .execute();
    return response.body;
  } catch (error) {
    const statusCode = (error as { statusCode?: number })?.statusCode;
    if (statusCode === 404) {
      log.info("[REDIRECT_DEBUG] Session order number not found");
    } else {
      log.warn("Order number lookup failed", { statusCode });
    }
    return null;
  }
}

export async function getOrderIdFromOrderNumber(
  orderNumber: string,
): Promise<string | null> {
  const order = await getOrderByOrderNumber(orderNumber);
  return order?.id ?? null;
}
