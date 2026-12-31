# Snapdeal seller connections

[Phase 2 database design and migration](./SNAPDEAL-DATABASE.md)

Phase 1 covers consent, seller verification and local credential management. [Endpoint reference](./SNAPDEAL-API.md) records 54 official pages, including separate inventory and price feed references, order operations, seller notifications, profile and configuration. Inventory, pricing and order writes are outside this phase.

## Configure the backend

1. Register as an API partner through [Snapdeal authentication](https://sellerapis.snapdeal.com/v1.0/reference/api-authentication). Obtain the Application ID, partner client ID and access token for each environment. Use separate credentials. The Application ID supplies `appId`, the partner client ID supplies `clientId`, and the partner access token supplies `X-Auth-Token`. Never use the explorer's example values.
2. Set the backend variables in [.env.example](./.env.example) through the deployment secret store. Use a stable, independently generated 32-byte random key encoded as 64 hex characters for `SNAPDEAL_ENCRYPTION_KEY`. Preserve it across restarts and replicas. Changing it requires migration of both ciphertext and identity digests or disconnection and new consent. Only fully configured environments are offered. Set `SNAPDEAL_BACKEND_ORIGIN` to the publicly reachable HTTPS API origin without a path or trailing slash and `FRONTEND_URL` to the trusted dashboard origin.
3. Exclude the entire callback URL, query, response Location and sensitive headers from reverse proxy, CDN, APM and access logs **before enabling consent**. Snapdeal conveys the credential in a browser redirect. Browser history and infrastructure outside this application may see the URL. Do not use an analytics page or frontend proxy for this return. The backend bypasses application activity logging, strips the query before authentication, sets no-store and no-referrer, and redirects to the dashboard with only a local result label.
4. Review and apply the [initial tables](./prisma/migrations/20261230121500_snapdeal/migration.sql) and [marketplace account links and dropdown entry](./prisma/migrations/20261230130000_snapdeal_marketplace_accounts/migration.sql) with the normal release process. Run `npm run prisma:generate` and restart the backend. Use Profile > Marketplace Accounts > Add Marketplace. Select Snapdeal, save the seller details and click Connect on that row. Use Manage to verify or disconnect. Each seller row supports one grant at a time. The authenticated API cookie must accompany top-level cross-site GET navigation (Secure, SameSite=Lax or compatible).
5. Test sandbox first. Confirm the partner can use the dynamic return path and HTTPS staging gateway. Authorize two different primary seller emails, check the company and verification timestamps, retry an existing email, verify and disconnect. Do not test by pasting credentials into a URL. Run `node --test --test-force-exit test/snapdeal/connection.test.js` for offline checks.

## Seller settings

Open Settings > Snapdeal at `/dashboard/settings/snapdeal`. The settings page and Profile use the same Marketplace Accounts. Settings passes the optional local flag `fromSettings` to authorization. The backend binds the return destination to the random state and only redirects to one of the two built-in pages.

Apply the [Phase 2 storage migration](./prisma/migrations/20261230150000_snapdeal_sync_data/migration.sql) and [settings migration](./prisma/migrations/20261230160000_snapdeal_settings/migration.sql) before enabling sync. The local GET /settings route returns account metadata, recent runs, last successful sync, mapped listing count and sanitized failure information. No active grant means no history access. The confirmed capabilities are evidence of successful reads with the current grant. A later permission denial removes the corresponding capability. Snapdeal does not enumerate selected grants in the documented callback.

POST /{id}/sync/{operation} performs a user-initiated inbound refresh. These paths are relative to the local prefix below. The server never forwards seller credentials to the browser or sends updates to Snapdeal.

- orders reads [open packages](https://sellerapis.snapdeal.com/reference/ordersnew) in pages of ten. It updates linked package metadata and suborder status and counts unlinked packages. It does not create orders. A local interactive limit of 100 pages and a 25-second request deadline protect the web request. The limit is not a Snapdeal quota.
- inventory and pricing read mapped SUPCs in batches of ten via the [inventory](https://sellerapis.snapdeal.com/reference/get-inventory-bulk) and [price](https://sellerapis.snapdeal.com/reference/get-price-bulk) endpoints. The mapping keeps last observed remote values separate from warehouse stock and selling prices. Missing mappings disable these actions.
- A failed batch leaves earlier committed observations in place. History records the last 30 runs shown per seller, including partial completion, local error categories and HTTP status when available. The service never returns raw upstream errors.

## Official wire contract

[Authorization](https://sellerapis.snapdeal.com/reference/api-authorization) documents browser navigation to these login pages.

| Environment | Login via GET | Seller API base |
| --- | --- | --- |
| Sandbox | `https://stg-authorize.snapdeal.com/authserverui/login` | `https://staging-apigateway.snapdeal.com/seller-api` |
| Production | `https://authorize.snapdeal.com/authserverui/login` | `https://apigateway.snapdeal.com/seller-api` |

Authentication and endpoint schemas show HTTP for staging. The authorization example uses HTTPS for staging. The client requires HTTPS, validates TLS and rejects API redirects. If staging TLS fails, verification stops.

- Login query uses URL-encoded `returnURL` and `appId`. No partner API headers or request body go to the browser. The seller signs in and selects capabilities on Snapdeal. NetuOrderOS asks only for the intended primary seller email and environment.
- The [official callback screenshot](https://files.readme.io/836183c-Screenshot_1.png) shows `?authCode=…`. The guide uses this value as the seller token. No separate exchange, refresh grant, lifetime, revocation endpoint, callback error parameter or provider state parameter was found. The backend accepts a single nonempty printable ASCII authCode on GET. It rejects extra or repeated fields. The state is part of the local return path.
- [Get Seller Profile](https://sellerapis.snapdeal.com/reference/get-seller-profile) uses `GET /seller/profile` relative to the API base, with headers `clientId`, `X-Auth-Token`, `X-Seller-AuthZ-Token` (case insensitive). There are no documented query parameters, body or pagination. HTTP 200 JSON contains metadata and payload with string fields `emailId`, `companyName`, `mobileNumber`. The field table includes metadata.message for errors. The endpoint lists only 200. The client requires a matching primary email, retains the company label and discards phone and raw profile.
- [HTTP status reference](https://sellerapis.snapdeal.com/reference/http-status-codes) lists 200 OK, 202 accepted, 400 bad request, 401 unauthorized, 403 forbidden, 404 missing resource, 420 method failure, 422 unprocessable entity, 500 internal error and 503 unavailable. The linked contract lists endpoint-specific responses. No seller API requests-per-time limit was found. Batch and pagination limits are separate.

## NetuOrderOS routes

IDs below identify MarketplaceAccount rows. All paths below are local, relative to `/api/v1/marketplace-accounts/snapdeal`. Existing marketplace account workspace ownership and JWT checks apply. Each grant belongs to its initiating user and one seller row. Mutations use the existing origin and CSRF checks. The callback uses the current authenticated session and a ten-minute, one-time random state. Ten minutes is a local policy.

| Method and path | Behavior |
| --- | --- |
| GET /{id} | Returns enabled environments and the current user's connection for that marketplace account, with company, environment, local ID, status, checkedAt and verifiedAt. |
| POST /authorize | JSON fields `marketplaceAccountId`, `email` and `environment` (sandbox or production). Returns the login URL. Duplicate accounts return 409. |
| GET /callback/{state} | Validates state, user, workspace, session, environment, intended email and live profile. Consumes the attempt transactionally before storing an AES-256-GCM encrypted credential. Redirects with HTTP 303. |
| PATCH /{id}/verify | Calls the profile endpoint again. Returns 204 on status update. Read the list for the result. |
| DELETE /{id} | Deletes the local credential and matching pending attempts. Returns 204 or 404. Remote permission may persist. |

The profile exposes no immutable seller identifier. A keyed digest of the trimmed, lowercased primary email provides uniqueness per user, workspace and environment. An email change may bypass that identity check. Verification detects an email mismatch. To change or renew a grant, disconnect and authorize again. An expired or revoked grant may cause access denial. HTTP 401/403 cannot distinguish that from partner or capability problems. Other failures mark the check unavailable. Timestamps distinguish the last successful verification from the latest attempt. No background refresh occurs.

## Reading the operational references

- [API Picker](https://sellerapis.snapdeal.com/reference/api-picker) links [inventory](https://sellerapis.snapdeal.com/reference/description-4), [pricing](https://sellerapis.snapdeal.com/reference/description-5), [orders](https://sellerapis.snapdeal.com/reference/description-2) and [notifications](https://sellerapis.snapdeal.com/reference/description-1). The published OpenAPI operations often omit request definitions. The endpoint tables supply the parameters. No undocumented request media type is assumed.
- Inventory and price bulk reads take up to 10 comma-separated SUPCs. Writes take lists of up to 1,000 records with exactly one of sku or supc. Follow payload.uploadId to the individual feed result. Seller-wide result queries require both epoch dates and pagination fields. Separate reference entries point to the same feed paths.
- Fulfillment is selected per seller and SUPC. Consult [seller configuration](https://sellerapis.snapdeal.com/reference/sellerconfig). Dropship and Vendor Self use their respective manifests, OneShip uses HOS and OneShip Plus uses OC+ STN. Snapdeal processes SD+ warehouse orders. Apply each operation's allowed modes and statuses individually. Do not infer an equivalence between SD+ and FC_VOI. Orders/new lists pageSize 10 and pageNumber 1 as defaults despite swapped table descriptions.
- The single-price path uses literal placeholder notation `:supc` in OpenAPI. The post-manifest cancellation page title uses allCancelledOrders while OpenAPI uses allcancelledOrders. The split note lists Dropship and OneShip but its fulfillmentType list also includes OCPLUS. Confirm these conflicts with Snapdeal before operational use. Generated response schemas sometimes contain example map keys or omit fields from the text tables. Missing schemas are marked explicitly.
