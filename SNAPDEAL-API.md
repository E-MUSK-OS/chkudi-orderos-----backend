# Snapdeal endpoint contracts

Read alongside [connection and environment requirements](./SNAPDEAL.md). Each heading links to the source. All paths follow /seller-api and require clientId, X-Auth-Token and X-Seller-AuthZ-Token. Request tables preserve the published locations, requirements and defaults. A dash means unspecified. Pagination applies only where listed. Nested types follow their parent table. Response field tables describe the logical model. The compact JSON shapes below them represent the published OpenAPI schemas by status, including discrepancies with the field tables. Example-only shapes are labeled. Dynamic map keys in the generated schemas are illustrative. No required flags are inferred.

## [POST /dropship/manifest](https://sellerapis.snapdeal.com/reference/dropshipmanifest-2)

Orders belonging to only Dropship.

Additional orders join an existing unprinted handover. After printing, create another handover.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of package reference codes |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverCode: string, handOverDetails: {SLP875858: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /dropship/manifest](https://sellerapis.snapdeal.com/reference/dropshipmanifest)


Default pageSize=10

Default pageNumber=1
manifest status. Allowed values are ALL/PRINTED/UNPRINTED

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| startDate | long | Query | Optional | start date in epoch millisecond format |
| endDate | long | Query | Optional | endDate in epoch millisecond format |
| status | String | Query | Mandatory | status |
| pageSize | int | Query | Optional | pageSize used for pagination |
| pageNumber | int | Query | Optional | pageNumber used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`manifestSheetList List<ManifestSheetDetail>`

**ManifestSheetDetail**

`courierCode String`, `courierName String`, `manifestNo String`, `manifestId Integer`, `created Date`, `printedOn Date`, `status String`, `packageCount Long`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {manifestSheetList: [{courierCode: string, courierName: string, manifestNo: string, manifestId: integer, created: integer, printedOn: integer, status: string, packageCount: integer}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /dropship/manifest/{code}/orders](https://sellerapis.snapdeal.com/reference/dropshipmanifestcodeorders)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| code | String | Path | Mandatory | manifestCode |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `courierCode String`, `manifestByDate Date`, `manifestCode String`, `shippedDate Date`, `slaBreach String`, `items List<SellerItem>`, `stateFormRequired boolean`, `updated Date`, `created Date`, `invoiceNumber String`, `courierName String`, `courierDetails Map<String, String>`, `centreCode String`, `centreName String`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, awbNo: string, courierCode: string, manifestByDate: integer, manifestCode: string, slaBreach: string, items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, serializedUniqueId: string, attributes: string, imageUrl: string, freebies: string, incentive: boolean, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerName: string, customerDetail: {pincode: string, city: string, area: string, subArea: string}, deliveryMode: string}], stateFormRequired: boolean, invoiceNumber: string}]}}`
- 400 application/json `{}`
- 420 application/json `schema unspecified`

## [PUT /dropship/manifest/{id}](https://sellerapis.snapdeal.com/reference/dropshipmanifestid-1)

Orders belonging to only Dropship.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of package reference codes |
| id | String | Path | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverCode: string, handOverDetails: {SLP790062: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /dropship/manifest/print](https://sellerapis.snapdeal.com/reference/dropshipmanifestprint-1)

Handover belonging to Dropship only.

Allowed only if Manifest is unprinted.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`downloadLink String`, `operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /dropship/manifest/reprint](https://sellerapis.snapdeal.com/reference/dropshipmanifestreprint-1)

Handover belonging to only Dropship.

Allowed only if Manifest is printed.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`downloadLink String`, `operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /products/inventory/bulk](https://sellerapis.snapdeal.com/reference/get-inventory-bulk)

Returns the seller's inventories for the given SUPCs with a limit of 10.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| supcs | String | Query | Mandatory | comma separated supcs |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**InventoryDetail**

`availableInventory Integer`, `supc String`, `sellerSku String`, `live boolean`, `liveDisableMsg String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: [{supc: string, sellerSKU: string, availableInventory: integer, live: boolean, liveDisableMsg: string}]}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403, 503 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `example only {metadata: {requestId: string, clientId: string, message: string, responseTime: number, requestedURI: string}}`

## [GET /products/{supc}/inventory](https://sellerapis.snapdeal.com/reference/get-inventory-single)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| supc | String | Path | Mandatory | SUPC for which inventory is required |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`supc String`, `sellerSku String`, `live boolean`, `liveDisableMsg String`, `availableInventory Integer`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {supc: string, sellerSku: string, live: boolean, liveDisableMsg: ?, availableInventory: integer}}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403 application/json `schema unspecified (non-JSON example)`
- 420 application/json `example only {metadata: {requestId: string, clientId: string, message: string, responseTime: number, requestedURI: string}}`
- 503 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /products/price/bulk](https://sellerapis.snapdeal.com/reference/get-price-bulk)

Returns the pricing details for the given SUPCs with a limit of 10.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| supcs | String | Query | Mandatory | comma  separated SUPCs |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**PricingDetail**

`supc String`, `sellerSku String`, `live boolean`, `liveDisableMsg String`, `mrp int`, `sellingPrice int`, `minSellingPrice int`, `netSellerPayable double`, `collectionCharges double`, `logisticCost double`, `sdCommission double`, `fulfillmentCharges double`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: [{collectionCharges: number, fulfillmentCharges: number, live: boolean, liveDisableMsg: ?, logisticCost: integer, minSellingPrice: integer, mrp: integer, netSellerPayable: number, sdCommission: integer, sellerSKU: string, sellingPrice: integer, supc: string}]}`
- 400, 420 application/json `example only {metadata: {requestId: string, clientId: string, message: string, responseTime: number, requestedURI: string}}`
- 403 application/json `schema unspecified (non-JSON example)`
- 503 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /products/:supc/price](https://sellerapis.snapdeal.com/reference/get-price-single)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| supc | String | Path | Mandatory | SUPC for which pricing is required |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`supc String`, `sellerSku String`, `live boolean`, `liveDisableMsg String`, `mrp int`, `sellingPrice int`, `minSellingPrice int`, `netSellerPayable double`, `collectionCharges double`, `logisticCost double`, `sdCommission double`, `fulfillmentCharges double`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {supc: string, sellerSku: string, live: boolean, liveDisableMsg: ?, mrp: integer, sellingPrice: integer, minSellingPrice: integer, netSellerPayable: number, collectionCharges: number, logisticCost: number, sdCommission: number, fulfillmentCharges: number}}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403, 503 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `example only {metadata: {requestId: string, clientId: string, message: string, responseTime: number, requestedURI: string}}`

## [GET /feed/result/{uploadId}](https://sellerapis.snapdeal.com/reference/get-result2)

### Request


Default pageSize = 10

Default pageNumber = 1

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| uploadId | string | Path | Mandatory | UploadId for which the result is required |
| pageSize | int | Query | Optional | pageSize Used for pagination |
| pageNumber | int | Query | Optional | pageNumber Used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`uploadId String`, `supcResults List<SUPCResult>`, `currentPage long`, `totalPages long`, `pageSize long`

**SUPCResult**

`supc String`, `sellerSku String`, `state String`, `date Date`, `message String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {uploadId: string, supcResults: [{supc: string, sellerSku: string, state: string, date: integer}], currentPage: integer, totalPages: integer, pageSize: integer}}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /feed/result/{uploadId}](https://sellerapis.snapdeal.com/reference/get-result3)

### Request


Default pageSize = 10

Default pageNumber = 1

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| uploadId | string | Path | Mandatory | UploadId for which the result is required |
| pageSize | int | Query | Optional | pageSize Used for pagination |
| pageNumber | int | Query | Optional | pageNumber Used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`uploadId String`, `supcResults List<SUPCResult>`, `currentPage long`, `totalPages long`, `pageSize long`

**SUPCResult**

`supc String`, `sellerSku String`, `state String`, `date Date`, `message String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {uploadId: string, supcResults: [{supc: string, sellerSku: string, state: string, date: integer}], currentPage: integer, totalPages: integer, pageSize: integer}}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /seller/profile](https://sellerapis.snapdeal.com/reference/get-seller-profile)

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`emailId String`, `companyName String`, `mobileNumber String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {emailId: string, companyName: string, mobileNumber: string}}`

## [GET /feed/result](https://sellerapis.snapdeal.com/reference/get-sellers-result-1)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| pageSize | int | Query | Mandatory | pageSize Used for pagination |
| pageNumber | int | Query | Mandatory | pageNumber Used for pagination |
| startDate | Date | Query | Mandatory | start date in epoch format |
| endDate | Date | Query | Mandatory | end date in epoch format |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`uploadId String`, `supcResults List<SUPCResult>`, `currentPage long`, `totalPages long`, `pageSize long`

**SUPCResult**

`supc String`, `sellerSku String`, `state String`, `date Date`, `message String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {supcResults: [{date: integer, message: ?, state: string, supc: string, sellerSku: string}], currentPage: integer, totalPages: integer, pageSize: integer}}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /feed/result](https://sellerapis.snapdeal.com/reference/get-sellers-result-2)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| pageSize | int | Query | Mandatory | pageSize Used for pagination |
| pageNumber | int | Query | Mandatory | pageNumber Used for pagination |
| startDate | Date | Query | Mandatory | start date in epoch format |
| endDate | Date | Query | Mandatory | end date in epoch format |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`uploadId String`, `supcResults List<SUPCResult>`, `currentPage long`, `totalPages long`, `pageSize long`

**SUPCResult**

`supc String`, `sellerSku String`, `state String`, `date Date`, `message String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {supcResults: [{date: integer, message: ?, state: string, supc: string, sellerSku: string}], currentPage: integer, totalPages: integer, pageSize: integer}}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /ocplus/stn](https://sellerapis.snapdeal.com/reference/ocplusstn-2)

Orders belonging to only Oneship Plus.

Additional orders join an existing unprinted handover. After printing, create another handover.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of package reference codes |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverCode: string, handOverDetails: {SLP258617: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /ocplus/stn](https://sellerapis.snapdeal.com/reference/ocplusstn)


Default pageSize=10

Default pageNumber=1

Allowed status values are ALL/PRINTED/UNPRINTED

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| startDate | long | Query | Optional | startDate in epoch millisecond format |
| endDate | long | Query | Optional | endDate in epoch millisecond format |
| statusList | String | Query | Mandatory | comma separated  stn status values |
| pageSize | int | Query | Optional | pageSize used for pagination |
| pageNumber | int | Query | Optional | pageNumber used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`stnSheets List<STNSheetDetail>`

**STNSheetDetail**

`ocplusCentreCode String`, `ocplusCentreName String`, `stnCode String`, `created Date`, `status String`, `packageCount Integer`, `stnId Integer`, `printedDate Date`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {stnSheets: [{ocplusCentreCode: string, ocplusCentreName: string, stnCode: string, created: integer, status: string, packageCount: integer, stnId: integer, printedDate: integer}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /ocplus/stn/print](https://sellerapis.snapdeal.com/reference/ocplusstnprint-1)

Handover belonging to only Oneship Plus.

Allowed only if STN is unprinted.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | Body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`operationSuccessful boolean`, `errorMessage String`, `downloadLink String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /ocplus/stn/reprint](https://sellerapis.snapdeal.com/reference/ocplusstnreprint-1)

Handover belonging to only Oneship Plus.

Allowed only if STN is printed.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | Body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`operationSuccessful boolean`, `errorMessage String`, `downloadLink String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [PUT /ocplus/stn/{handOverCode}](https://sellerapis.snapdeal.com/reference/ocplusstnsellerocloccode-1)

Orders belonging to only Oneship Plus.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of package reference codes |
| handOverCode | String | Path | Mandatory | handOverCode(STN code) |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverCode: string, handOverDetails: {SLP732793: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /ocplus/stn/{handOverCode}/orders](https://sellerapis.snapdeal.com/reference/ocplusstnsellerocloccodeorders)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | Path | Mandatory | handOverCode(STN code) |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `courierCode String`, `manifestByDate Date`, `manifestCode String`, `shippedDate Date`, `slaBreach String`, `items List<SellerItem>`, `stateFormRequired boolean`, `updated Date`, `created Date`, `invoiceNumber String`, `courierName String`, `courierDetails Map<String, String>`, `centreCode String`, `centreName String`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, manifestByDate: integer, slaBreach: string, items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, attributes: string, imageUrl: string, freebies: string, incentive: boolean, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerName: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}], stateFormRequired: boolean, invoiceNumber: string}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /oneship/hos](https://sellerapis.snapdeal.com/reference/oneshiphos-1)

Orders belonging to only Oneship.

Additional orders join an existing unprinted handover. After printing, create another handover.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of packageReferenceCode |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverCode: string, handOverDetails: {SLP775880: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /oneship/hos](https://sellerapis.snapdeal.com/reference/oneshiphos)


Default pageSize=10

Default pageNumber=1

Allowed status  values are ALL/PRINTED/UNPRINTED

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| startDate | long | Query | Optional | startDate in epoch millisecond format |
| endDate | long | Query | Optional | endDate in epoch millisecond format |
| statusList | String | Query | Mandatory | comma separated status values |
| pageSize | int | Query | Optional | pageSize used for pagination |
| pageNumber | int | Query | Optional | pageNumber used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handoverSheets List<HOSSheetDetail>`

**HOSSheetDetail**

`oneshipCentreCode String`, `oneshipCentreName String`, `hosCode String`, `created Date`, `status String`, `packageCount Integer`, `hosId Integer`, `printedDate Date`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handoverSheets: [{oneshipCentreCode: string, oneshipCentreName: string, hosCode: string, created: integer, status: string, packageCount: integer, hosId: integer, printedDate: integer}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /oneship/hos/{code}/orders](https://sellerapis.snapdeal.com/reference/oneshiphoscodeorders-1)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| code | String | Path | Mandatory | hosCode |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `courierCode String`, `manifestByDate Date`, `manifestCode String`, `shippedDate Date`, `slaBreach String`, `items List<SellerItem>`, `stateFormRequired boolean`, `updated Date`, `created Date`, `invoiceNumber String`, `courierName String`, `courierDetails Map<String, String>`, `centreCode String`, `centreName String`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, awbNo: string, courierCode: string, manifestByDate: integer, manifestCode: string, slaBreach: string, items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, attributes: string, imageUrl: string, freebies: string, incentive: boolean, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerName: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}], stateFormRequired: boolean, invoiceNumber: string}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [PUT /oneship/hos/{id}](https://sellerapis.snapdeal.com/reference/oneshiphosid-1)

Orders belonging to only Oneship.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of package reference codes |
| id | String | Path | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverDetails: {SLP816457: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /oneship/hos/print](https://sellerapis.snapdeal.com/reference/oneshiphosprint-1)

Handover belonging to only Oneship.

Allowed only if HOS is unprinted.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | Body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`operationSuccessful boolean`, `errorMessage String`, `downloadLink String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /oneship/hos/reprint](https://sellerapis.snapdeal.com/reference/oneshiphosreprint)

Handover belonging to only Oneship.

Allowed only if HOS is printed.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`downloadLink String`, `operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /orders/bulk/status](https://sellerapis.snapdeal.com/reference/ordersbulkstatus-1)

Orders belonging to only Vendor Self.

Allowed status: SHP

**Request allowed values:**

fieldValue - VENDOR_MARKED_DELIVERED

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderStatusUpdates | Map&lt;String, OrderStatusUpdateRequest> | Body | Mandatory | Map of package reference codes and OrderStatusUpdateRequest |

**OrderStatusUpdateRequest**

| ParameterName | DataType | Description |
| --- | --- | --- |
| fieldValue | String | fieldValue |
| comment | String | comment |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`orderStatusUpdatesResponse Map<String, UpdateResponse>`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {orderStatusUpdatesResponse: {SLP642807: {operationSuccessful: boolean}, SLP803476: {operationSuccessful: boolean, errorMessage: string}}}}`
- 400 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `schema unspecified`

## [GET /orders/completed](https://sellerapis.snapdeal.com/reference/orderscompleted-1)


Allowed fulfillment modes are VENDOR_SELF,ONESHIP,OCPLUS,DROPSHIP,FC_VOI.

Default pageSize=10

Default pageNumber=1

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| fModes | String | Query | Mandatory | Comma separated fulfilment modes |
| pageSize | int | Query | Optional | pageNumber used for pagination |
| pageNumber | int | Query | Optional | pageSize used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `shippedDate Date`, `items List<SellerItem>`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `imageUrl String`, `serializedUniqueId String`, `price Integer`, `siStatusCode String`, `paymentMode String`, `supc String`, `skuCode String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, awbNo: string, shippedDate: integer, items: [{suborderCode: string, orderDate: integer, productName: string, imageUrl: string, price: integer, paymentMode: string, supc: string, skuCode: string}], stateFormRequired: boolean}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /orders/completed/{packageReferenceCode}](https://sellerapis.snapdeal.com/reference/orderscompletedorderid1)


Allowed fulfillment modes are VENDOR_SELF,ONESHIP,OCPLUS,DROPSHIP,FC_VOI.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| fModes | String | Query | Mandatory | Comma separated fulfilment modes |
| orderId | String | Path | Mandatory | Its packageReferenceCode which is received in the response |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `shippedDate Date`, `items List<SellerItem>`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializedUniqueId String`, `imageUrl String`, `price Integer`, `siStatusCode String`, `paymentMode String`, `supc String`, `skuCode String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, awbNo: string, shippedDate: integer, items: [{suborderCode: string, orderDate: integer, productName: string, imageUrl: string, price: integer, paymentMode: string, supc: string, skuCode: string}], stateFormRequired: boolean}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /orders/invoice](https://sellerapis.snapdeal.com/reference/ordersinvoice-1)

Orders belonging to any Fulfillment mode except SD+.

Allowed status: PFF

**Request allowed values:**

fulfillmentType - DROPSHIP, VENDOR_SELF, ONESHIP, OCPLUS

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| invoiceUpdates | Map&lt;String, InvoiceCodeUpdate> | Body | Mandatory | It is a Map&lt;String, InvoiceCodeUpdate> where packageReferenceCode is the key and InvoiceCodeUpdate is the value. |

| FieldName | DataType | Description |
| --- | --- | --- |
| fulfillmentType | String | Fulfillment model |
| invoiceCode | String | Invoice code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`invoiceUpdatesResponse Map<String, UpdateResponse>`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {invoiceUpdatesResponse: {SLP108858: {operationSuccessful: boolean}, SLP108855: {operationSuccessful: boolean, errorMessage: string}}}}`
- 400 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `schema unspecified`

## [GET /orders/new/{packageReferenceCode}](https://sellerapis.snapdeal.com/reference/ordersn)


Allowed fulfillment modes are VENDOR_SELF,ONESHIP,OCPLUS,DROPSHIP,FC_VOI.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| fModes | String | Query | Mandatory | Comma separated fulfilment modes |
| packageReferenceCode | String | Path | Mandatory | Its packageReferenceCode which is received in the response |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `courierCode String`, `manifestByDate Date`, `manifestCode String`, `shippedDate Date`, `slaBreach String`, `items List<SellerItem>`, `stateFormRequired boolean`, `updated Date`, `created Date`, `invoiceNumber String`, `courierName String`, `courierDetails Map<String, String>`, `centreCode String`, `centreName String`, `packagingTypeDTO PackagingInfoDTO`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

**packagingTypeDTO**

`packagingMode String`, `packagingType String`, `packagingDetail PackagingDetailDTO`, `additionPackagingDetails List<PackagingDetailDTO>`, `itemLevelPackagingDetails List<ItemLevelPackagingDetails>`

| FieldName | DataType |
| --- | --- |
| code | String |
| description | String |

| FieldName | DataType |
| --- | --- |
| supc | String |
| code | String |
| description | String |

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, awbNo: string, courierCode: string, manifestByDate: integer, manifestCode: string, slaBreach: string, items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, serializedUniqueId: string, attributes: string, imageUrl: string, freebies: string, incentive: boolean, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}], stateFormRequired: boolean, updated: integer, created: integer, invoiceNumber: string, packagingTypeDTO: {packagingMode: string, packagingType: string, packagingDetail: {code: string, description: string}, additionPackagingDetails: [{code: string, description: string}], itemLevelPackagingDetails: [{supc: string, code: string, description: string}]}}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /orders/new](https://sellerapis.snapdeal.com/reference/ordersnew)


Allowed fulfillment modes are VENDOR_SELF,ONESHIP,OCPLUS,DROPSHIP,FC_VOI.

Default pageSize=10

Default pageNumber=1

Allowed orderStatus values are PFF,PRNT

Default  orderStatus = PFF,PRNT

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| fModes | String | Query | Mandatory | Comma separated fulfilment modes |
| orderStatus | String | Query | Optional | Any One of order status values |
| pageSize | int | Query | Optional | pageNumber used for pagination |
| pageNumber | int | Query | Optional | pageSize used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `courierCode String`, `manifestByDate Date`, `manifestCode String`, `shippedDate Date`, `slaBreach String`, `items List<SellerItem>`, `stateFormRequired boolean`, `updated Date`, `created Date`, `invoiceNumber String`, `courierName String`, `courierDetails Map<String, String>`, `centreCode String`, `packagingTypeDTO PackagingInfoDTO`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

**packagingTypeDTO**

`packagingMode String`, `packagingType String`, `packagingDetail PackagingDetailDTO`, `additionPackagingDetails List<PackagingDetailDTO>`, `itemLevelPackagingDetails List<ItemLevelPackagingDetails>`

| FieldName | DataType |
| --- | --- |
| code | String |
| description | String |

| FieldName | DataType |
| --- | --- |
| supc | String |
| code | String |
| Description | String |

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, awbNo: string, courierCode: string, manifestByDate: integer, shippedDate: integer, manifestCode: string, slaBreach: string, items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, serializedUniqueId: string, attributes: string, imageUrl: string, freebies: string, incentive: boolean, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}], stateFormRequired: boolean, updated: integer, created: integer, invoiceNumber: string, courierName: string, centreCode: string, packagingTypeDTO: {packagingMode: string, packagingType: string, packagingDetail: {code: string, description: string}, additionPackagingDetails: [{code: string, description: string}], itemLevelPackagingDetails: [{supc: string, code: string, description: string}]}}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /orders/print](https://sellerapis.snapdeal.com/reference/ordersprint-1)

Orders belonging to any Fulfillment mode except SD+.

Allowed status: PFF
API supports to print packslip and invoice for upto 10 Order codes at a time.

**Request allowed values:**

fulfillmentType - DROPSHIP, VENDOR_SELF, ONESHIP, OCPLUS

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| fulfillmentType | String | Body | Mandatory | Fulfillment model |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of packageReferenceCode |
| thermalEnabled | boolean | Body | --- | Thermal Enabled packSlip Flag |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`downloadLink String`, `orderDetails Map<String, UpdateResponse>`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {downloadLink: string, orderDetails: {SLP815139: {operationSuccessful: boolean}, SLP815137: {operationSuccessful: boolean}}}}`
- 400 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `schema unspecified`

## [POST /orders/reprint](https://sellerapis.snapdeal.com/reference/ordersreprint-1)

Order belonging to any Fulfillment mode except SD+.

Allowed status: PRNT, BARP, AHOS, ASTN, MFG, SHP, FFD

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCode | String | Body | Mandatory | package reference code |
| thermalEnabled | boolean | Body | -- | Thermal Enabled packSlip Flag |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`operationSuccessful boolean`, `errorMessage String`, `downloadLink String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /orders/split](https://sellerapis.snapdeal.com/reference/orderssplit-1)

Sub orders belonging to Dropship, Oneship.

Allowed status: PFF, PRNT
If order is in PRNT state and seller is on Bulk invoice mode or Manual invoice mode, then invoiceCodes field in the request is needed for successful splitting.

**Request allowed values:**

fulfillmentType - DROPSHIP, ONESHIP, OCPLUS

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| subOrderIds | List&lt;List &lt;String> > | Body | Mandatory | List of list of siReferenceCode |
| fulfillmentType | String | Body | Mandatory | Fulfillment model |
| invoiceCodes | LinkedHashSet&lt;String> | Body | Optional | Invoice codes |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /orders/suborder/bulk/imei](https://sellerapis.snapdeal.com/reference/orderssuborderbulkimei-1)

Sub orders belonging to any Fulfillment mode except SD+.

Allowed status: PFF

When orders/new reports serializable = IMEI, submit IMEI in PFF before printing.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| imeiUpdates | Map&lt;String, String> | Body | Mandatory | It is a Map&lt;String,String> where Sub order code is the key and IMEI number is the value. |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`imeiUpdatesResponse Map<String, UpdateResponse>`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {imeiUpdatesResponse: {39648698: {operationSuccessful: boolean}, 39658494: {operationSuccessful: boolean, errorMessage: string}}}}`
- 400 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `schema unspecified`

## [POST /orders/suborder/bulk/status](https://sellerapis.snapdeal.com/reference/orderssuborderbulkstatus)

Sub orders belonging to any Fulfillment mode except SD+.

Allowed status: PFF

**Request allowed values:**

Allowed marking status - OOS

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| subOrderStatusUpdates | Map&lt;String, String> | Body | Mandatory | It is a Map&lt;String, String> where Sub order item reference code is the key and status is the value. |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`subOrderStatusUpdatesResponse Map<String, UpdateResponse>`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {subOrderStatusUpdatesResponse: {SI823006: {operationSuccessful: boolean, errorMessage: string}, SI345668: {operationSuccessful: boolean}}}}`
- 400 application/json `{}`
- 420 application/json `schema unspecified`

