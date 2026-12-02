import { getConfig } from "../config/config";
import type { HealthCheckResult } from "@commercetools/connect-payments-sdk";

export function novalnetApiUrl(endpoint: string): string {
  const base = new URL(getConfig().novalnetBaseUrl);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) {
    throw new Error("Invalid Novalnet API base URL");
  }
  return base.href.replace(/\/+$/, "") + "/" + endpoint.replace(/^\/+/, "");
}

export async function healthCheckNovalnet(): Promise<HealthCheckResult> {
  const name = "Novalnet API";
  const config = getConfig();
  if (!config.novalnetPrivateKey || !config.novalnetPublicKey) {
    return { name, status: "DOWN", message: "Novalnet credentials are missing", details: { reason: "missing_credentials" } };
  }
  try {
    const response = await fetch(novalnetApiUrl("merchant/details"), {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-NN-Access-Key": Buffer.from(config.novalnetPrivateKey).toString("base64"),
      },
      body: JSON.stringify({ merchant: { signature: config.novalnetPublicKey }, custom: { lang: "EN" } }),
      signal: AbortSignal.timeout(Math.max(1, config.healthCheckTimeout - 100)),
    });
    if (!response.ok) {
      return { name, status: "DOWN", message: "Novalnet HTTP check failed", details: { httpStatus: response.status } };
    }
    const result = await response.json();
    if (result?.result?.status !== "SUCCESS" || result?.result?.status_code !== 100) {
      return { name, status: "DOWN", message: "Novalnet rejected the merchant check", details: { reason: "api_rejected" } };
    }
    return { name, status: "UP", message: "Novalnet merchant check succeeded" };
  } catch {
    return { name, status: "DOWN", message: "Novalnet API check failed", details: { reason: "connection_or_response_error" } };
  }
}
