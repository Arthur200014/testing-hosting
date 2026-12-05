#!/usr/bin/env python3
"""Real sequential Docker/PG rehearsal. No remote target, registry, secrets or restore."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[3]
ORIGIN = "http://127.0.0.1:18081"
BASE = "19d4a6af065f3a1f0183c4086d7333eea46b054a"
MIGRATION = "20990101000000_SyntheticReleaseRehearsal"
PREFIX = "tas-sa03-rehearsal-" + secrets.token_hex(6)
DB, NETWORK, VOLUME, API = (PREFIX + "-" + name for name in ("db", "net", "data", "api"))
IMAGES = [PREFIX + ":base", PREFIX + ":candidate"]
PASSWORD = secrets.token_hex(24)
PG_PASSWORD = secrets.token_hex(24)
EVIDENCE = Path(os.environ.get("SA03_REHEARSAL_EVIDENCE", str(ROOT / "release-rehearsal-evidence.json")))
report = {"scope": "disposable-loopback-only", "baseline": BASE, "events": [], "result": "FAIL"}
spec = importlib.util.spec_from_file_location("verify_release", ROOT / "platform/scripts/verify-release.py")
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)

def save():
    EVIDENCE.parent.mkdir(parents=True, exist_ok=True)
    EVIDENCE.write_text(json.dumps(report, indent=2) + "\n")

def event(name, **details):
    row = {"step": name, **details}
    report["events"].append(row)
    print(json.dumps(row), flush=True)
    save()

def check(condition, message):
    if not condition:
        raise AssertionError(message)

def run(*args, cwd=ROOT, env=None, capture=True, required=True, data=None):
    # Only generated synthetic secrets exist. Never dump env, HTTP bodies or subprocess arguments.
    p = subprocess.run(args, cwd=cwd, env=env, input=data, text=True,
                       stdout=subprocess.PIPE if capture else None,
                       stderr=subprocess.PIPE if capture else None, timeout=600)
    if required and p.returncode:
        raise RuntimeError(f"{args[0]} {args[1]} exited {p.returncode}")
    return p

def out(*args, **kw):
    return run(*args, **kw).stdout.strip()

def docker(*args, **kw):
    return run("docker", *args, **kw)

def sql(statement):
    return out("docker", "exec", "-i", DB, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
               "-U", "platform_tests", "-d", "platform_tests", data=statement)

def scalar(statement):
    return sql(statement + ";")

def image_build(path, image):
    sha = out("git", "rev-parse", "HEAD", cwd=path)
    check(not out("git", "status", "--porcelain", cwd=path), "build checkout must be clean")
    source = out("bash", "platform/scripts/release-source-id.sh", cwd=path)
    docker("build", "--target", "runtime", "--build-arg", "TAS_BUILD_COMMIT="+sha,
           "-t", image, str(path / "platform"), capture=False)
    image_id = out("docker", "image", "inspect", "--format", "{{.Id}}", image)
    meta = json.loads(out("docker", "run", "--rm", "--entrypoint", "cat", image, "/app/tas-release.json"))
    check(meta == {"schema": 1, "commit": sha, "sourceId": source}, "image provenance mismatch")
    event("image-built", commit=sha, source=source, imageId=image_id)
    return sha, source, image_id

def wait_until(predicate, message, seconds=90):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        if predicate():
            return
        time.sleep(1)
    raise AssertionError(message)

def request(path, status, *, data=None, token=None, raw=None, identity=None):
    headers = {"Cache-Control": "no-cache"}
    if data is not None:
        raw = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    elif raw is not None:
        headers["Content-Type"] = "application/octet-stream"
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(ORIGIN+path, data=raw, headers=headers)
    opener = urllib.request.build_opener(probe.NoRedirect())
    try:
        response = opener.open(req, timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        check(response.status == status, f"{path.split('?')[0]} expected {status}, got {response.status}")
        if identity:
            check(response.headers.get("X-TAS-Commit") == identity[0] and
                  response.headers.get("X-TAS-Source") == identity[1], "API response from unexpected build")
        return response.read()

def json_request(*args, **kwargs):
    return json.loads(request(*args, **kwargs))

def login(side, identity):
    response = json_request("/api/v1/teacher-sessions", 200, identity=identity,
        data={"email": side+"@example.invalid", "password": PASSWORD})
    check(response["workspaceRole"] == "owner" and not response["restrictedPilot"], "unexpected role or access mode")
    return response

def create_records(side, label, identity, login_result, existing=None):
    token = login_result["accessToken"]
    program = json_request("/api/v1/teacher/programs", 200, token=token, identity=identity)
    check(len(program) == 1, "unexpected synthetic program count")
    if existing is None:
        student_req, file_req = str(uuid.uuid4()), str(uuid.uuid4())
    else:
        student_req, file_req = existing["studentRequest"], existing["fileRequest"]
    student = json_request("/api/v1/teacher/students", 201 if existing is None else 200,
        token=token, identity=identity, data={"requestId": student_req, "programId": program[0]["id"],
            "studentName": side+"-"+label, "profile": {"notes": "synthetic release rehearsal"}})
    payload = (side+"-"+label+" synthetic file bytes").encode()
    file = json_request("/api/v1/teacher/files/"+file_req+"?fileName=release.txt&title="+side+"-"+label,
        201 if existing is None else 200, token=token, identity=identity, raw=payload)
    result = {"studentRequest": student_req, "fileRequest": file_req,
              "membership": student["membershipId"], "student": student["studentId"],
              "file": file["fileId"], "material": file["id"], "payload": payload}
    if existing is not None:
        check(result == existing, "idempotent retry changed a durable record")
    return result

def verify_records(logins, records, identity):
    for side, auth in logins.items():
        token = auth["accessToken"]
        own = records[side]
        pupils = json_request("/api/v1/teacher/students", 200, token=token, identity=identity)
        materials = json_request("/api/v1/teacher/materials", 200, token=token, identity=identity)
        check({x["membershipId"] for x in pupils} == {x["membership"] for x in own}, "pupil count/identity changed")
        check({x["id"] for x in materials} == {x["material"] for x in own}, "material count/identity changed")
        for record in own:
            data = request("/api/v1/teacher/files/"+record["file"]+"/content", 200, token=token, identity=identity)
            check(data == record["payload"], "stored file bytes changed")
        other = next(s for s in logins if s != side)
        for record in records[other]:
            request("/api/v1/teacher/files/"+record["file"]+"/content", 404, token=token, identity=identity)
            request("/api/v1/teacher/students/"+record["membership"], 404, token=token, identity=identity)

def db_fingerprint():
    # Ignore sessions generated by the probe, migrations and rehearsal-only tables.
    # Include durable tenant, pupil, library metadata, request IDs and binary bytes.
    names = ["Workspaces","Programs","WorkspaceMemberships","Students","WorkspaceStudentMemberships",
             "TeacherFileAssets","TeacherFileContents","TeacherMaterials"]
    parts = ", ".join("'"+n+"', (SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) FROM platform.\""+n+"\" t)" for n in names)
    return scalar("SELECT encode(sha256(convert_to(jsonb_build_object("+parts+")::text,'UTF8')),'hex')")

def history():
    return sql('SELECT "MigrationId" FROM public."__EFMigrationsHistory" ORDER BY "MigrationId";').splitlines()

def db_identity():
    return (out("docker","inspect","--format","{{.Id}}",DB),
            out("docker","inspect","--format","{{range .Mounts}}{{.Name}}{{end}}",DB),
            scalar("SELECT system_identifier::text FROM pg_control_system()"))

def stop_api():
    docker("stop", "-t", "10", API, required=False)
    docker("rm", API, required=False)

def start_api(image, hosted=True):
    env = dict(os.environ)
    config = {
        "Database__ConnectionString": "Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password="+PG_PASSWORD,
        "Jwt__Issuer": "tas-rehearsal", "Jwt__Audience": "tas-rehearsal", "Jwt__SigningKey": JWT,
        "Jwt__LifetimeMinutes": "10", "StudentCodes__Pepper": PEPPER,
        "Cors__AllowedOrigins__0": ORIGIN, "ASPNETCORE_URLS": "http://+:8080",
        "ASPNETCORE_ENVIRONMENT": "IntegrationTests", "DOTNET_EnableDiagnostics": "0",
        "BoardPrototype__Enabled": "true", "BoardPrototype__HostedPilot": str(hosted).lower(),
        "BoardPrototype__HostedOrigin": ORIGIN, "BoardPrototype__SigningKey": BOARD_KEY,
        "BoardPrototype__SceneRootKey": SCENE_KEY, "BoardSignalR__Enabled": str(hosted).lower(),
        "BoardSignalR__HostedContractTest": str(hosted).lower(),
    }
    env.update(config)
    args = ["run","-d","--name",API,"--network",NETWORK,"-p","127.0.0.1:18081:8080"]
    for key in config:
        args += ["--env",key]
    docker(*args,image,env=env)
    check(out("docker","inspect","--format","{{.Image}}",API)==out("docker","image","inspect","--format","{{.Id}}",image),
          "unexpected container image")

def ready():
    def healthy():
        state=out("docker","inspect","--format","{{.State.Status}}",API)
        check(state!="exited", "candidate process exited before readiness")
        return probe.fetch(ORIGIN,"/health/ready")[0]==200
    wait_until(healthy, "API did not become ready")

def gate(identity, expected, admitted):
    result = probe.verify(ORIGIN, identity[0], identity[1], isolated=True)
    event("release-gate", expected=expected, observed=result["result"], expectedCommit=identity[0],
          observedCommit=result["observedCommit"], checks=result["checks"], admittedBefore=admitted)
    check(result["result"] == expected, "release gate outcome differs from expected")
    # Only a green complete probe may advance the synthetic promotion marker.
    return identity[0] if result["result"] == "PASS" else admitted

def random_key():
    import base64
    return base64.b64encode(secrets.token_bytes(48)).decode()

JWT, PEPPER = random_key(), random_key()
import base64
BOARD_KEY, SCENE_KEY = (base64.b64encode(secrets.token_bytes(32)).decode() for _ in range(2))

def rehearsal(base_path, candidate_path):
    base = image_build(base_path, IMAGES[0])
    candidate = image_build(candidate_path, IMAGES[1])
    check(base[:2] != candidate[:2] and base[1] != candidate[1], "revisions must have distinct source inputs")
    report.update(baselineCommit=base[0], candidateCommit=candidate[0], rehearsalCheckout=out("git","rev-parse","HEAD"))
    docker("network","create",NETWORK)
    docker("volume","create",VOLUME)
    env = dict(os.environ, POSTGRES_DB="platform_tests", POSTGRES_USER="platform_tests", POSTGRES_PASSWORD=PG_PASSWORD)
    docker("run","-d","--name",DB,"--network",NETWORK,"--network-alias","test-db",
           "--mount","type=volume,source="+VOLUME+",target=/var/lib/postgresql/data",
           "--env","POSTGRES_DB","--env","POSTGRES_USER","--env","POSTGRES_PASSWORD","postgres:17-alpine",env=env)
    wait_until(lambda: docker("exec",DB,"pg_isready","-h","127.0.0.1","-U","platform_tests","-d","platform_tests",required=False).returncode==0,
               "isolated PostgreSQL not ready")
    database = db_identity()
    check(database[1] == VOLUME, "not the disposable data volume")
    start_api(IMAGES[0]); ready()
    admitted = gate(base,"PASS",None)
    check(admitted==base[0], "baseline not admitted")
    event("baseline-admitted",commit=admitted)
    records = {"north": [], "south": []}
    logins = {}
    for side in records:
        request("/api/v1/teacher-signups",201,identity=base,data={"email":side+"@example.invalid","password":PASSWORD})
        logins[side]=login(side,base)
        records[side].append(create_records(side,"before",base,logins[side]))
    verify_records(logins,records,base)
    before = db_fingerprint()
    before_history = history()
    check(MIGRATION not in before_history and len(before_history)>0, "unexpected baseline migrations")
    event("baseline-data",fingerprint=before,migrationCount=len(before_history),students=2,files=2)
    stop_api()
    # Candidate migration creates a table then fails. ENTRYPOINT must never start API.
    start_api(IMAGES[1])
    wait_until(lambda: out("docker","inspect","--format","{{.State.Status}}",API)=="exited",
               "failed migration did not terminate startup")
    check(int(out("docker","inspect","--format","{{.State.ExitCode}}",API))!=0,"migration failure exited successfully")
    migration_log=docker("logs",API)
    logs=migration_log.stdout + migration_log.stderr
    check("SA03_REHEARSAL_PREREQUISITE_MISSING" in logs,"unexpected failure cause")
    check(probe.fetch(ORIGIN,"/health/live")[0]==0,"failed migration exposed web server")
    check(gate(candidate,"FAIL",admitted)==base[0],"failed migration admitted")
    check(history()==before_history and scalar('SELECT to_regclass(\'platform."ReleaseRehearsalLedger"\') IS NULL')=="t",
          "failed migration left partial DDL/history")
    check(db_identity()==database and db_fingerprint()==before,"failed migration changed durable data")
    event("migration-rejected",historyUnchanged=True,partialDdlAbsent=True,dataUnchanged=True,admittedCommit=admitted)
    stop_api()
    # Fix only the synthetic prerequisite; no downgrade, reset or restoring a dump.
    sql("CREATE TABLE public.sa03_rehearsal_allow (ok boolean NOT NULL); INSERT INTO public.sa03_rehearsal_allow VALUES (true);")
    start_api(IMAGES[1],hosted=False); ready()
    check(history()==before_history+[MIGRATION],"additive migration history not exactly once")
    check(scalar('SELECT count(*) FROM platform."ReleaseRehearsalLedger" WHERE marker=\'expanded\'')=="2",
          "additive migration failed to cover both synthetic workspaces")
    check(db_fingerprint()==before and db_identity()==database,"migration changed old records")
    check(probe.fetch(ORIGIN,"/health/migrations")[0]==200 and probe.fetch(ORIGIN,"/board-pilot/board/")[0]==404,
          "partial release fault not reproduced")
    check(gate(candidate,"FAIL",admitted)==base[0],"partial release admitted")
    event("partial-release-rejected",admittedCommit=admitted,migrationApplied=True,editorMissing=True)
    # Deliberately emulate an acknowledged write reaching the healthy API on the
    # failed release via PRIVATE loopback. This is not promotion or public traffic.
    logins={side:login(side,candidate) for side in records}
    for side in records:
        records[side].append(create_records(side,"partial",candidate,logins[side]))
    verify_records(logins,records,candidate)
    latest = db_fingerprint()
    check(latest != before,"partial release did not actually commit new data")
    event("private-acknowledged-writes",fingerprint=latest,students=4,files=4)
    stop_api()
    # Retry the very same immutable image with corrected test-only config.
    start_api(IMAGES[1],hosted=True); ready()
    check(db_identity()==database and history()==before_history+[MIGRATION] and db_fingerprint()==latest,
          "retry changed database, migration history or acknowledged writes")
    logins={side:login(side,candidate) for side in records}
    verify_records(logins,records,candidate)
    for side in records:
        for label, saved in zip(("before","partial"),records[side]):
            create_records(side,label,candidate,logins[side],existing=saved)
    check(db_fingerprint()==latest,"replayed requests duplicated or changed durable records")
    admitted=gate(candidate,"PASS",admitted)
    check(admitted==candidate[0],"healthy candidate not admitted")
    event("forward-retry-admitted",commit=admitted,identicalImage=candidate[2],
          sameDatabase=True,sameVolume=True,migrationAppliedOnce=True,allDataUnchanged=True,
          idempotentStudentAndFileRequests=8,students=4,files=4,crossWorkspaceDenied=True)
    # A second normal deployment of the same image is also harmless.
    stop_api(); start_api(IMAGES[1]); ready()
    check(gate(candidate,"PASS",admitted)==candidate[0],"repeat deploy not admitted")
    check(db_identity()==database and history()==before_history+[MIGRATION] and db_fingerprint()==latest,
          "repeat deployment changed durable data")
    event("repeat-update-pass",commit=admitted,sameDatabase=True,dataUnchanged=True,migrationsAppliedOnce=True)
    report["result"]="PASS"
    save()

def main():
    save()
    # Refuse local accidental use; only a GitHub-hosted CI job explicitly opts in.
    check(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("TAS_DISPOSABLE_RELEASE_REHEARSAL")=="1",
          "requires explicit disposable CI job")
    # Make the complete source snapshots independent of files in the runner.
    with tempfile.TemporaryDirectory(prefix=PREFIX+"-") as tmp:
        base_path=Path(tmp)/"baseline"
        candidate_path=Path(tmp)/"candidate"
        try:
            run("git","worktree","add","--detach",str(base_path),BASE)
            run("git","worktree","add","--detach",str(candidate_path),"HEAD")
            migration = candidate_path/"platform/src/Platform.Api/Persistence/Migrations"/(MIGRATION+".cs")
            check(not migration.exists(),"synthetic migration already exists")
            migration.write_bytes((Path(__file__).with_name("SyntheticReleaseRehearsal.cs.fixture")).read_bytes())
            run("git","add",str(migration),cwd=candidate_path)
            run("git","-c","user.name=SA03 synthetic CI","-c","user.email=synthetic@example.invalid",
                "commit","-m","Synthetic additive migration for disposable release rehearsal",cwd=candidate_path)
            rehearsal(base_path,candidate_path)
        finally:
            # Only resources generated by this script; never prune or touch any external DB.
            stop_api()
            docker("rm","-f",DB,required=False)
            docker("volume","rm",VOLUME,required=False)
            docker("network","rm",NETWORK,required=False)
            for image in IMAGES:
                docker("image","rm",image,required=False)
            for path in (base_path,candidate_path):
                run("git","worktree","remove","--force",str(path),required=False)

if __name__=="__main__":
    main()
