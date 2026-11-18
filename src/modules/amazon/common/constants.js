/**
 * Amazon Selling Partner API (SP-API) Constants
 * Regional endpoints, marketplace IDs, and default mappings.
 */

export const SP_API_REGIONS = {
  NA: {
    endpoint: "https://sellingpartnerapi-na.amazon.com",
    awsRegion: "us-east-1",
    sellerCentralHost: "sellercentral.amazon.com",
    name: "North America (US, CA, MX, BR)",
  },
  EU: {
    endpoint: "https://sellingpartnerapi-eu.amazon.com",
    awsRegion: "eu-west-1",
    sellerCentralHost: "sellercentral.amazon.in",
    sellerCentralEuHost: "sellercentral-europe.amazon.com",
    name: "Europe & India (IN, UK, DE, FR, IT, ES, AE, SA)",
  },
  FE: {
    endpoint: "https://sellingpartnerapi-fe.amazon.com",
    awsRegion: "us-west-2",
    sellerCentralHost: "sellercentral.amazon.co.jp",
    name: "Far East (JP, AU, SG)",
  },
};

export const MARKETPLACE_IDS = {
  // India
  IN: { id: "A21TJRUUN4KGV", name: "Amazon India", domain: "amazon.in", currency: "INR", region: "EU", defaultHost: "sellercentral.amazon.in" },
  // North America
  US: { id: "ATVPDKIKX0DER", name: "Amazon United States", domain: "amazon.com", currency: "USD", region: "NA", defaultHost: "sellercentral.amazon.com" },
  CA: { id: "A2EUQ1WTGCTBG2", name: "Amazon Canada", domain: "amazon.ca", currency: "CAD", region: "NA", defaultHost: "sellercentral.amazon.ca" },
  MX: { id: "A1AM78C64UM0Y8", name: "Amazon Mexico", domain: "amazon.com.mx", currency: "MXN", region: "NA", defaultHost: "sellercentral.amazon.com.mx" },
  BR: { id: "A2Q3Y263D00KWC", name: "Amazon Brazil", domain: "amazon.com.br", currency: "BRL", region: "NA", defaultHost: "sellercentral.amazon.com.br" },
  // Europe
  UK: { id: "A1F83G8C2ARO7P", name: "Amazon United Kingdom", domain: "amazon.co.uk", currency: "GBP", region: "EU", defaultHost: "sellercentral.amazon.co.uk" },
  DE: { id: "A1PA6795UKMFR9", name: "Amazon Germany", domain: "amazon.de", currency: "EUR", region: "EU", defaultHost: "sellercentral.amazon.de" },
  FR: { id: "A13V1IB3VIYZZH", name: "Amazon France", domain: "amazon.fr", currency: "EUR", region: "EU", defaultHost: "sellercentral.amazon.fr" },
  IT: { id: "APJ6JRA9NG5V4", name: "Amazon Italy", domain: "amazon.it", currency: "EUR", region: "EU", defaultHost: "sellercentral.amazon.it" },
  ES: { id: "A1RKKUPIHCS9HS", name: "Amazon Spain", domain: "amazon.es", currency: "EUR", region: "EU", defaultHost: "sellercentral.amazon.es" },
  NL: { id: "A1805IZSGTT6HS", name: "Amazon Netherlands", domain: "amazon.nl", currency: "EUR", region: "EU", defaultHost: "sellercentral.amazon.nl" },
  AE: { id: "A2VIGQ35RCS4UG", name: "Amazon UAE", domain: "amazon.ae", currency: "AED", region: "EU", defaultHost: "sellercentral.amazon.ae" },
  SA: { id: "A17E79C6D8DWNP", name: "Amazon Saudi Arabia", domain: "amazon.sa", currency: "SAR", region: "EU", defaultHost: "sellercentral.amazon.sa" },
  // Far East
  JP: { id: "A1VC38T7YXB528", name: "Amazon Japan", domain: "amazon.co.jp", currency: "JPY", region: "FE", defaultHost: "sellercentral.amazon.co.jp" },
  AU: { id: "A39IBJ37TRP1C6", name: "Amazon Australia", domain: "amazon.com.au", currency: "AUD", region: "FE", defaultHost: "sellercentral.amazon.com.au" },
  SG: { id: "A19VAU5U5O7RUS", name: "Amazon Singapore", domain: "amazon.sg", currency: "SGD", region: "FE", defaultHost: "sellercentral.amazon.sg" },
};

export const LWA_TOKEN_URL = "https://api.amazon.com/auth/o2/token";

export const AMAZON_TO_ORDEROS_STATUS_MAP = {
  Pending: { status: "PENDING", paymentStatus: "PENDING" },
  Unshipped: { status: "PROCESSING", paymentStatus: "PAID" },
  PartiallyShipped: { status: "PROCESSING", paymentStatus: "PAID" },
  Shipped: { status: "SHIPPED", paymentStatus: "PAID" },
  Canceled: { status: "CANCELLED", paymentStatus: "REFUNDED" },
  Unfulfillable: { status: "CANCELLED", paymentStatus: "REFUNDED" },
  InvoiceUnconfirmed: { status: "PROCESSING", paymentStatus: "PAID" },
};

export const REPORT_TYPES = {
  LISTINGS: "GET_FLAT_FILE_OPEN_LISTINGS_DATA",
  ALL_LISTINGS: "GET_MERCHANT_LISTINGS_ALL_DATA",
  FBA_INVENTORY: "GET_FBA_MYI_UNSUPPRESSED_INVENTORY_DATA",
  ORDERS: "GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL",
};

export const NOTIFICATION_TYPES = {
  ORDER_CHANGE: "ORDER_CHANGE",
  INVENTORY_CHANGE: "BFN_INVENTORY_AVAILABILITY_CHANGE",
  LISTINGS_CHANGE: "LISTINGS_ITEM_STATUS_CHANGE",
  REPORT_PROCESSING_FINISHED: "REPORT_PROCESSING_FINISHED",
};
