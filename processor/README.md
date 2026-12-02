# Novalnet Payment Integration Processor

This module provides a backend service based on [commercetools Connect](https://docs.commercetools.com/connect) that processes payment operations initiated from commercetools Checkout and communicates with the Novalnet Payment Gateway.

The processor is responsible for creating payments, handling direct and redirect payment flows, processing webhooks, synchronizing commercetools Payments and Orders, and maintaining transaction history throughout the payment lifecycle.

## Features

- Direct payment processing
- Redirect payment processing
- Authorization and Payment modes
- Configurable minimum amount for authorization
- Guaranteed payment validation
- Webhook handling
- Localized transaction comments (English and German)


---

## Running the Application

Configuration is loaded from:

```
processor/src/config/config.ts
```

using environment variables supplied through:

- `connect.yaml`
- commercetools Connect deployment configuration

The commercetools API Client must include the following scopes.

- `manage_payments`
- `manage_orders`
- `manage_types`
- `view_types`
- `manage_checkout_payment_intents`
- `view_sessions`
- `introspect_oauth_tokens`

---

## Authentication

The processor supports multiple authentication mechanisms.

- `oauth2`
- `session`
- `jwt`

### OAuth2

The connector authenticates with commercetools using OAuth2 credentials configured through Connect.

For details refer to the commercetools OAuth documentation.

### Session

The connector relies on commercetools Session Service to exchange information between the Enabler and Processor.

Example:

```http
POST https://session.<region>.commercetools.com/<project-key>/sessions
Authorization: Bearer <token>

{
  "cart": {
    "cartRef": {
      "id": "<cart-id>"
    }
  },
  "metadata": {
    "allowedPaymentMethods": [
      "CREDITCARD",
      "PAYPAL",
      "DIRECT_DEBIT_SEPA"
    ]
  }
}
```

The returned Session ID must be supplied as:

```
x-session-id
```

### JWT

For local development:

```bash
docker compose up -d
```

Obtain a JWT:

```bash
curl http://localhost:9000/jwt/token
```

Use:

```
Authorization: Bearer <token>
```

---

# Configuration

The processor is configured through `connect.yaml`.

## commercetools Configuration

| Variable | Description |
|-----------|-------------|
| `CTP_PROJECT_KEY` | commercetools Project Key |
| `CTP_CLIENT_ID` | API Client ID |
| `CTP_CLIENT_SECRET` | API Client Secret |
| `CTP_AUTH_URL` | Authentication endpoint |
| `CTP_API_URL` | API endpoint |
| `CTP_CHECKOUT_URL` | Checkout API endpoint for the project region (required) |
| `CTP_SESSION_URL` | Session service |
| `CTP_JWKS_URL` | JWT key endpoint |
| `CTP_JWT_ISSUER` | JWT issuer |

## Novalnet Credentials

| Variable | Description |
|-----------|-------------|
| `NOVALNET_PRODUCT_ACTIVATION_KEY` | Merchant Signature |
| `NOVALNET_PAYMENT_ACCESS_KEY` | Access Key |
| `NOVALNET_TARIFF_KEY` | Tariff ID |
| `NOVALNET_CLIENT_KEY` | Client Key |
| `NOVALNET_WEBHOOK_TEST_MODE` | Webhook Test Mode |
| `NOVALNET_API_BASE_URL` | HTTPS API base URL including /v2 (defaults to https://payport.novalnet.de/v2) |
| `NOVALNET_WEBHOOK_HOST` | Webhook source DNS hostname (defaults to pay-nn.de) |
| `NOVALNET_TRANSACTION_CUSTOM_TYPE_KEY` | Transaction comment Type key |
| `NOVALNET_ORDER_CUSTOM_TYPE_KEY` | Order comment Type key |
| `MERCHANT_RETURN_URL` | Trusted fallback storefront checkout URL (where the Checkout Browser SDK is mounted) |

The processor uses an internal log level of `info` and a health check timeout of 5000 milliseconds, defined in `src/config/config.ts`.

## Payment Method Configuration

Every payment method supports its own configuration.

| Variable | Purpose |
|-----------|----------|
| `*_TEST_MODE` | Enable Test Mode |
| `*_PAYMENT_ACTION` | Payment or Authorization |
| `*_PAYMENT_ACTION_MINIMUM_AMOUNT` | Minimum Authorization Amount |
| `*_DUE_DATE` | Due date for Invoice/SEPA |
| `*_FORCE_NON_GUARANTEED_PAYMENT` | Guaranteed payment fallback |
| `NOVALNET_CREDITCARD_ENFORCE_3D_SECURE_PAYMENT_OUTSIDE_EU` | Force 3D Secure |
| `NOVALNET_CREDITCARD_DISPLAY_INLINE_CREDITCARD_FORM` | Inline Card Form |

Example:

```
NOVALNET_SEPA_PAYMENT_ACTION=authorize
NOVALNET_SEPA_PAYMENT_ACTION_MINIMUM_AMOUNT=10000
```

---
