# Novalnet Payment Connector for commercetools

The <a href="https://www.novalnet.com/integration/novalnet-payment-connector-for-commercetools/"> **Novalnet Payment Connector** </a>  is a commercetools Connect application that integrates the Novalnet Payment Gateway with **commercetools Checkout**. It supports direct and redirect payment methods, authorization and payment flows, webhook processing, and automatic synchronization of Payments and Orders throughout the payment lifecycle.

The connector is built using the **commercetools Connect Payment SDK** and follows commercetools Connect deployment standards.

## Key features of commercetools Payment Connector integration
- Easy configuration for all payment methods
- One PCI DSS-certified payment platform for all payment services from checkout to collection
- One platform for all relevant payment types and related services
- Effortless configuration of risk management with fraud prevention
- 60+ risk & payment fraud detection modules to prevent defaults in real time 
- Clear overview of payment status from checkout to receivables
- Multilevel claims management with integrated handover to collection and various export functions for the accounting
- Comprehensive fraud prevention solution with more than 60 modules (Machine learning) 
- Reporting & analytics dashboards with multiple export options
-  Direct and Redirect payment flows 
- Credit Card 3D Secure support 
- One-click shopping enabled for commonly used payment types 
- On-hold transaction configuration for Credit Card, Direct Debit SEPA, Invoice , Guarantee Direct Debit Sepa ,Guarantee Invoice and PayPal 
- Allows merchants to configure a minimum transaction amount required to initiate payment authorization.
- Automatically validates whether a transaction meets the eligibility criteria for guaranteed payment processing.
- Supports webhook notifications and processing for major payment-related events 
- Enables deployment and integration of the payment connector through the commercetools Connect platform.


For detailed documentation and other technical inquiries, please send us an email at <a href="mailto:sales@novalnet.de"> sales@novalnet.de </a>

## Integrated payment methods
- Direct Debit SEPA
- Direct Debit ACH
- Credit/Debit Cards 
- Invoice 
- Prepayment
- Invoice with payment guarantee
- Direct Debit SEPA with payment guarantee
- iDEAL | Wero
- Przelewy24
- eps
- PayPal
- MB Way
- PostFinance Card
- PostFinance E-Finance
- Bancontact
- Multibanco
- Online bank transfer
- Alipay
- WeChat Pay
- Trustly
- Blik
- TWINT
- Pix                      
- Boleto                      
- Bizum 
- BANCOMAT Pay
- Kakao Pay                    
- Naver Pay                    

## commercetools Payment Connector Installation
Follow these steps to install the commercetools Payment Connector by Novalnet:

1. Log in to your <a href="https://identity.commercetools.com/"> commercetools Merchant Center </a>
2. Navigate to <a href="https://docs.commercetools.com/connect"> commercetools Connect </a> and install the Novalnet Connector.
3. Configure Product Activation Key and Payment access key in the shop admin panel
4. Enable & activate the preferred payment types in your shop admin panel


## Project Structure

```
.
├── enabler/
│   ├── src/
│   ├── test/
│   └── README.md
├── processor/
│   ├── src/
│   ├── test/
│   └── README.md
├── connect.yaml
├── docker-compose.yaml
└── README.md
```
## Connector configuration

See [connect.yaml](connect.yaml) for the complete and authoritative deployment configuration. Supply all required commercetools endpoints for the region of your project; no regional endpoint is selected automatically.

