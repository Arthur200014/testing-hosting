-- Read-only verification of the known schema-8 contract and synthetic row.
-- The exact same query is run before pg_dump and after pg_restore + migrate.
BEGIN TRANSACTION READ ONLY;
DO $$ BEGIN
 IF current_database() NOT IN ('platform_restore_source','platform_restore_target') OR current_user <> 'platform_restore_test' THEN
  RAISE EXCEPTION 'Studio restore check requires disposable database';
 END IF;
 IF (SELECT count(*) FROM public."__EFMigrationsHistory" WHERE "MigrationId" IN (
    '20261231010000_StudioFormativeGames',
    '20261231011000_StudioLessonActivations',
    '20261231012000_StudioCompositionProvenance',
    '20261231023000_StudioBankAssessment',
    '20261231024000_StudioReviewedKnowledge',
    '20261231024500_StudioBankAssessmentCancellation')) <> 6
 THEN RAISE EXCEPTION 'Missing Studio schema-8 migration'; END IF;
 IF (SELECT count(*) FROM information_schema.tables WHERE table_schema='platform' AND table_type='BASE TABLE' AND table_name IN (
    'StudioFormativeGames','StudioLessonActivations','StudioCompositionProvenance',
    'StudioBankAssessments','StudioBankAssessmentItems','StudioBankAssessmentAnswers',
    'StudioKnowledgeLearnerHeads','StudioReviewedKnowledgeEvidence')) <> 8
 THEN RAISE EXCEPTION 'Missing Studio schema-8 table'; END IF;
 IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='platform'
       AND table_name='StudioBankAssessments' AND is_nullable='YES'
       AND (column_name,data_type) IN (('cancelled_at','timestamp with time zone'),
          ('cancellation_operation_id','uuid'),('cancelled_by_membership_id','uuid'),('cancellation_reason','text'))) <> 4
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid='platform."StudioBankAssessments"'::regclass
       AND conname IN ('studio_bank_assessment_cancellation_state','studio_bank_assessment_cancellation_actor')
       AND convalidated) <> 2
 OR NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='platform' AND tablename='StudioBankAssessments'
       AND indexname='studio_bank_assessment_active'
       AND indexdef LIKE '%submitted_at IS NULL%cancelled_at IS NULL%')
 THEN RAISE EXCEPTION 'Missing Studio assessment cancellation storage contract'; END IF;
 IF (SELECT count(*) FROM platform."StudioKnowledgeLearnerHeads" h
       JOIN platform."WorkspaceStudentMemberships" m ON (m."WorkspaceId",m."Id",m."StudentId")
       =(h.workspace_id,h.recipient_membership_id,h.recipient_student_id)
       WHERE h.workspace_id='00000000-0000-0000-0000-000000000001'
         AND h.recipient_membership_id='00000000-0000-0000-0000-000000000011'
         AND h.recipient_student_id='00000000-0000-0000-0000-000000000010'
         AND h.last_sequence=0) <> 1
 THEN RAISE EXCEPTION 'Missing restored Studio learner-head row or membership link'; END IF;
END $$;
WITH tables(name) AS (VALUES ('StudioFormativeGames'),('StudioLessonActivations'),('StudioCompositionProvenance'),
    ('StudioBankAssessments'),('StudioBankAssessmentItems'),('StudioBankAssessmentAnswers'),
    ('StudioKnowledgeLearnerHeads'),('StudioReviewedKnowledgeEvidence'))
SELECT encode(sha256(convert_to(jsonb_build_object(
 'columns',(SELECT jsonb_agg(jsonb_build_array(c.table_name,c.column_name,c.ordinal_position,c.data_type,c.is_nullable,c.column_default)
    ORDER BY c.table_name,c.ordinal_position) FROM information_schema.columns c JOIN tables t ON t.name=c.table_name WHERE c.table_schema='platform'),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.relname,k.conname,k.contype,pg_get_constraintdef(k.oid)) ORDER BY c.relname,k.conname)
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN tables t ON t.name=c.relname WHERE n.nspname='platform'),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(p.tablename,p.indexname,p.indexdef) ORDER BY p.tablename,p.indexname)
    FROM pg_indexes p JOIN tables t ON t.name=p.tablename WHERE p.schemaname='platform'),
 'learnerHeads',(SELECT jsonb_agg(to_jsonb(h) ORDER BY h.workspace_id,h.recipient_membership_id)
    FROM platform."StudioKnowledgeLearnerHeads" h)
 )::text,'UTF8')),'hex');
ROLLBACK;
