# Production Deployment Guide: Amazon SP-API Integration for Chkudi OrderOS

This document provides step-by-step instructions for deploying the Amazon Selling Partner API (SP-API) integration into production on Hostinger VPS, PM2, PostgreSQL (Neon), Redis, and Vercel Frontend.

---

## 1. Amazon Developer Console Configuration

1. Log in to [Amazon Developer Console](https://developer.amazon.com) and navigate to **Selling Partner App Console**.
2. Create or select your application:
   - **App Name**: `Chkudi OrderOS`
   - **API Type**: `SP-API`
   - **Roles Required**:
     - *Pricing*
     - *Product Listing*
     - *Direct-to-Consumer Shipping (for Easy Ship / labels)*
     - *Inventory*
     - *Amazon Fulfillment*
     - *Buyer Communication / Orders*
3. **Login with Amazon (LWA) Configuration**:
   - Save your **LWA Client ID** and **LWA Client Secret**.
4. **OAuth URIs Configuration**:
   - **OAuth Redirect URI**:
     `https://api.chakudee.com/api/v1/amazon/auth/callback`
     *(Do not confuse OAuth Login URI with OAuth Redirect URI! The Redirect URI is where Amazon redirects the seller with the authorization code).*
   - **OAuth Login URI** (optional if using appstore initiation):
     `https://chakudee.com/dashboard/settings/amazon`

---

## 2. Production Environment Variables

### Backend VPS (`/var/www/backend/.env` or PM2 env)
```env
# Server
PORT=5000
NODE_ENV=production
FRONTEND_URL=https://chakudee.com
BACKEND_URL=https://api.chakudee.com

# PostgreSQL Database
DATABASE_URL="postgresql://user:password@ep-spring-snow-aowjuz7f-pooler.c-2.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"

# JWT
JWT_ACCESS_SECRET="<your_jwt_access_secret>"
JWT_REFRESH_SECRET="<your_jwt_refresh_secret>"
JWT_RESET_PASSWORD_SECRET="<your_jwt_reset_secret>"

# Redis (Hostinger VPS Local Redis)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=

# Amazon SP-API Credentials
AMAZON_LWA_CLIENT_ID="amzn1.application-oa2-client.xxxxxxxxxxxxxxxx"
AMAZON_LWA_CLIENT_SECRET="amzn1.oa2-cs.v1.xxxxxxxxxxxxxxxxxxxxxxxx"
AMAZON_SP_API_APP_ID="amzn1.sp.solution.xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
AMAZON_SP_API_REGION="EU"
AMAZON_OAUTH_REDIRECT_URI="https://api.chakudee.com/api/v1/amazon/auth/callback"
AMAZON_TOKEN_ENCRYPTION_KEY="<generate_secure_32_byte_hex_or_string_key>"
AMAZON_DEFAULT_MARKETPLACE_ID="A21TJRUUN4KGV"

# Automated Sync Controls
AMAZON_SYNC_ENABLED="true"
AMAZON_ORDER_SYNC_INTERVAL="*/15 * * * *"
AMAZON_INVENTORY_SYNC_INTERVAL="0 */2 * * *"
AMAZON_SP_API_BETA="false"

# QNAP NAS Storage Paths
NAS_ROOT_PATH="/mnt/qnap-vms"
NAS_AMAZON_BATCHES_ROOT_PATH="/mnt/qnap-vms/amazon-batches"
NAS_USER_PROFILE_IMAGE_ROOT_PATH="/mnt/qnap-vms/user-profile-image"
NAS_PRODUCT_IMAGE_ROOT_PATH="/mnt/qnap-vms/product-image"
NAS_COMPANY_MEDIA_ROOT_PATH="/mnt/qnap-vms/company-media"
```

### Vercel Frontend
```env
NEXT_PUBLIC_API_URL=https://api.chakudee.com/api/v1
```

---

## 3. Database Migration Deployment (Hostinger VPS)

On the production backend server, execute the migration using Prisma Migrate:
```bash
cd /var/www/chkudi-orderos/backend
npm run prisma:generate
npx prisma migrate deploy
```
*Note: `prisma migrate deploy` executes pending migrations (`20261118120000_add_amazon_sp_api_integration`) without resetting or dropping any production tables or data.*

---

## 4. Hostinger VPS & PM2 Process Management

1. Ensure Redis is running on the Hostinger VPS:
   ```bash
   sudo systemctl status redis-server
   # If not running:
   sudo systemctl enable redis-server
   sudo systemctl start redis-server
   ```
2. Pull latest git changes on the VPS:
   ```bash
   cd /var/www/chkudi-orderos/backend
   git pull origin main
   npm install --production
   npm run build
   ```
3. Restart or reload PM2 processes:
   ```bash
   pm2 restart backend
   pm2 logs backend --lines 100
   ```

---

## 5. Health Checks & Verification

1. Verify Backend API Health:
   ```bash
   curl -s https://api.chakudee.com/api/v1/health
   # Expected: {"status":"ok"}
   ```
2. Verify Amazon Routes Availability:
   ```bash
   curl -s https://api.chakudee.com/api/v1/amazon/auth/status
   # Expected: 401 Unauthorized (requiring JWT token)
   ```
3. Verify Redis connection in PM2 logs:
   ```bash
   pm2 logs backend | grep "BullMQ Amazon Sync Queue"
   ```
4. Frontend Verification:
   - Navigate to `https://chakudee.com/dashboard/settings/amazon`.
   - Verify that the Amazon Marketplace Integration screen renders with status KPIs and "Connect Amazon Seller" button.
