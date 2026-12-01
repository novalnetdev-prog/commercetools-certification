import { SessionHeaderAuthenticationHook } from "@commercetools/connect-payments-sdk";
import { loadRedirectState, merchantRedirect, verifyRedirect } from "../utils/redirect-state";
import {
  FastifyInstance,
  FastifyPluginOptions,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import { getCartIdFromContext } from "../libs/fastify/context/context";
import {
  PaymentRequestSchema,
  PaymentRequestSchemaDTO,
  PaymentResponseSchema,
  PaymentResponseSchemaDTO,
} from "../dtos/novalnet-payment.dto";
import { CheckoutPaymentError, NovalnetPaymentService } from "../services/novalnet-payment.service";
import { log } from "../libs/logger";
import { getConfig } from "../config/config";
import { Buffer } from "node:buffer";
import JSONbig from "json-bigint";
import { isIP } from "node:net";


type PaymentRoutesOptions = {
  paymentService: NovalnetPaymentService;
  sessionHeaderAuthHook: SessionHeaderAuthenticationHook;
};
function customerIpFromRequest(request: FastifyRequest): string | undefined {
  const forwarded = request.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  if (first && isIP(first)) return first;
  return isIP(request.ip) ? request.ip : undefined;
}
export const paymentRoutes = async (
  fastify: FastifyInstance,
  opts: FastifyPluginOptions & PaymentRoutesOptions,
) => {
  fastify.get<{ Querystring: { paymentMethod: string; lang?: "en" | "de" } }>(
    "/paymentFeatures",
    {
      preHandler: [opts.sessionHeaderAuthHook.authenticate()],
      schema: { querystring: { type: "object", required: ["paymentMethod"], properties: {
        paymentMethod: { type: "string", enum: ["CREDITCARD", "DIRECT_DEBIT_SEPA", "GUARANTEED_DIRECT_DEBIT_SEPA", "DIRECT_DEBIT_ACH", "GUARANTEED_INVOICE"] },
        lang: { type: "string", enum: ["en", "de"] },
      }, additionalProperties: false } },
    },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      return opts.paymentService.getPaymentFeatures(request.query.paymentMethod, request.query.lang ?? "en");
    },
  );

  fastify.post<{ Body: { paymentMethod: string; savedPaymentId: string } }>(
    "/deleteSavedPayment",
    {
      preHandler: [opts.sessionHeaderAuthHook.authenticate()],
      schema: {
        body: {
          type: "object",
          required: ["paymentMethod", "savedPaymentId"],
          properties: {
            paymentMethod: { type: "string", enum: ["CREDITCARD", "DIRECT_DEBIT_SEPA", "GUARANTEED_DIRECT_DEBIT_SEPA", "DIRECT_DEBIT_ACH"] },
            savedPaymentId: { type: "string", pattern: "^[a-f0-9]{64}$" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      try {
        await opts.paymentService.deleteSavedPayment(request.body.paymentMethod, request.body.savedPaymentId);
        return reply.code(204).send();
      } catch (error) {
        if (error instanceof CheckoutPaymentError) {
          return reply.code(400).send({ message: error.message });
        }
        throw error;
      }
    },
  );

  fastify.post<{
    Body: PaymentRequestSchemaDTO;
    Reply: PaymentResponseSchemaDTO;
  }>(
    "/directPayment",
    {
      preHandler: [opts.sessionHeaderAuthHook.authenticate()],
      schema: {
        body: PaymentRequestSchema,
        response: {
          200: PaymentResponseSchema,
        },
      },
    },
    async (request, reply) => {
      try {
        log.info("Direct payment request received", {
          paymentMethod: request.body?.paymentMethod?.type,
          paymentOutcome: request.body?.paymentOutcome,
        });

        const resp = await opts.paymentService.createDirectPayment({
          data: request.body,
          customerIp: customerIpFromRequest(request),
        });

        log.info("Direct payment response", {
          transactionStatus: resp?.transactionStatus,
          paymentReference: resp?.paymentReference,
        });

        if (resp?.transactionStatus === "FAILURE") {
          log.error("Direct payment failed", {
            transactionStatus: resp?.transactionStatus,
            transactionStatusText: resp?.transactionStatusText,
          });

          return reply.code(200).send(resp);
        }

        return reply.code(200).send(resp);
      } catch (error) {
        log.error("Direct payment processing error", {
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        });

        return reply.code(error instanceof CheckoutPaymentError ? 200 : 500).send({
          paymentReference: "",
          transactionStatus: "FAILURE",
          transactionStatusText: error instanceof CheckoutPaymentError
            ? error.message
            : "Payment processing failed",
        });
      }
    }
  );

  fastify.post<{
    Body: PaymentRequestSchemaDTO;
    Reply: PaymentResponseSchemaDTO;
  }>(
    "/redirectPayment",
    {
      preHandler: [opts.sessionHeaderAuthHook.authenticate()],

      schema: {
        body: PaymentRequestSchema,
        response: {
          200: PaymentResponseSchema,
        },
      },
    },
    async (request, reply) => {
      try {
          log.info("Redirect payment request received", {
          paymentMethod: request.body?.paymentMethod?.type,
          paymentOutcome: request.body?.paymentOutcome,
        });
        const resp = await opts.paymentService.createRedirectPayment({
          data: request.body,
          customerIp: customerIpFromRequest(request),
        });
        log.info("Redirect payment response", {
          transactionStatus: resp?.transactionStatus,
          paymentReference: resp?.paymentReference,
        });
        return reply.status(200).send(resp);
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "Unknown error";
        log.error("Error details:", {
          message: errorMessage,
          stack: error instanceof Error ? error.stack : undefined,
          name: error instanceof Error ? error.name : undefined,
        });
        return reply.status(error instanceof CheckoutPaymentError ? 200 : 500).send({
          paymentReference: "",
          transactionStatus: "FAILURE",
          transactionStatusText: error instanceof CheckoutPaymentError
            ? error.message : "Payment initialization failed",
        });
      }
    },
  );

  fastify.get("/success", async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer");
    try {
      const state = await loadRedirectState(query.state);
      if (!state) return reply.code(400).send("Invalid payment return.");
      const matched = verifyRedirect(state, query);
      log.info("Redirect checksum verification", { eventType: "PAYMENT", tid: typeof query.tid === "string" && /^\d+$/.test(query.tid) ? query.tid : undefined, matched });
      if (!matched) return reply.code(400).send("Payment verification failed.");
      const result = await opts.paymentService.transactionUpdate({
        data: { interfaceId: query.tid, ctPaymentId: state.paymentId, pspReference: state.pspReference, lang: state.lang },
      });
      const orderId = state.checkoutRecoveryUrl
        ? await opts.paymentService.resolveRedirectConfirmationOrder(
          state.paymentId, state.pspReference, state.futureOrderNumber,
        )
        : result?.orderId;
      return reply.code(302).redirect(merchantRedirect(state, { orderId }));
    } catch {
      log.error("Redirect payment verification or synchronization failed");
      return reply.code(400).send("Payment processing failed");
    }
  });

  fastify.get("/failure", async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer");
    try {
      const state = await loadRedirectState(query.state);
      if (!state) return reply.code(400).send("Invalid payment return.");
      const verifiedTid = state.tid || (verifyRedirect(state, query) ? String(query.tid) : undefined);
      if (verifiedTid) {
        try {
          await opts.paymentService.verifyRedirectFailure(state.paymentId, state.pspReference, verifiedTid, state.lang);
        } catch {
          log.warn("Failure redirect could not be verified; awaiting webhook");
        }
      }
      return reply.code(302).redirect(merchantRedirect(state, { failed: true }));
    } catch {
      log.error("Payment failure return could not be resolved");
      return reply.code(400).send("Invalid payment return.");
    }
  });

fastify.post<{ Body: any }>(
  "/novalnletWebhook",
  {
    config: {
      rawBody: true,
    },
  },
  async (req, reply) => {
    try {

      const rawBody =
        typeof req.rawBody === "string"
          ? req.rawBody
          : Buffer.isBuffer(req.rawBody)
            ? req.rawBody.toString("utf8")
            : JSON.stringify(req.body);
      
      const parsedBody = JSONbig({ storeAsString: true }).parse(rawBody);

      const responseData: Record<string, any>[] = Array.isArray(parsedBody)
        ? parsedBody
        : [parsedBody];

      if (!responseData.length || !responseData[0]) {

        log.error("Webhook received empty payload");

        return reply.code(400).send({
          success: false,
          message: "Empty webhook payload",
        });
      }

      const webhook: Record<string, any> = responseData[0];

      const serviceResponse = await opts.paymentService.createWebhook(
        responseData,
        req,
      );

      log.info("Webhook processed successfully", {
        eventType: webhook.event?.type,
        tid: webhook.transaction?.tid,
      });

      return reply.code(200).send({
        success: true,
        data: serviceResponse,
      });

    } catch (error) {

      const message =
        error instanceof Error
          ? error.message
          : "Unknown webhook error";

      log.error("Webhook processing failed", {
        message,
        stack: error instanceof Error ? error.stack : undefined,
      });

      if (message.includes("Checksum validation failed")) {
        return reply.code(400).send({
          success: false,
          message,
        });
      }

      if (message.includes("Unauthorized access")) {
        return reply.code(403).send({ message });
      }

      if (
        message.includes("Missing") ||
        message.includes("Invalid webhook payload")
      ) {
        return reply.code(400).send({
          success: false,
          message,
        });
      }

      return reply.code(500).send({
        success: false,
        message: "Internal server error",
      });
    }
  },
);

  fastify.post("/getCreditcardConfig", { preHandler: [opts.sessionHeaderAuthHook.authenticate()] }, async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const config = getConfig();
  
    const clientKey = String(
      config?.novalnetClientkey ?? "",
    );
  
    const inline = String(
      config?.novalnet_CREDITCARD_DisplayInline ?? "0",
    );
  
    return reply.code(200).send({
      paymentReference: clientKey,
      inline,
    });
  });

  fastify.post<{ Body: PaymentRequestSchemaDTO }>(
    "/getCustomerAddress",
    { preHandler: [opts.sessionHeaderAuthHook.authenticate()] },
    async (
      req: FastifyRequest<{ Body: PaymentRequestSchemaDTO }>,
      reply: FastifyReply,
    ) => {
      reply.header("Cache-Control", "no-store");
      const cartId = getCartIdFromContext();
      const resp = await opts.paymentService.getCustomerAddress({
        data: req.body,
        cartId,
      } as any);
      return reply.code(200).send(resp);
    },
  );
};
