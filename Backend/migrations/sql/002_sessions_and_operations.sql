-- Session tokens are never stored. This table contains only random session IDs.
CREATE TABLE dbo.AxonSessions (
    session_id char(64) NOT NULL PRIMARY KEY,
    user_id int NOT NULL REFERENCES dbo.Users(id),
    expires_at datetime2(0) NOT NULL
);
CREATE INDEX IX_AxonSessions_user ON dbo.AxonSessions(user_id);
CREATE INDEX IX_AxonSessions_expiry ON dbo.AxonSessions(expires_at);
-- One receipt per committed financial command. No customer or invoice content.
CREATE TABLE dbo.AxonOperations (
    user_id int NOT NULL,
    operation_id uniqueidentifier NOT NULL,
    fingerprint binary(32) NOT NULL,
    created_at datetime2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY(user_id,operation_id)
);

-- Only add absent codes. Never replace a site's custom assignments.
INSERT dbo.Permissions(code,description)
SELECT code,caption FROM (VALUES
 (N'ADD_USERS',N'إضافة مستخدم عادي'),
 (N'VIEW_ITEMS',N'عرض المواد'),
 (N'VIEW_CUSTOMERS',N'عرض العملاء'),
 (N'MANAGE_CUSTOMERS',N'إدارة العملاء'),
 (N'EDIT_CUSTOMER_BALANCE',N'تسوية أرصدة العملاء'),
 (N'EDIT_VOUCHER',N'تعديل سند قبض'),
 (N'CANCEL_VOUCHER',N'إلغاء سند قبض'),
 (N'VIEW_PROFIT_REPORT',N'عرض كشف الأرباح'),
 (N'BACKUP_DATABASE',N'إنشاء نسخة احتياطية'),
 (N'CHANGE_SALE_PRICE',N'تغيير سعر البيع في الفاتورة'),
 (N'APPLY_DISCOUNT',N'تطبيق خصم على البيع')
) AS requested(code,caption)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Permissions p WHERE p.code=requested.code);
