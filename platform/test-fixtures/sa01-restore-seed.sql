-- Only the disposable restore source, after the real EF migrations.
DO $$ BEGIN
 IF current_database() <> 'platform_restore_source' OR current_user <> 'platform_restore_test' THEN
  RAISE EXCEPTION 'Synthetic restore fixture requires the disposable source';
 END IF;
END $$;
BEGIN;
INSERT INTO platform."Students" ("Id","DisplayName","IsActive","CreatedAt")
VALUES ('00000000-0000-0000-0000-000000000010','Synthetic restore pupil',true,now());
INSERT INTO platform."WorkspaceStudentMemberships" ("Id","WorkspaceId","StudentId","ProgramId","CodeHash","IsActive","CreatedAt")
VALUES ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000002',sha256(convert_to('restore-synthetic-code','UTF8')),true,now());
INSERT INTO platform."TeacherClasses" ("Id","WorkspaceId","RequestId","StudentMembershipId","StudentId","Title","Kind","IsArchived","CreatedAt")
VALUES ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010','Synthetic restore class','individual',false,now());
INSERT INTO platform."InteractiveSessions" (workspace_id,id,material_id,material_version,mode,individual_class_id)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','ege-task17-planimetry-kitchen-v1',1,'personal','00000000-0000-0000-0000-000000000012');
INSERT INTO platform."InteractiveParticipants" (workspace_id,session_id,membership_id,student_id)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010');
INSERT INTO platform."InteractiveStreams" (workspace_id,session_id,stream,revision,bytes,archived_through)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','student/00000000000000000000000000000011',2,128,1);
-- Storage fixtures, not a claim that the payload passed the runtime game validator.
INSERT INTO platform."InteractiveEventArchive" (workspace_id,session_id,stream,revision,actor,operation_id,kind,target,value,base_revision)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','student/00000000000000000000000000000011',1,'00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000015','object','restore-probe','{"answer":42}'::jsonb,0);
INSERT INTO platform."InteractiveEvents" (workspace_id,session_id,stream,revision,actor,operation_id,kind,target,value,base_revision)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','student/00000000000000000000000000000011',2,'00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000016','object','restore-probe','{"answer":43}'::jsonb,1);
INSERT INTO platform."InteractiveCheckpoints" (workspace_id,session_id,stream,revision,frames,saturated)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','student/00000000000000000000000000000011',1,'[{"revision":1,"value":{"answer":42}}]'::jsonb,false);
INSERT INTO platform."TeacherFileAssets" ("Id","WorkspaceId","RequestId","FileName","ContentType","Sha256","SizeBytes","CreatedAt","UploadTitle")
SELECT '00000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000018','restore.txt','text/plain',upper(encode(sha256(data),'hex')),octet_length(data),now(),'Synthetic restore file'
FROM (SELECT convert_to('synthetic restore bytes','UTF8') AS data) s;
INSERT INTO platform."TeacherFileContents" ("WorkspaceId","FileId","Bytes")
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000017',convert_to('synthetic restore bytes','UTF8'));
INSERT INTO platform."TeacherMaterials" ("Id","WorkspaceId","Title","Url","CreatedAt","FileAssetId")
VALUES ('00000000-0000-0000-0000-000000000019','00000000-0000-0000-0000-000000000001','Synthetic restore file','',now(),'00000000-0000-0000-0000-000000000017');
INSERT INTO platform."TeacherClassMaterialLinks" ("Id","WorkspaceId","RequestId","MaterialId","IndividualClassId","CreatedAt")
VALUES ('00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000019','00000000-0000-0000-0000-000000000012',now());
COMMIT;
