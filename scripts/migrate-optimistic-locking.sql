-- MySQL 8. Additive and repeatable optimistic locking migration for CMS entities.
DELIMITER $$
DROP PROCEDURE IF EXISTS studio_add_version_column$$
CREATE PROCEDURE studio_add_version_column(IN table_name_arg VARCHAR(64))
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = table_name_arg)
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = table_name_arg AND column_name = 'version') THEN
    SET @studio_ddl = CONCAT('ALTER TABLE `', table_name_arg, '` ADD COLUMN `version` BIGINT NOT NULL DEFAULT 0');
    PREPARE studio_stmt FROM @studio_ddl;
    EXECUTE studio_stmt;
    DEALLOCATE PREPARE studio_stmt;
  END IF;
END$$
DELIMITER ;

CALL studio_add_version_column('concerts');
CALL studio_add_version_column('projects');
CALL studio_add_version_column('contacts');
CALL studio_add_version_column('music');
CALL studio_add_version_column('videos');
CALL studio_add_version_column('equipment');
CALL studio_add_version_column('download_files');

DROP PROCEDURE studio_add_version_column;
