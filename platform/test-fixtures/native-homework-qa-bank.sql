-- Synthetic bank. Only called by the isolated native-homework QA runner.
BEGIN;
DO $$ BEGIN
 IF (current_database() <> 'platform_tests' AND current_database() !~ '^tas_homework_qa_[0-9a-f]{12}$') OR (SELECT count(*) FROM platform."Workspaces") <> 2
 OR (SELECT count(*) FROM platform."Workspaces" WHERE "Slug" IN ('tas-homework-qa-north','tas-homework-qa-south')) <> 2
 THEN RAISE EXCEPTION 'Isolated homework fixture refused'; END IF;
END $$;
CREATE TEMP TABLE homework_fixture AS
 SELECT w."Id" AS workspace_id, w."Slug" AS slug, n, f,
 md5(w."Slug" || ':' || f || ':' || n)::uuid AS task_id
 FROM platform."Workspaces" w CROSS JOIN generate_series(1,9) n CROSS JOIN generate_series(1,6) f
 WHERE f<=2 OR (f=3 AND n<=5) OR (f>=4 AND n=6);
INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title)
 SELECT "Id",'qa-homework-bank','QA Банк' FROM platform."Workspaces";
INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title)
 SELECT "Id",'qa-partial-bank','QA Частичный банк' FROM platform."Workspaces";
INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision)
 SELECT workspace_id,task_id,CASE WHEN f IN (1,3) THEN 'qa-homework-a' WHEN f=2 THEN 'qa-homework-b' ELSE 'qa-homework-ege' END,'fixture-'||f||'-'||n,1 FROM homework_fixture;
INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,
 family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
 SELECT workspace_id,task_id,1,CASE f WHEN 4 THEN 'ЕГЭ (базовый уровень)' WHEN 5 THEN 'ЕГЭ (профильный уровень)' WHEN 6 THEN 'ЕГЭ (профильный уровень, сборник Ященко 2027)' ELSE 'ОГЭ' END,'Математика',n,
 CASE WHEN n<=5 THEN 'Практическая математика' ELSE 'Числа' END,'QA прототип',
 'qa-prototype-'||n,'easy',
 CASE WHEN n<=5 THEN CASE WHEN f=3 THEN 'qa-stimulus-alt' ELSE 'qa-stimulus-shared' END END,
 CASE WHEN n<=5 THEN n END,
 CASE WHEN n<=5 THEN jsonb_build_array(jsonb_build_object('type','text','text','QA общее условие: комплект '||f),
   jsonb_build_object('type','text','text','QA номер '||n||': билет стоит 2 рубля. Найдите стоимость '||n||' билетов.'))
 ELSE jsonb_build_array(jsonb_build_object('type','text','text','QA номер '||n||': вычислите 2+'||n)) END,
 CASE WHEN n=7 THEN 'choice' WHEN n=8 THEN 'manual' WHEN n=9 THEN 'ordered-table' ELSE 'exact' END,
 CASE WHEN n=7 THEN '["9","10","11"]'::jsonb END,
 CASE WHEN n=9 THEN '{"columns":2,"maxRows":2,"requiredRows":2}'::jsonb END,
 repeat('a',64) FROM homework_fixture;
INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic)
 SELECT workspace_id,task_id,1,CASE f WHEN 4 THEN 'ЕГЭ (базовый уровень)' WHEN 5 THEN 'ЕГЭ (профильный уровень)' WHEN 6 THEN 'ЕГЭ (профильный уровень, сборник Ященко 2027)' ELSE 'ОГЭ' END,'Математика',n,
 CASE WHEN n<=5 THEN 'Практическая математика' ELSE 'Числа' END,'QA прототип' FROM homework_fixture;
INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref)
 SELECT workspace_id,task_id,1,'qa-homework-bank','qa' FROM homework_fixture;
INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref)
 SELECT workspace_id,task_id,1,'qa-partial-bank','qa-partial' FROM homework_fixture WHERE f=2 AND n<=4;
INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
 SELECT workspace_id,task_id,1,
 CASE WHEN n=8 THEN '{"kind":"manual"}'::jsonb
 WHEN n=7 THEN '{"kind":"choice","accepted":["9"],"choices":["9","10","11"]}'::jsonb
 WHEN n=9 THEN '{"kind":"ordered-table","spec":{"columns":2,"maxRows":2,"requiredRows":2},"acceptedTables":[[["1","2"],["3","4"]]]}'::jsonb
 ELSE jsonb_build_object('kind','exact','accepted',jsonb_build_array(CASE WHEN n<=5 THEN (n*2)::text ELSE (2+n)::text END)) END,
 jsonb_build_array(jsonb_build_object('title','QA_PRIVATE_SOLUTION_'||f||'_'||n,
 'blocks',jsonb_build_array(jsonb_build_object('type','text','text','QA_PRIVATE_SOLUTION_'||f||'_'||n))))
 FROM homework_fixture;
COMMIT;
