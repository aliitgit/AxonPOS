-- Read-only inventory. Compare required structure, independent of generated constraint names.
SELECT CONCAT('column|',t.name,'|',c.name,'|',TYPE_NAME(c.user_type_id),'|',c.max_length,'|',
 c.precision,'|',c.scale,'|',c.is_nullable,'|',c.is_identity,'|',c.is_computed,'|',d.definition) AS signature
FROM sys.tables t JOIN sys.columns c ON t.object_id=c.object_id
LEFT JOIN sys.default_constraints d ON d.object_id=c.default_object_id
WHERE t.schema_id=SCHEMA_ID('dbo') AND t.name<>'schema_migrations'
UNION ALL
SELECT CONCAT('index|',t.name,'|',i.type,'|',i.is_unique,'|',i.is_primary_key,'|',i.is_unique_constraint,'|',
 i.filter_definition,'|',STRING_AGG(CONCAT(c.name,':',ic.is_descending_key,':',ic.is_included_column),',')
 WITHIN GROUP(ORDER BY ic.index_column_id))
FROM sys.tables t JOIN sys.indexes i ON t.object_id=i.object_id
JOIN sys.index_columns ic ON ic.object_id=t.object_id AND ic.index_id=i.index_id
JOIN sys.columns c ON c.object_id=t.object_id AND c.column_id=ic.column_id
WHERE t.schema_id=SCHEMA_ID('dbo') AND t.name<>'schema_migrations' AND i.is_disabled=0 AND i.is_hypothetical=0
GROUP BY t.name,i.index_id,i.type,i.is_unique,i.is_primary_key,i.is_unique_constraint,i.filter_definition
UNION ALL
SELECT CONCAT('fk|',OBJECT_NAME(f.parent_object_id),'|',OBJECT_SCHEMA_NAME(f.referenced_object_id),'.',
 OBJECT_NAME(f.referenced_object_id),'|',f.delete_referential_action,'|',f.update_referential_action,'|',
 STRING_AGG(CONCAT(COL_NAME(fc.parent_object_id,fc.parent_column_id),'=',COL_NAME(fc.referenced_object_id,fc.referenced_column_id)),',')
 WITHIN GROUP(ORDER BY fc.constraint_column_id))
FROM sys.foreign_keys f JOIN sys.foreign_key_columns fc ON fc.constraint_object_id=f.object_id
WHERE f.schema_id=SCHEMA_ID('dbo') AND f.is_disabled=0 AND f.is_not_trusted=0
GROUP BY f.object_id,f.parent_object_id,f.referenced_object_id,f.delete_referential_action,f.update_referential_action
UNION ALL
SELECT CONCAT('check|',OBJECT_NAME(parent_object_id),'|',definition) FROM sys.check_constraints
WHERE schema_id=SCHEMA_ID('dbo') AND is_disabled=0 AND is_not_trusted=0
UNION ALL
SELECT CONCAT(o.type COLLATE DATABASE_DEFAULT,'|',o.name,'|',CONVERT(varchar(64),HASHBYTES('SHA2_256',REPLACE(m.definition,CHAR(13),'')),2))
FROM sys.objects o JOIN sys.sql_modules m ON m.object_id=o.object_id
LEFT JOIN sys.triggers tr ON tr.object_id=o.object_id
WHERE o.schema_id=SCHEMA_ID('dbo') AND o.type IN ('TR','V','P','FN','IF','TF') AND ISNULL(tr.is_disabled,0)=0