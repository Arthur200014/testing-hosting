-- Read-only on a disposable restore database. Emit only a deterministic
-- fingerprint of synthetic rows; compare source and restored copies.
BEGIN TRANSACTION READ ONLY;
DO $$ BEGIN
 IF current_database() NOT IN ('platform_restore_source','platform_restore_target') OR current_user <> 'platform_restore_test' THEN
  RAISE EXCEPTION 'Synthetic restore check requires disposable database';
 END IF;
 IF (SELECT count(*) FROM platform."InteractiveEventHistory") <> 2
 OR (SELECT count(*) FROM platform."InteractiveEvents") <> 1
 OR (SELECT count(*) FROM platform."InteractiveEventArchive") <> 1
 OR (SELECT count(*) FROM platform."InteractiveStreams" WHERE revision=2 AND archived_through=1) <> 1
 OR (SELECT count(*) FROM platform."InteractiveCheckpoints" WHERE revision=1 AND frames='[{"revision":1,"value":{"answer":42}}]'::jsonb) <> 1
 OR (SELECT count(*) FROM platform."InteractiveEventHistory" WHERE revision=1 AND value='{"answer":42}'::jsonb AND operation_id='00000000-0000-0000-0000-000000000015') <> 1
 OR (SELECT count(*) FROM platform."InteractiveEventHistory" WHERE revision=2 AND value='{"answer":43}'::jsonb AND operation_id='00000000-0000-0000-0000-000000000016') <> 1
 OR (SELECT count(*) FROM platform."InteractiveParticipants" p
     JOIN platform."InteractiveSessions" s ON (s.workspace_id,s.id)=(p.workspace_id,p.session_id)
     JOIN platform."TeacherClasses" c ON (c."WorkspaceId",c."Id")=(s.workspace_id,s.individual_class_id)
     JOIN platform."WorkspaceStudentMemberships" m ON (m."WorkspaceId",m."Id",m."StudentId")=(p.workspace_id,p.membership_id,p.student_id)
     WHERE c."StudentMembershipId"=m."Id") <> 1
 OR (SELECT count(*) FROM platform."TeacherFileAssets" a
     JOIN platform."TeacherFileContents" b ON (b."WorkspaceId",b."FileId")=(a."WorkspaceId",a."Id")
     JOIN platform."TeacherMaterials" m ON (m."WorkspaceId",m."FileAssetId")=(a."WorkspaceId",a."Id")
     JOIN platform."TeacherClassMaterialLinks" l ON (l."WorkspaceId",l."MaterialId")=(m."WorkspaceId",m."Id")
     JOIN platform."TeacherClasses" c ON (c."WorkspaceId",c."Id")=(l."WorkspaceId",l."IndividualClassId")
     WHERE upper(encode(sha256(b."Bytes"),'hex'))=a."Sha256" AND octet_length(b."Bytes")=a."SizeBytes"
       AND b."Bytes"=convert_to('synthetic restore bytes','UTF8')) <> 1
 THEN RAISE EXCEPTION 'Restored event history, checkpoint, relationship or file hash mismatch';
 END IF;
END $$;
SELECT encode(sha256(convert_to(jsonb_build_object(
 'history',(SELECT jsonb_agg(to_jsonb(h) ORDER BY revision) FROM platform."InteractiveEventHistory" h),
 'streams',(SELECT jsonb_agg(to_jsonb(s) ORDER BY stream) FROM platform."InteractiveStreams" s),
 'checkpoints',(SELECT jsonb_agg(to_jsonb(c) ORDER BY stream) FROM platform."InteractiveCheckpoints" c),
 'participants',(SELECT jsonb_agg(to_jsonb(p) ORDER BY membership_id) FROM platform."InteractiveParticipants" p),
 'sessions',(SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM platform."InteractiveSessions" s),
 'files',(SELECT jsonb_agg(to_jsonb(f) ORDER BY "Id") FROM platform."TeacherFileAssets" f),
 'contents',(SELECT jsonb_agg(to_jsonb(b) ORDER BY "FileId") FROM platform."TeacherFileContents" b),
 'links',(SELECT jsonb_agg(to_jsonb(l) ORDER BY "Id") FROM platform."TeacherClassMaterialLinks" l)
 )::text,'UTF8')),'hex');
ROLLBACK;
