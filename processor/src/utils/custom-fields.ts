import { FieldDefinition, ResourceTypeId, TypeUpdateAction } from "@commercetools/platform-sdk";
import { projectApiRoot } from "./ct-client";
import { getConfig } from "../config/config";
import { log } from "../libs/logger";

function statusCode(error: unknown): number | undefined {
  return (error as { statusCode?: number })?.statusCode;
}

async function ensureType(key: string, resourceType: ResourceTypeId, name: string, field: FieldDefinition): Promise<void> {
  const types = projectApiRoot.types();
  const root = types.withKey({ key });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let existing;
      try {
        existing = (await root.get().execute()).body;
      } catch (error) {
        if (statusCode(error) !== 404) throw error;
        await types.post({ body: {
          key, name: { en: name }, resourceTypeIds: [resourceType], fieldDefinitions: [field],
        } }).execute();
        return;
      }
      if (!existing.resourceTypeIds.includes(resourceType)) {
        throw new Error("Configured Custom Type has an incompatible resource type: " + key);
      }
      const current = existing.fieldDefinitions.find((item) => item.name === field.name);
      if (current) {
        if (current.type.name !== field.type.name || current.required) {
          throw new Error("Configured Custom Type has an incompatible comment field: " + key);
        }
        return;
      }
      const actions: TypeUpdateAction[] = [{ action: "addFieldDefinition", fieldDefinition: field }];
      await root.post({ body: { version: existing.version, actions } }).execute();
      log.info("Custom Type comment field added", { key });
      return;
    } catch (error) {
      if (statusCode(error) !== 409 && statusCode(error) !== 400 || attempt === 2) throw error;
    }
  }
}

export const createTransactionCommentsType = async () => ensureType(
  getConfig().transactionCustomTypeKey, "transaction", "Novalnet Transaction Comments",
  { name: "transactionComments", label: { en: "Transaction Comments" }, type: { name: "String" }, required: false },
);

export const createOrderPaymentCommentsType = async () => ensureType(
  getConfig().orderCustomTypeKey, "order", "Order Payment Comments",
  { name: "paymentComments", label: { en: "Payment Comments" }, type: { name: "String" }, required: false },
);

export const initCustomTypes = async () => {
  await createTransactionCommentsType();
  await createOrderPaymentCommentsType();
};

export { projectApiRoot as apiRoot };
