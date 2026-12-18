# Amazon India connections for SaaS customers

The workspace owner can connect Seller Central, Vendor Central or both in Settings → Amazon. Existing private seller connections keep their allowlist and LWA settings. Public connections use the existing MarketplaceAccount and MarketplaceConnection schema. Vendor PO import requires the 20261218120000_vendor_requested_po migration and a regenerated Prisma client.

## Configure Amazon

1. Register a [public SP-API application](https://developer-docs.amazon.com/sp-api/docs/sp-api-registration-overview) for the business entities you serve. Confirm access for India and the required operations in the Solution Provider Portal. Private self-authorization only covers your own organization.
2. Use the [website authorization workflow](https://developer-docs.amazon.com/sp-api/docs/website-authorization-workflow). Set the login and redirect URIs to the exact external HTTPS URL of your frontend Amazon settings page, for example `https://app.example.com/settings/amazon`. Preserve the query string on redirects and rewrites. Exclude OAuth query strings from proxy, analytics and access logs. The flow starts in OrderOS and requires the same signed-in browser tab throughout. Appstore-initiated installs are outside this flow.
3. Configure the backend and Seller sync workers from the `AMAZON_PUBLIC_*` entries in .env.example. Set `AMAZON_PUBLIC_REDIRECT_URI` to that exact settings URL. For each enabled type supply its APP_ID, CLIENT_ID and CLIENT_SECRET from the corresponding public app. If one app is approved for both entities, configure both groups with its values. Set the relevant BETA flag to true only for draft testing. Keep the existing dedicated AMAZON_TOKEN_ENCRYPTION_KEY unchanged. Never put LWA secrets in the frontend.
4. Restart the API and workers after configuration. Use a verified workspace owner for testing. Buttons are unavailable until the corresponding configuration is complete. Check Seller and Vendor authorization independently before rollout. Complete Amazon review and listing requirements before public distribution.

If Amazon already redirects to the API, set `AMAZON_OAUTH_REDIRECT_URI` to the exact registered HTTPS address ending in `/api/v1/amazon/auth/callback`. Keep `AMAZON_PUBLIC_REDIRECT_URI` set to the frontend settings page. Deploy the API and frontend together so the token exchange uses the registered API address.

## Vendor purchase orders

1. As the verified workspace owner, select an active webstore under Sales → PO Based → Upload Requested PO. Open **Sync Amazon PO** and select the connected Vendor account.
2. Fetch up to 31 calendar days in India time or search for one exact PO number. Expand the item count to check SKUs, quantities and INR costs. Cases are converted to individual units. Check any unmapped SKUs before using a picklist.
3. Select rows and import, or use **Sync all shown** for all eligible rows in the current preview. This includes acknowledged and closed orders. OrderOS checks Amazon again before saving and skips stale previews and Excel duplicates. Scanned quantities are preserved. Review any conflicting changes before packing.
4. Optionally link one ordering vendor code to the store. Enable automatic sync to check orders created or changed in the past seven calendar days every 30 minutes. This requires a persistent backend with Amazon cron jobs enabled. Unlinking stops future runs without deleting imports.
5. Check the last five sync runs under Sync history. For older orders or missed runs, use manual preview. Imports never submit decisions to Amazon. This flow excludes Direct Fulfillment and customer addresses.

## Retail Procurement decisions

1. The verified owner opens **Review PO** on an imported, pending PO. Verify that the SKU, cost, ordered units, pack size and actual availability are correct. Enter ship or delivery dates when required by your freight terms.
2. Choose **Accept all**, **Partial accept** or **Reject all**. Quantities are in individual pieces and must be whole packs. Choose a reason for every rejected line. Confirm the totals before **Submit to Amazon**. This sends a real initial acknowledgement for every line. Backorders and subsequent amendments are outside this workflow.
3. **Refresh status** checks the transaction and reloads Amazon line confirmation totals. The backend also checks processing transactions every five minutes when cron is enabled. A transaction ID alone does not release stock for packing. If receipt is uncertain, verify the result in Vendor Central before any further action. The application blocks duplicate submissions.
4. Picklists and barcode scans use confirmed accepted units. Closed, cancelled, unconfirmed and inconsistent orders have no packable units. Refresh status before picking if an order was modified outside OrderOS.

## Acceptance checks

- Seller authorization checks active India participation. Connect a seller, refresh the page and run Sync Orders. Confirm that existing private accounts are unchanged. A matching private Seller ID is protected against automatic conversion.
- Vendor authorization checks access to at least one of [Retail Procurement](https://github.com/amzn/selling-partner-api-models/blob/main/models/vendor-orders-api-model/vendorOrders.json) or [Direct Fulfillment](https://github.com/amzn/selling-partner-api-models/blob/main/models/vendor-direct-fulfillment-orders-api-model/vendorDirectFulfillmentOrders_2021-12-28.json). Check each program separately against Vendor Central. An access error is distinct from a successful empty list. The settings page shows only PO numbers for the last seven days, up to ten pages per request. Retail Procurement imports are available separately on Upload Requested PO.
- Repeat in a second workspace and confirm accounts are isolated. Disconnect one account and verify that the other still works. Disconnect removes the stored token locally. Revoke the app on Amazon separately if required.
- Run `node --test test/amazon/*.test.js` in backend. Do not use private token import on public accounts. The existing audit and key rotation cover both marketplace codes.
