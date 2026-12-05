#!/usr/bin/env python3
"""Materialize only in a clean detached disposable worktree; never alter main."""
import pathlib
import subprocess
import sys
import os

root=pathlib.Path(sys.argv[1]).resolve()
fixture=pathlib.Path(__file__).resolve().parent
assert os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("TAS_DISPOSABLE_CANARY")=="1"
assert root.name=="candidate" and root.parent.name.startswith("tas-sa03-canary-")
assert not subprocess.check_output(["git","status","--porcelain"],cwd=root).strip()
assert subprocess.run(["git","symbolic-ref","-q","HEAD"],cwd=root).returncode==1

def replace(path, changes):
    p=root/path
    s=p.read_text()
    for before,after in changes:
        assert s.count(before)==1, f"candidate patch anchor mismatch: {path}"
        s=s.replace(before,after)
    p.write_text(s)

prefix="platform/src/Platform.Api/InteractiveLessons/"
(root/(prefix+"InteractiveCanary.cs")).write_bytes((fixture/"InteractiveCanary.cs.fixture").read_bytes())
replace(prefix+"InteractiveEndpoints.cs",[
('    internal static void Register(WebApplicationBuilder builder) =>\n        builder.Services.AddSingleton<InteractiveJournal>();',
'''    internal static void Register(WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton<InteractiveJournal>();
        builder.Services.AddSingleton<InteractiveCanary>();
    }'''),
('        var enabled=app.Configuration.GetValue<bool>("InteractiveLessons:Enabled");',
'''        var enabled=app.Configuration.GetValue<bool>("InteractiveLessons:Enabled");
        var canary=app.Services.GetRequiredService<InteractiveCanary>();'''),
('                if(!enabled)return Results.Ok(new InteractiveJournal.PracticeFeed(false,false,[]));',
'''                if(!await canary.Allows(Workspace(p),db,ct))
                    return Results.Ok(new InteractiveJournal.PracticeFeed(false,false,[]));'''),
('        var allowed = StartupConfiguration.GetAllowedOrigins(app.Configuration);',
'''        app.Use(async (http,next) =>
        {
            var path=http.Request.Path;
            if(http.User.Identity?.IsAuthenticated==true &&
                (path.StartsWithSegments("/api/v1/teacher/interactive-lessons") ||
                 path.StartsWithSegments("/api/v1/student/interactive-lessons")) &&
                path!="/api/v1/teacher/interactive-lessons/practice-results" &&
                !await canary.Allows(Workspace(http.User),
                    http.RequestServices.GetRequiredService<PlatformDbContext>(),http.RequestAborted))
            {http.Response.StatusCode=404;return;}
            await next(http);
        });
        var allowed = StartupConfiguration.GetAllowedOrigins(app.Configuration);''')
])
replace(prefix+"InteractiveHub.cs",[
('    TimeProvider clock, InteractiveJournal journal) : Hub',
 '    TimeProvider clock, InteractiveJournal journal, InteractiveCanary canary) : Hub'),
('        var session=await journal.Get(b.Workspace,b.SessionId,Context.ConnectionAborted);',
'''        if(!await canary.Allows(b.Workspace,db,Context.ConnectionAborted))
            throw new HubException("ACCESS_DENIED");
        var session=await journal.Get(b.Workspace,b.SessionId,Context.ConnectionAborted);''')
])
replace("platform/interactive-library.mjs",[
(" const api=async(path,body)=>{",
''' const validSession=s=>s&&uuid.test(s.id||'')&&typeof s.materialId==='string'&&Number.isSafeInteger(s.materialVersion)&&s.materialVersion>0&&Object.hasOwn(modes,s.mode)&&validClass({kind:s.classKind,id:s.classId});
 const validMaterial=m=>m&&typeof m.id==='string'&&Number.isSafeInteger(m.version)&&m.version>0&&typeof m.title==='string'&&typeof m.path==='string'&&typeof m.launchReady==='boolean';
 const incompatible=()=>new Error('Версия интерактивного урока несовместима.');
 const api=async(path,body)=>{'''),
("  return response.json();",
'''  const value=await response.json();
  if(path==='catalog'&&(!Array.isArray(value)||!value.every(validMaterial)))throw incompatible();
  if(path.startsWith('sessions?')&&(!Array.isArray(value)||!value.every(validSession)))throw incompatible();
  if(path==='sessions'&&body&&(!validSession(value)||value.materialId!==body.materialId||value.materialVersion!==body.materialVersion||value.classId!==body.classId||value.classKind!==body.classKind||value.mode!==body.mode))throw incompatible();
  return value;'''),
("  }catch(e){if(g===generation&&seq===request){rows=[];notice=e.message;failure=true;}}",
 "  }catch(e){if(g===generation&&seq===request){catalog=null;rows=[];notice=e.message;failure=true;}}"),
("  }catch(e){if(g===generation){notice=e.message;failure=true;}}",
 "  }catch(e){if(g===generation){catalog=null;rows=[];notice=e.message;failure=true;}}")
])