## [POST /orders/trackingDetails](https://sellerapis.snapdeal.com/reference/orderstrackingdetails-1)

Orders belonging to only Vendor Self.

Allowed status: PFF

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| trackingDetailsUpdates | Map&lt;String, TrackingDetail> | Body | Mandatory | It is a Map&lt;String, TrackingDetail> where Order code is the key and TrackingDetail is the value. |

**TrackingDetail**

| FieldName | DataType | Description |
| --- | --- | --- |
| courierName | String | Courier name |
| trackingNumber | String | It is the AWB number of the package. |
| trackingLink | String | Tracking url of the package |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`trackingDetailsUpdatesResponse Map<String, UpdateResponse>`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {trackingDetailsUpdatesResponse: {SLP640948: {operationSuccessful: boolean}, SLP646262: {operationSuccessful: boolean, errorMessage: string}}}}`
- 400 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `schema unspecified`

## [POST /products/inventory](https://sellerapis.snapdeal.com/reference/post-update-inventory-for-the-product)

To change inventory levels of upto 1000 SUPCs

### Request

In the request body for each update record either send **supc** or **sku** not both.

List of InventoryFeed objects in the body

**InventoryFeed**

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| supc | String | Body | Either supc or sku is Mandatory | supc |
| sku | String | Body | Either supc or sku is Mandatory | Seller sku(stock keeping unit) |
| availableInventory | Integer | Body | Mandatory | availableInventory |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`uploadId String`

Use above uploadId in  Get feed result api to get the products update status in chronological order.

### HTTP responses

- 200 application/json `schema unspecified (non-JSON example)`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 422 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /products/price](https://sellerapis.snapdeal.com/reference/post-update-price)

Post updates on the seller's price for the given SUPCs with a limit of 1000.

In the request body for each update record either send **supc** or **sku**, not both.

### Request

List of  PricingFeed Objects  in body

**PricingFeed**

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| supc | String | Body | Either supc or sku is Mandatory | supc |
| sku | String | Body | Either supc or sku is Mandatory | Seller sku(stock keeping unit) |
| mrp | Long | Body | Mandatory | mrp |
| sellingPrice | Long | Body | Mandatory | sellingPrice |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`uploadId String`

Use above uploadId in  Get feed result api to get the products update status in chronological order.

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {uploadId: string}}`
- 400 application/json `example only {metadata: {requestId: string, message: string, responseTime: number, requestedURI: string}}`
- 403 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `example only {metadata: {requestId: string, clientId: string, message: string, responseTime: number, requestedURI: string}}`

