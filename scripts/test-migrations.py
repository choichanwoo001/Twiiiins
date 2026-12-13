"""Run real SQL twice on legacy synthetic rows, before starting Hibernate."""
from pathlib import Path
import runpy
import subprocess

ROOT = Path(__file__).resolve().parents[1]
COMPOSE = runpy.run_path(str(ROOT / 'scripts/test-stack.py'))['COMPOSE']


def sql(statement):
    result = subprocess.run([*COMPOSE, 'exec', '-T', 'db', 'mysql', '-u', 'root',
                             '-ptest-root-only', '--batch', '--skip-column-names',
                             '--default-character-set=utf8mb4', 'twiiiins_test'],
                            input=statement, text=True, encoding='utf-8', capture_output=True, check=True)
    return result.stdout.strip()


def main():
    try:
        subprocess.run([*COMPOSE, 'up', '-d', '--wait', '--wait-timeout', '180', 'db'], check=True)
        sql("""CREATE TABLE news (id BIGINT AUTO_INCREMENT PRIMARY KEY, date DATE NOT NULL,
             title VARCHAR(255) NOT NULL, description VARCHAR(1000), display_order INT);
             CREATE TABLE news_images (news_id BIGINT NOT NULL, image_url VARCHAR(2048));
             CREATE TABLE users (id BIGINT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(255) NOT NULL UNIQUE, password VARCHAR(255) NOT NULL);
             CREATE TABLE admin_sessions (token_hash VARCHAR(255) PRIMARY KEY, username VARCHAR(255) NOT NULL, expires_at TIMESTAMP NOT NULL);
             INSERT INTO users (username, password) VALUES ('chanwoo', '$2a$10$legacyhash');
             INSERT INTO news VALUES (101,'2026-10-31','Legacy Grüße','Hello <world> & friends',0);
             INSERT INTO news_images VALUES (101,'/uploads/b.png'),(101,'/uploads/a.png');""")
        for _ in range(2):
            for name in ['migrate-newsletter.sql', 'migrate-translations.sql', 'migrate-booking.sql']:
                sql((ROOT / 'scripts' / name).read_text(encoding='utf-8'))
            assert sql("SELECT role FROM users WHERE username='chanwoo'") == 'SUPER_ADMIN'
            assert sql("SELECT active + 0 FROM users WHERE username='chanwoo'") == '1'
            assert sql("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name LIKE 'booking_%'") == '12'
            assert sql("SELECT COUNT(*) FROM booking_google_unconfirmed") == '0'
            assert sql("SELECT COUNT(*) FROM newsletter_deliveries WHERE preparation_failures <> 0") == '0'
            assert sql("SELECT COUNT(*) FROM booking_google_calendars") == '0'
            assert sql("SELECT COUNT(*) FROM booking_notifications") == '0'
            assert sql('SELECT title FROM news WHERE id=101') == 'Legacy Grüße'
            assert sql('SELECT source FROM news WHERE id=101') == 'NEWS'
            assert sql('SELECT body_en FROM news WHERE id=101') == '<p>Hello &lt;world&gt; &amp; friends</p>'
            assert sql('SELECT COUNT(*) FROM news_images WHERE news_id=101') == '2'
            assert sql('SELECT COUNT(*) FROM content_translations') == '0'
            assert sql("SELECT COLUMN_TYPE FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='content_translations' AND column_name='source_text'") == 'longtext'
            assert sql("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='content_translations' AND index_name='uq_translation_field' AND non_unique=0") == '3'
            assert sql("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='newsletter_deliveries' AND index_name='newsletter_recipient' AND non_unique=0") == '2'
        # Recreate the pre-change mailing schema with a queued legacy record.
        sql("""ALTER TABLE newsletter_mailings DROP COLUMN publish_to_news,
                 DROP INDEX newsletter_mailing_scope, DROP COLUMN audience_language,
                 ADD UNIQUE KEY legacy_news_scope (news_id);
             INSERT INTO newsletter_mailings (news_id, title_en, title_de) VALUES (101, 'Legacy mailing', 'Legacy mailing');""")
        migration = (ROOT / 'scripts/migrate-newsletter.sql').read_text(encoding='utf-8')
        sql("""ALTER TABLE newsletter_subscribers DROP INDEX newsletter_email_key, DROP COLUMN email_key,
                 DROP COLUMN status_before_exclusion, DROP COLUMN unsubscribed_at;
             INSERT INTO newsletter_subscribers (email, language, status, created_at, updated_at, unsubscribe_version) VALUES
             ('s.o.lo@gmail.com', 'en', 'ACTIVE', NOW(), NOW(), 'solo-link'),
             ('f.an@gmail.com', 'en', 'ACTIVE', NOW(), NOW(), 'fan-link-1'),
             ('fa.n@gmail.com', 'de', 'EXCLUDED', NOW(), NOW(), 'fan-link-2'),
             ('fan@gmail.com', 'de', 'UNSUBSCRIBED', NOW(), NOW(), 'fan-link-3'),
             ('f.an@example.com', 'en', 'ACTIVE', NOW(), NOW(), 'other-link');""")
        sql(migration)
        assert sql('SELECT publish_to_news + 0 FROM newsletter_mailings WHERE news_id=101') == '1'
        assert sql('SELECT audience_language FROM newsletter_mailings WHERE news_id=101') == 'all'
        assert sql("SELECT email_key FROM newsletter_subscribers WHERE unsubscribe_version='solo-link'") == 'solo@gmail.com'
        assert sql("SELECT email_key FROM newsletter_subscribers WHERE unsubscribe_version='other-link'") == 'f.an@example.com'
        assert sql("SELECT COUNT(*) FROM newsletter_subscribers WHERE unsubscribe_version LIKE 'fan-link-%' AND email_key IS NULL") == '3'
        assert sql("SELECT COUNT(*) FROM newsletter_subscribers WHERE unsubscribe_version='fan-link-2' AND status='EXCLUDED' AND status_before_exclusion IS NULL") == '1'
        assert sql("SELECT COUNT(*) FROM newsletter_subscribers WHERE unsubscribe_version='fan-link-3' AND status='UNSUBSCRIBED' AND unsubscribed_at IS NULL") == '1'
        sql("UPDATE newsletter_subscribers SET unsubscribed_at='2026-11-15 01:02:03.123456' WHERE unsubscribe_version='fan-link-3'")
        sql("INSERT INTO newsletter_mailings (news_id, title_en, title_de, publish_to_news) VALUES (102, 'Email only', 'Email only', b'0');")
        sql("""INSERT INTO newsletter_mailings (news_id, title_en, title_de, audience_language)
             VALUES (103, 'English', 'Deutsch', 'en'), (103, 'English', 'Deutsch', 'de');""")
        # Administrator ordering, explicit source and email-only delivery must survive later migrations.
        sql("UPDATE news SET source='NEWS', title_de='Manuell'; UPDATE news_images SET image_order=9 WHERE image_url='/uploads/a.png';")
        sql(migration)
        assert sql('SELECT source FROM news WHERE id=101') == 'NEWS'
        assert sql("SELECT image_order FROM news_images WHERE image_url='/uploads/a.png'") == '9'
        assert sql('SELECT publish_to_news + 0 FROM newsletter_mailings WHERE news_id=102') == '0'
        assert sql("SELECT GROUP_CONCAT(audience_language ORDER BY audience_language) FROM newsletter_mailings WHERE news_id=103") == 'de,en'
        assert sql("SELECT unsubscribed_at FROM newsletter_subscribers WHERE unsubscribe_version='fan-link-3'") == '2026-11-15 01:02:03.123456'
        assert sql("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='newsletter_subscribers' AND index_name='newsletter_email_key' AND non_unique=0") == '1'
        print('Legacy data, escaping, source classification and migration idempotency passed.')
    finally:
        subprocess.run([*COMPOSE, 'down', '-v', '--remove-orphans'], check=True)


if __name__ == '__main__':
    main()
