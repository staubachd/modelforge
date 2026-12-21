-- Einmalig als root in MariaDB ausführen (phpMyAdmin → SQL, oder per SSH:
--   mysql -u root -p < deploy/schema_and_user.sql )
-- Die Tabellen legt die App beim ersten Start selbst an.
-- Passwort unten ändern und dasselbe in .env bei DB_PASSWORD eintragen.

CREATE DATABASE IF NOT EXISTS ai_to_3dprint
    CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'ai3d'@'localhost' IDENTIFIED BY 'BITTE_AENDERN';
CREATE USER IF NOT EXISTS 'ai3d'@'127.0.0.1' IDENTIFIED BY 'BITTE_AENDERN';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, INDEX, ALTER
    ON ai_to_3dprint.* TO 'ai3d'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, INDEX, ALTER
    ON ai_to_3dprint.* TO 'ai3d'@'127.0.0.1';

FLUSH PRIVILEGES;