## [DELETE /notification/subscribe/seller](https://sellerapis.snapdeal.com/reference/seller-notification-de-registration)

### Request

No fields specified.

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`message String`, `statusCode String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {message: string, statusCode: string}}`
- 400 application/json `example only {metadata: {requestId: string, clientId: string, message: string, responseTime: number, requestedURI: string}}`
- 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /notification/subscribe/seller](https://sellerapis.snapdeal.com/reference/seller-notification-registration)

### Request

No fields specified.

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `Requested URI String`, `message String`

**payload**

`message String`, `statusCode String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {message: string, statusCode: string}}`
- 400 application/json `{metadata: {requestId: string, message: string, responseTime: integer, requestedURI: string}}`
- 409, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /seller/config](https://sellerapis.snapdeal.com/reference/sellerconfig)

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`fulfilmentModelCountSRO Set<FulfilmentModelCountInfoSRO>`

**FulfilmentModelCountInfoSRO**

`fulfilmentModelCode String`, `invoiceOption String`, `pffCount Long`, `printCount Long`, `addedToHandoverCount Long`, `specialPanelAccess String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {fulfilmentModelCountSRO: [{fulfilmentModelCode: string, invoiceOption: string, pffCount: integer, printCount: integer, addedToHandoverCount: ?, specialPanelAccess: string}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, message: string, requestedURI: string}}`

## [POST /seller/invoices](https://sellerapis.snapdeal.com/reference/sellerinvoices-1)

Invoice code which has already been added to the seller should not be used.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| invoiceCodes | Set&lt;String> | Body | Mandatory | Set of Invoice codes |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`invoiceSeriesUploadResponse Map<String, UpdateResponse>`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {invoiceSeriesUploadResponse: {new code: {operationSuccessful: boolean}, existing code: {operationSuccessful: boolean, errorMessage: string}}}}`
- 400 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
- 420 application/json `schema unspecified`

## [GET /suborders/allcancelledOrders](https://sellerapis.snapdeal.com/reference/subordersallCancelledOrders)

> Allowed fulfillment modes are VENDOR\_SELF,ONESHIP,OCPLUS,DROPSHIP,FC\_VOI.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description                       |
| :------------ | :------- | :------------ | :---------- | :-------------------------------- |
| fModes        | String   | Query         | Optional    | Comma separated fulfilment modes. |
| suborderCode  | String   | Query         | Mandatory   | suborderCode                      |
### Response

**metadata**

| FieldName    | DataType | Description               |
| :----------- | :------- | :------------------------ |
| requestId    | String   | Unique ID for the request |
| clientId     | String   | Partner Id                |
| responseTime | Long     | Response Time             |
| requestedURI | String   | Requested URI             |
| message      | String   | Error message             |

**payload**

| FieldName | DataType         | Description |
| :-------- | :--------------- | :---------- |
| items     | List&lt;SellerItem> | items       |

**SellerItem**

| FieldName            | DataType       | Description          |
| :------------------- | :------------- | :------------------- |
| suborderCode         | String         | suborderCode         |
| orderDate            | Date           | orderDate            |
| productName          | String         | productName          |
| serializable         | String         | serializable         |
| serializedUniqueId   | String         | serializedUniqueId   |
| attributes           | String         | attributes           |
| imageUrl             | String         | imageUrl             |
| freebies             | String         | freebies             |
| incentive            | Boolean        | incentive            |
| price                | Integer        | price                |
| mrp                  | Integer        | mrp                  |
| siStatusCode         | String         | siStatusCode         |
| updated              | Date           | updated Date         |
| paymentMode          | String         | paymentMode          |
| supc                 | String         | supc                 |
| fulfillmentModelCode | String         | fulfillmentModelCode |
| skuCode              | String         | skuCode              |
| siReferenceCode      | String         | siReferenceCode      |
| customerName         | String         | customerName         |
| customerDetail       | ShippingDetail | customerDetail       |
| deliveryMode         | String         | deliveryMode         |
| orderCode            | String         | Buyer orderCode      |
| packageReferenceCode | String         | packageReferenceCode |
| cancellationReason   | String         | cancellationReason   |

**ShippingDetail**

|         |        |               |
| :------ | :----- | :------------ |
| pincode | String | pincode       |
| city    | String | city          |
| area    | String | area          |
| subArea | String | subArea       |
| state   | String | state         |
| mobile  | String | mobile number |
| email   | String | email         |

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, attributes: string, imageUrl: string, freebies: string, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerName: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /suborders/cancelled](https://sellerapis.snapdeal.com/reference/suborderscancelled)


Allowed fulfillment modes are VENDOR_SELF,ONESHIP,OCPLUS,DROPSHIP,FC_VOI.

Default pageSize=10

Default pageNumber=1

Default duration = 7 days (past 7 days from now)

Max allowed date range is 7 days.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| fModes | String | Query | Mandatory | Comma separated fulfilment modes. |
| pageNumber | int | Query | Optional | pageNumber used for pagination |
| pageSize | int | Query | Optional | pageSize used for pagination |
| startDate | long | Query | Optional | startDate in epoch millisecond format |
| endDate | long | Query | Optional | endDate in epoch millisecond format |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`items List<SellerItem>`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`, `cancellationReason String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, attributes: string, imageUrl: string, freebies: string, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerName: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /suborders/cancelled/{suborderCode}](https://sellerapis.snapdeal.com/reference/suborderscancelledsuborderid)


Allowed fulfillment modes are VENDOR_SELF,ONESHIP,OCPLUS,DROPSHIP,FC_VOI.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| fModes | String | Query | Mandatory | Comma separated fulfilment modes. |
| suborderCode | String | Path | Mandatory | suborderCode |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`items List<SellerItem>`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`, `cancellationReason String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, attributes: string, imageUrl: string, freebies: string, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerName: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /vendorself/manifest](https://sellerapis.snapdeal.com/reference/vendorselfmanifest-2)

Orders belonging to only Vendor Self.

Additional orders join an existing unprinted handover. After printing, create another handover.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of package reference codes |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverCode: string, handOverDetails: {SLP642807: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /vendorself/manifest](https://sellerapis.snapdeal.com/reference/vendorselfmanifest)


Default pageSize=10

Default pageNumber=1
manifest status Allowed values are ALL/PRINTED/UNPRINTED

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| startDate | long | Query | Optional | startDate in epoch millisecond format |
| endDate | long | Query | Optional | endDate in epoch millisecond format |
| status | String | Query | Mandatory | manifest status. |
| pageSize | int | Query | Optional | pageSize used for pagination |
| pageNumber | int | Query | Optional | pageNumber used for pagination |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`manifestSheetList List<ManifestSheetDetail>`

**ManifestSheetDetail**

`courierCode String`, `courierName String`, `manifestNo String`, `manifestId Integer`, `created Date`, `printedOn Date`, `status String`, `packageCount Long`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {manifestSheetList: [{courierCode: string, courierName: string, manifestNo: string, manifestId: integer, created: integer, printedOn: integer, status: string, packageCount: integer}]}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [GET /vendorself/manifest/{code}/orders](https://sellerapis.snapdeal.com/reference/vendorselfmanifestcodeorders-1)

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| code | String | Path | Mandatory | manifestCode |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`packages List<SellerPackage>`

**SellerPackage**

`packageReferenceCode String`, `fulfillmentModelCode String`, `awbNo String`, `courierCode String`, `manifestByDate Date`, `manifestCode String`, `shippedDate Date`, `slaBreach String`, `items List<SellerItem>`, `stateFormRequired boolean`, `updated Date`, `created Date`, `invoiceNumber String`, `courierName String`, `courierDetails Map<String, String>`, `centreCode String`, `centreName String`

**SellerItem**

`suborderCode String`, `orderDate Date`, `productName String`, `serializable String`, `serializedUniqueId String`, `attributes String`, `imageUrl String`, `freebies String`, `incentive Boolean`, `price Integer`, `mrp Integer`, `siStatusCode String`, `updated Date`, `paymentMode String`, `supc String`, `fulfillmentModelCode String`, `skuCode String`, `siReferenceCode String`, `customerName String`, `customerDetail ShippingDetail`, `deliveryMode String`, `orderCode String`, `packageReferenceCode String`

**ShippingDetail**

`pincode String`, `city String`, `area String`, `subArea String`, `state String`, `mobile String`, `email String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {packages: [{packageReferenceCode: string, fulfillmentModelCode: string, awbNo: string, courierCode: string, manifestByDate: integer, manifestCode: string, slaBreach: string, items: [{suborderCode: string, orderDate: integer, productName: string, serializable: string, serializedUniqueId: string, attributes: string, imageUrl: string, freebies: string, incentive: boolean, price: integer, siStatusCode: string, updated: integer, paymentMode: string, supc: string, fulfillmentModelCode: string, skuCode: string, siReferenceCode: string, customerName: string, customerDetail: {pincode: string, city: string, area: string, subArea: string, state: string, mobile: string, email: string}, orderCode: string, deliveryMode: string, packageReferenceCode: string, cancellationReason: string}], stateFormRequired: boolean, invoiceNumber: string}]}}`
- 400 application/json `{}`
- 420 application/json `schema unspecified`

## [PUT /vendorself/manifest/{id}](https://sellerapis.snapdeal.com/reference/vendorselfmanifestid-1)

Orders belonging to only Vendor Self.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| orderCodes | Set&lt;String> | Body | Mandatory | Set of package reference codes |
| id | String | Path | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`handOverDetails Map<String, UpdateResponse>`, `handOverCode String`

`operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {handOverCode: string, handOverDetails: {SLP647161: {operationSuccessful: boolean}}}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /vendorself/manifest/print](https://sellerapis.snapdeal.com/reference/vendorselfmanifestprint-1)

Handover belonging to only Vendor Self.

Allowed only if Manifest is unprinted.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`downloadLink String`, `operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`

## [POST /vendorself/manifest/reprint](https://sellerapis.snapdeal.com/reference/vendorselfmanifestreprint-1)

Handover belonging to only Vendor Self.

Allowed only if Manifest is printed.

### Request

| ParameterName | DataType | ParameterType | Requirement | Description |
| --- | --- | --- | --- | --- |
| handOverCode | String | body | Mandatory | Handover code |

### Response

**metadata**

`requestId String`, `clientId String`, `responseTime Long`, `requestedURI String`, `message String`

**payload**

`downloadLink String`, `operationSuccessful boolean`, `errorMessage String`

### HTTP responses

- 200 application/json `{metadata: {requestId: string, clientId: string, responseTime: integer, requestedURI: string}, payload: {operationSuccessful: boolean, downloadLink: string}}`
- 400, 420 application/json `{metadata: {requestId: string, clientId: string, message: string, responseTime: integer, requestedURI: string}}`