* **CTP_PROJECT_KEY** : The key identifying the commercetools Composable Commerce project.
* **CTP_AUTH_URL** : The URL used to authenticate with the commercetools platform and generate the OAuth 2.0 access token required for API requests. Example: https://auth.europe-west1.gcp.commercetools.com.
* **CTP_API_URL** : The base URL for accessing the commercetools Composable Commerce API. Example: https://api.europe-west1.gcp.commercetools.com.
* **CTP_SESSION_URL** : The URL used to create sessions in the commercetools platform. The connector uses these sessions to exchange information between the enabler and processor. Example: https://session.europe-west1.gcp.commercetools.com.
* **CTP_CHECKOUT_URL** : The URL for the commercetools Checkout API. Required for checkout-related operations. Example: https://checkout.europe-west1.gcp.commercetools.com.
* **CTP_JWKS_URL** : The JSON Web Key Set (JWKS) URL used to retrieve public keys for validating JSON Web Tokens (JWTs). Example: https://mc-api.europe-west1.gcp.commercetools.com/.well-known/jwks.json.
* **CTP_JWT_ISSUER**	Specifies the expected issuer in the JSON Web Token (JWT), which is required during JWT validation. Example: https://mc-api.europe-west1.gcp.commercetools.com.
* **CTP_CLIENT_ID** : The client ID of your commercetools API client. It is used to authenticate the connector with the commercetools platform through the SDK. The required scopes include manage_payments, manage_orders, view_sessions, view_api_clients, manage_checkout_payment_intents, introspect_oauth_tokens, manage_types and view_types.
* **CTP_CLIENT_SECRET** : The client secret associated with your commercetools API client. It is used along with the client ID to authenticate requests to the commercetools platform through the SDK.
* **NOVALNET_PRODUCT_ACTIVATION_KEY** : A unique token used for merchant authentication and payment processing. Obtain it from the Novalnet Admin Portal under Projects > Select your project > API credentials > API Signature.
* **NOVALNET_TARIFF_KEY** : Specifies the Tariff ID associated with the preferred tariff plan configured in the Novalnet Admin Portal for the project.
* **NOVALNET_CLIENT_KEY** : A unique identifier linked to your Novalnet merchant account. It is used to authenticate client requests, render the secure payment form, and temporarily tokenize sensitive payment information.
* **NOVALNET_PAYMENT_ACCESS_KEY** : A secret key used to encrypt data and protect against data manipulation and fraudulent requests. Obtain it from the Novalnet Admin Portal under Projects > Select your project > API credentials > Payment access key.
* **NOVALNET_WEBHOOK_TEST_MODE** : Enables test mode for Novalnet webhook notifications. Set to 1 for test mode and 0 for live mode. Switch to live mode before making your shop live. Default: 0.
* **MERCHANT_RETURN_URL** : Fallback payment return URL when no return URL is provided by the authenticated Checkout session. Configure an absolute HTTPS URL to the storefront checkout page to handle SDK payment recovery or retry. The connector never uses a browser-supplied path.

