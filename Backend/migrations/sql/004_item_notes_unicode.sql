-- Keep the existing 500 characters, including Arabic in non-Arabic databases.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID('dbo.items')
           AND name='notes' AND TYPE_NAME(user_type_id)='varchar' AND max_length=500)
    ALTER TABLE dbo.items ALTER COLUMN notes nvarchar(500) NULL;
