# Entity relationship diagram

The Prisma schema (`apps/api/prisma/schema.prisma`) is the source of truth for columns. This file shows the 65 tables in groups. Each diagram shows the tables of one group and the foreign keys between them. The text on a line is the foreign key field. A link to a table in another group is not drawn.

## Identity and access

Tables: `Delegation`, `PasswordResetToken`, `Permission`, `RefreshToken`, `Role`, `RolePermission`, `User`, `UserRole`.

```mermaid
erDiagram
    User ||--o{ UserRole : "user"
    User ||--o{ UserRole : "assignedBy"
    User ||--o{ RefreshToken : "user"
    User ||--o{ RefreshToken : "revokedBy"
    User ||--o{ PasswordResetToken : "user"
    User ||--o{ PasswordResetToken : "issuedBy"
    User ||--o{ Delegation : "delegate"
    User ||--o{ Delegation : "delegator"
    Role ||--o{ RolePermission : "role"
    Role ||--o{ UserRole : "role"
    Permission ||--o{ RolePermission : "permission"
```

## Master data

Tables: `Category`, `CustomFieldDefinition`, `Department`, `ItemModel`, `Kit`, `KitItem`, `Location`, `Setting`, `TagSequence`, `Vendor`.

```mermaid
erDiagram
    Department ||--o{ Kit : "department"
    Category ||--o{ CustomFieldDefinition : "category"
    Category ||--o{ ItemModel : "category"
    Category ||--o{ Setting : "category"
    ItemModel ||--o{ KitItem : "itemModel"
    Vendor ||--o{ ItemModel : "preferredVendor"
    Kit ||--o{ Department : "defaultKit"
    Kit ||--o{ KitItem : "kit"
    Location
    TagSequence
```

## Assets and assignments

Tables: `Asset`, `AssetAudit`, `AssetAuditScan`, `AssetHistory`, `AssetTransfer`, `Assignment`, `Disposal`, `Loan`, `LoanReservation`, `MonthlyDepreciation`, `YearEndSnapshot`.

```mermaid
erDiagram
    Asset ||--o{ AssetHistory : "asset"
    Asset ||--o{ AssetAuditScan : "asset"
    Asset ||--o{ Assignment : "asset"
    Asset ||--o{ AssetTransfer : "asset"
    Asset ||--o{ Loan : "asset"
    Asset ||--o{ Disposal : "asset"
    AssetAudit ||--o{ AssetAuditScan : "assetAudit"
    Assignment ||--o{ Disposal : "sourceAssignment"
    AssetTransfer ||--o{ Assignment : "closedByTransfer"
    AssetTransfer ||--o{ Assignment : "openedByTransfer"
    Loan ||--o{ Disposal : "sourceLoan"
    LoanReservation ||--o{ Loan : "reservation"
    Disposal ||--o{ Asset : "pendingDisposal"
    MonthlyDepreciation
    YearEndSnapshot
```

## Stock

Tables: `StockAdjustment`, `StockCount`, `StockCountLine`, `StockLevel`, `StockLocation`, `StockMovement`.

```mermaid
erDiagram
    StockLocation ||--o{ StockLevel : "stockLocation"
    StockLocation ||--o{ StockMovement : "stockLocation"
    StockLocation ||--o{ StockCount : "stockLocation"
    StockLocation ||--o{ StockAdjustment : "stockLocation"
    StockMovement ||--o{ StockAdjustment : "reversesMovement"
    StockCount ||--o{ StockCountLine : "stockCount"
    StockCountLine ||--o{ StockMovement : "stockCountLine"
    StockCountLine ||--o{ StockAdjustment : "stockCountLine"
    StockAdjustment ||--o{ StockMovement : "stockAdjustment"
```

## Requests and approvals

Tables: `Approval`, `ApprovalRule`, `ApprovalRuleStep`, `Comment`, `Request`, `RequestLine`, `RequestType`.

```mermaid
erDiagram
    RequestType ||--o{ Request : "requestType"
    RequestType ||--o{ ApprovalRule : "requestType"
    Request ||--o{ RequestLine : "request"
    Request ||--o{ Comment : "request"
    ApprovalRule ||--o{ RequestType : "approvalRule"
    ApprovalRule ||--o{ ApprovalRuleStep : "rule"
    ApprovalRule ||--o{ Approval : "rule"
```

## Purchasing

Tables: `GoodsReceipt`, `GoodsReceiptLine`, `PurchaseOrder`, `PurchaseOrderLine`, `PurchaseQuote`, `PurchaseRequest`, `PurchaseRequestLine`, `VendorReturn`.

```mermaid
erDiagram
    PurchaseRequest ||--o{ PurchaseRequestLine : "purchaseRequest"
    PurchaseRequest ||--o{ PurchaseQuote : "purchaseRequest"
    PurchaseRequest ||--o{ PurchaseOrder : "purchaseRequest"
    PurchaseRequestLine ||--o{ PurchaseOrderLine : "purchaseRequestLine"
    PurchaseQuote ||--o{ PurchaseRequest : "selectedQuote"
    PurchaseOrder ||--o{ PurchaseOrderLine : "purchaseOrder"
    PurchaseOrder ||--o{ GoodsReceipt : "purchaseOrder"
    PurchaseOrderLine ||--o{ GoodsReceiptLine : "purchaseOrderLine"
    GoodsReceipt ||--o{ GoodsReceiptLine : "goodsReceipt"
    GoodsReceiptLine ||--o{ VendorReturn : "goodsReceiptLine"
```

## Licenses

Tables: `LicenseRenewal`, `LicenseSeat`, `SoftwareLicense`.

```mermaid
erDiagram
    SoftwareLicense ||--o{ LicenseSeat : "license"
    SoftwareLicense ||--o{ LicenseRenewal : "license"
```

## Maintenance

Tables: `MaintenanceSchedule`, `MaintenanceTicket`.

```mermaid
erDiagram
    MaintenanceSchedule ||--o{ MaintenanceTicket : "schedule"
```

## Employee lifecycle

Tables: `ClearanceLine`, `EmployeeEvent`, `LeaverReassignment`.

```mermaid
erDiagram
    EmployeeEvent ||--o{ ClearanceLine : "employeeEvent"
    EmployeeEvent ||--o{ LeaverReassignment : "employeeEvent"
```

## System, audit and imports

Tables: `Attachment`, `AuditLog`, `ImportBatch`, `ImportRowError`, `JobRun`, `Notification`, `PendingAdminChange`.

```mermaid
erDiagram
    Attachment ||--o{ ImportBatch : "attachment"
    ImportBatch ||--o{ ImportRowError : "importBatch"
    AuditLog
    PendingAdminChange
    Notification
    JobRun
```
