-- Storage-level synthetic fixture; no real learner data and no forged evidence.
-- Depends on the existing SA01 synthetic workspace and student membership.
DO $$ BEGIN
 IF current_database() <> 'platform_restore_source' OR current_user <> 'platform_restore_test' THEN
  RAISE EXCEPTION 'Studio restore fixture requires the disposable source';
 END IF;
END $$;
BEGIN;
INSERT INTO platform."StudioKnowledgeLearnerHeads"
 (workspace_id,recipient_membership_id,recipient_student_id,last_sequence)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010',0);
COMMIT;