* **NOVALNET_API_BASE_URL** : Novalnet API base URL including /v2 (default: https://payport.novalnet.de/v2).
* **NOVALNET_WEBHOOK_HOST** : Novalnet webhook DNS hostname (default: pay-nn.de).
* **NOVALNET_TRANSACTION_CUSTOM_TYPE_KEY** and **NOVALNET_ORDER_CUSTOM_TYPE_KEY** : Existing or new Custom Type keys (defaults: novalnet-custom-field and order-payment-comments). The deployment adds missing comment fields without replacing existing definitions.
* **LOGGER_LEVEL** : Processor log level (default: info).
* **HEALTH_CHECK_TIMEOUT** : Status check timeout in milliseconds (default: 5000).

Run the full processor test suite with coverage: `cd processor && npm ci && npm run test:coverage`. The coverage gate measures all processor TypeScript source files (excluding TypeScript declaration files) and requires at least 75% line and statement coverage.

The guaranteed payment minimum defaults to 999 cents (EUR 9.99). Checkout sessions must allow the selected payment method. Redirect destinations are taken from the authenticated session, falling back to MERCHANT_RETURN_URL. Failure returns update a pending transaction only if the authenticated Novalnet transaction-details API confirms the failure for the original payment; otherwise the connector leaves the Payment unchanged and waits for a verified webhook.

### Configure and test payment returns

In Merchant Center, open **Checkout → Overview → your Checkout application → Application settings** and set **Payment return URL** to your actual storefront checkout page (for example, `https://shop.example.com/en/checkout`). Replace the example domain and path with the real checkout page. Configure the required `MERCHANT_RETURN_URL` in the processor as a fallback when the session has no return URL.

The processor returns to the trusted storefront checkout URL with the commercetools Payment ID as `paymentReference` (and a localized `novalnetPaymentError` on failure). The storefront must resume the same Checkout session, pass `paymentReference` to the Checkout SDK, and handle the Checkout completion message to navigate to a thank-you page.

The processor uses the Checkout SDK payment amount and currency consistently for the commercetools Payment and the Novalnet request. When supplied by the authenticated session, the Checkout transaction item ID is associated with the Payment.

Redirect payments requiring shopper action (including card 3DS) remain in `Initial` until Novalnet verifies the outcome. `Pending` is reserved for accepted payments still being processed asynchronously. Use the standard Checkout Browser SDK return URL handling with the original session, locale, region and project. No Novalnet-specific storefront code or confirmation path is required for a storefront that already implements the standard Checkout return flow.

For the standard flow, configure a storefront page that implements recovery, not the homepage or the final thank-you page. The return URL should use the same origin as the shopper's checkout; configure different Checkout Applications with their own return URLs when necessary. Do not configure the processor's `/success` or `/failure` URL as the merchant return URL.

For a storefront that explicitly supports direct order confirmation, the Checkout application's Payment return URL may instead be a full, existing confirmation URL ending in `/thank-you` (for example, `https://shop.example.com/de/thank-you/`). Keep `MERCHANT_RETURN_URL` configured as the separate checkout recovery URL on the same origin (for example, `https://shop.example.com/de/checkout`). No additional configuration field is needed. The connector does not construct or replace locale paths. A successful, verified authorization can return directly to the configured confirmation URL with the linked Order ID only if that Order already exists, is not cancelled, references the same Payment, and its total matches the verified authorization amount and currency. Partial payments remain in the normal recovery flow. It first checks the Payment relationship and then the authenticated session's future order number. Missing or unrelated Orders, non-final payment states, and failures return to the configured recovery URL; the normal Checkout Browser SDK recovery is still required there. Configure the correct recovery URL for the storefront and locale being tested.

For a test, enable test mode on an available redirect payment method (for example, set `NOVALNET_PAYPAL_TEST_MODE=1` for PayPal), complete one transaction, then start another transaction and cancel it at the provider. Confirm successful payments resume Checkout and the storefront navigates to its confirmation page, or reach the explicitly configured confirmation URL for an existing verified Order. Confirm failed payments return to checkout and allow a retry. See [Checkout Browser SDK: Return URL](https://docs.commercetools.com/checkout/browser-sdk#return-url).

## Connector

### Enabler

The **Enabler** provides the frontend integration between commercetools Checkout and Novalnet's secure payment components.

Responsibilities include:

* Loading Novalnet payment libraries.
* Rendering secure payment forms.
* Initializing payment methods.
* Collecting payment data securely.
* Communicating with the Processor.

### Processor

The **Processor** is the backend middleware responsible for:

* Creating payments.
* Calling Novalnet APIs.
* Processing redirect callbacks.
* Handling webhooks.
* Updating commercetools Payments.

## Payment Flow

### Connector overview

```mermaid
flowchart TD
    shopper["Shopper"] --> checkout["commercetools Checkout"]
    checkout --> enabler["Novalnet enabler assets"]
    enabler --> processor["Novalnet processor"]
    processor --> gateway["Novalnet API"]
    processor --> commerce["commercetools Payments"]
    checkout --> orders["commercetools Orders"]
    gateway --> callback["Return and webhook events"]
    callback --> processor
    processor --> orders
```
Refer to **connect.yaml** for the complete configuration list.

## Documentation  
Find more about commercetools Payment Connector in: 
[https://www.novalnet.de/site_pdf/commercetools-novalnet-payments-connector_Installation_guide.pdf](https://www.novalnet.de/site_pdf/commercetools-novalnet-payments-connector_Installation_guide.pdf)<br>

## Support
For more information about the integration, please get in touch with us at sales@novalnet.de or +49 89 9230683-20 or by contacting us <a href="https://www.novalnet.de/kontakt/sales"> here.</a>

Novalnet AG<br>
Zahlungsinstitut (ZAG)<br>
Gutenbergstraße 7<br>
D-85748 Garching<br>
Deutschland<br>
E-mail: sales@novalnet.de<br>
Tel: +49 89 9230683-20<br>
Web: www.novalnet.de

## Licenses

As a European Payment institution, Novalnet holds all necessary payment licenses to accept and process payments worldwide. We also comply with European data protection regulations to guarantee advanced data protection worldwide.

The connector source code is licensed under the [MIT License](LICENSE).
