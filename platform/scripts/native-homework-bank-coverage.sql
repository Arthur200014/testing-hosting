-- Operator-provided workspace UUID via psql -v workspace_id=...
-- Run only against an explicitly selected authorized snapshot/staging database.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '5s';

WITH
-- Same exact tracks / expected source-catalog numbers as practice-presets.ts
-- and StructuredHomeworkSelection.Supported. Not an official scoring table.
tracks(exam, expected_max) AS (VALUES
  ('ОГЭ'::text,25),
  ('ЕГЭ (профильный уровень)',19),
  ('ЕГЭ (базовый уровень)',21),
  ('ЕГЭ (профильный уровень, сборник Ященко 2027)',20)
),
latest AS MATERIALIZED (
  SELECT t.workspace_id,t.id,t.provider,t.source_id,r.revision,r.exam,r.subject,
         r.number,r.topic,r.subtopic,r.family_id,r.difficulty,r.answer_kind,
         r.source_url,r.stimulus_id,r.stimulus_position
  FROM platform."PracticeTasks" t
  JOIN platform."PracticeTaskRevisions" r
    ON (r.workspace_id,r.task_id,r.revision) =
       (t.workspace_id,t.id,t.latest_revision)
  WHERE t.workspace_id = :'workspace_id'::uuid
    AND r.subject = 'Математика'
    AND r.exam NOT LIKE 'МЦКО%'
),
canonical AS MATERIALIZED (
  SELECT l.*,
         (a.task_id IS NOT NULL) AS has_answer,
         COALESCE(jsonb_typeof(a.answer) = 'object'
                  AND a.answer->>'kind' = l.answer_kind
                  AND l.answer_kind IN ('exact','choice','ordered-table','manual'),
                  false) AS answer_kind_agrees,
         CASE WHEN jsonb_typeof(a.solutions) = 'array'
              THEN jsonb_array_length(a.solutions) > 0
              ELSE false END AS has_solution,
         COALESCE(ac.link_count,0) AS asset_links,
         COALESCE(ac.registered_count,0) AS registered_assets,
         EXISTS (
           SELECT 1 FROM platform."PracticeTaskBanks" b
           WHERE (b.workspace_id,b.task_id,b.revision) =
                 (l.workspace_id,l.id,l.revision)
         ) AS has_bank_link
  FROM latest l
  JOIN tracks tr ON l.exam=tr.exam
  LEFT JOIN platform."PracticeTaskAnswers" a
    ON (a.workspace_id,a.task_id,a.revision) =
       (l.workspace_id,l.id,l.revision)
  LEFT JOIN LATERAL (
    SELECT count(*) AS link_count,count(asset.id) AS registered_count
    FROM platform."PracticeTaskAssets" b
    LEFT JOIN platform."PracticeAssets" asset
      ON (asset.workspace_id,asset.id) = (b.workspace_id,b.asset_id)
    WHERE (b.workspace_id,b.task_id,b.revision) =
          (l.workspace_id,l.id,l.revision)
  ) ac ON true
),
-- A true zero is useful: do not infer coverage from only observed numbers.
numbers AS (
  SELECT tr.exam,n.number,true AS expected
  FROM tracks tr CROSS JOIN LATERAL generate_series(1,tr.expected_max) n(number)
  UNION
  SELECT DISTINCT c.exam,c.number,false
  FROM canonical c JOIN tracks tr ON c.exam=tr.exam
  WHERE c.number NOT BETWEEN 1 AND tr.expected_max
),
by_number AS (
  SELECT n.exam,n.number,n.expected,
         count(c.id) AS task_count,
         count(c.id) FILTER (WHERE c.has_answer) AS answer_rows,
         count(c.id) FILTER (WHERE NOT c.has_answer) AS missing_answer_rows,
         count(c.id) FILTER (WHERE c.answer_kind_agrees) AS answer_kind_agrees,
         count(c.id) FILTER (WHERE c.has_answer AND NOT c.answer_kind_agrees) AS answer_kind_mismatch,
         count(c.id) FILTER (WHERE c.has_solution) AS nonempty_solution_arrays,
         count(c.id) FILTER (WHERE c.answer_kind='exact') AS exact_count,
         count(c.id) FILTER (WHERE c.answer_kind='choice') AS choice_count,
         count(c.id) FILTER (WHERE c.answer_kind='ordered-table') AS ordered_table_count,
         count(c.id) FILTER (WHERE c.answer_kind='manual') AS manual_count,
         count(c.id) FILTER (WHERE c.answer_kind IS NULL OR c.answer_kind NOT IN ('exact','choice','ordered-table','manual')) AS unsupported_answer_kind,
         count(DISTINCT (c.topic,c.subtopic)) FILTER (WHERE c.id IS NOT NULL) AS taxonomy_pairs,
         count(DISTINCT c.family_id) FILTER (WHERE c.id IS NOT NULL AND COALESCE(btrim(c.family_id),'')<>'') AS distinct_families,
         count(c.id) FILTER (WHERE COALESCE(btrim(c.family_id),'')='') AS missing_family,
         count(c.id) FILTER (WHERE COALESCE(btrim(c.source_id),'')<>'') AS source_id_present,
         count(DISTINCT (c.provider,c.source_id)) FILTER (WHERE c.id IS NOT NULL AND COALESCE(btrim(c.source_id),'')<>'') AS distinct_provider_source_pairs,
         count(c.id) FILTER (WHERE COALESCE(btrim(c.source_url),'')<>'') AS source_url_present,
         count(c.id) FILTER (WHERE c.has_bank_link) AS bank_link_present,
         count(c.id) FILTER (WHERE c.asset_links>0) AS tasks_with_asset_links,
         COALESCE(sum(c.asset_links),0) AS asset_links,
         COALESCE(sum(c.registered_assets),0) AS registered_asset_links,
         COALESCE(sum(c.asset_links-c.registered_assets),0) AS unregistered_asset_links
  FROM numbers n
  LEFT JOIN canonical c ON (n.exam,n.number)=(c.exam,c.number)
  GROUP BY n.exam,n.number,n.expected
),
-- Only aggregate taxonomy labels, not raw family IDs or source/provider fields.
by_prototype AS (
  SELECT exam,number,topic,subtopic,COALESCE(NULLIF(btrim(difficulty),''),'(не указана)') AS difficulty,
         COALESCE(answer_kind,'(не указан)') AS answer_kind,count(*) AS task_count,
         count(*) FILTER (WHERE has_answer) AS answer_rows,
         count(*) FILTER (WHERE answer_kind_agrees) AS answer_kind_agrees,
         count(*) FILTER (WHERE has_solution) AS nonempty_solution_arrays,
         count(DISTINCT family_id) FILTER (WHERE COALESCE(btrim(family_id),'')<>'') AS distinct_families
  FROM canonical GROUP BY 1,2,3,4,5,6
),
-- An alternative taxonomy row cannot fill canonical native-homework coverage.
-- Compare null-safe tuple; one task can have several classification rows.
alias_only AS (
  SELECT c.exam,c.number,c.topic,c.subtopic,
         count(DISTINCT l.id) AS distinct_tasks,
         count(DISTINCT l.id) FILTER (WHERE (l.exam,l.number) IS DISTINCT FROM (c.exam,c.number)) AS cross_track_or_number,
         count(DISTINCT l.id) FILTER (WHERE (l.exam,l.number) IS NOT DISTINCT FROM (c.exam,c.number)) AS taxonomy_only,
         count(DISTINCT l.id) FILTER (WHERE NOT EXISTS (SELECT 1 FROM tracks tr WHERE tr.exam=l.exam)) AS unsupported_canonical_track
  FROM latest l
  JOIN platform."PracticeTaskClassifications" c
    ON (c.workspace_id,c.task_id,c.revision) = (l.workspace_id,l.id,l.revision)
  JOIN tracks tr ON c.exam=tr.exam
  WHERE c.subject='Математика'
    AND (l.exam,l.number,l.topic,l.subtopic) IS DISTINCT FROM (c.exam,c.number,c.topic,c.subtopic)
  GROUP BY c.exam,c.number,c.topic,c.subtopic
),
-- Check all current canonical OGE rows sharing a provider/stimulus, including
-- unexpected extra rows (>5). Never count separate providers as one family.
oge_groups AS (
  SELECT provider,stimulus_id,count(*) AS members,
         count(*) FILTER (WHERE number BETWEEN 1 AND 5 AND stimulus_position=number) AS positioned_members,
         count(DISTINCT number) FILTER (WHERE number BETWEEN 1 AND 5) AS distinct_numbers,
         bool_and(answer_kind_agrees) AS answer_metadata_complete
  FROM canonical
  WHERE exam='ОГЭ' AND COALESCE(btrim(provider),'')<>'' AND COALESCE(btrim(stimulus_id),'')<>''
  GROUP BY provider,stimulus_id
  HAVING bool_or(number BETWEEN 1 AND 5)
),
oge_group_counts AS (
  SELECT count(*) AS groups_with_valid_identity,
         count(*) FILTER (WHERE members=5 AND positioned_members=5 AND distinct_numbers=5) AS complete_groups,
         count(*) FILTER (WHERE members=5 AND positioned_members=5 AND distinct_numbers=5 AND answer_metadata_complete) AS complete_groups_with_answer_metadata,
         count(*) FILTER (WHERE NOT (members=5 AND positioned_members=5 AND distinct_numbers=5)) AS incomplete_or_overfull_groups,
         (SELECT count(*) FROM canonical WHERE exam='ОГЭ' AND number BETWEEN 1 AND 5
           AND (COALESCE(btrim(provider),'')='' OR COALESCE(btrim(stimulus_id),'')='')) AS ungroupable_tasks
  FROM oge_groups
),
output AS (
  SELECT '01_track_summary'::text AS section,exam,NULL::int AS number,
         jsonb_build_object('expected_numbers',count(*) FILTER(WHERE expected),
           'present_canonical_numbers',count(*) FILTER(WHERE expected AND task_count>0),
           'missing_canonical_numbers',count(*) FILTER(WHERE expected AND task_count=0),
           'numbers_with_answer_metadata',count(*) FILTER(WHERE expected AND answer_kind_agrees>0),
           'unexpected_numbers',count(*) FILTER(WHERE NOT expected),
           'canonical_tasks',sum(task_count)) AS metrics
  FROM by_number GROUP BY exam
  UNION ALL
  SELECT '02_number_coverage',exam,number,to_jsonb(n)-'exam'-'number' FROM by_number n
  UNION ALL
  SELECT '03_prototype_breakdown',exam,number,to_jsonb(p)-'exam'-'number' FROM by_prototype p
  UNION ALL
  SELECT '04_alias_only',exam,number,to_jsonb(a)-'exam'-'number' FROM alias_only a
  UNION ALL
  SELECT '05_oge_group_integrity','ОГЭ',NULL::int,to_jsonb(g) FROM oge_group_counts g
)
SELECT section,exam,number,metrics FROM output
ORDER BY section,exam,number NULLS FIRST,metrics::text;

ROLLBACK;
