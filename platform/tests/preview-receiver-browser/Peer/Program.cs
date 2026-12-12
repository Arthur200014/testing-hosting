using Microsoft.AspNetCore.SignalR;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using TestingHosting.Platform.Boards;
var builder=WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(o=>o.Listen(IPAddress.Loopback,0));
builder.Logging.ClearProviders();builder.Services.AddSignalR(o=>o.MaximumParallelInvocationsPerClient=1);
builder.Services.AddSingleton<Rig>();var app=builder.Build();var root=Directory.GetCurrentDirectory();
app.MapHub<Peer>("/hubs/board-rt01");
app.MapGet("/{v}/{role}",(string v,string role)=>v is "old" or "fixed"&&role is "teacher" or "pupil"
    ?Results.File(Path.Combine(root,"page.html"),"text/html"):Results.NotFound());
app.MapGet("/{v}/editor/{name}",(string v,string name)=>v is "old" or "fixed"&&name is "transient-preview.mjs" or "signalr-transport.mjs" or "room-route.mjs"
    ?Results.File(Path.Combine(root,v,"editor",name),"text/javascript"):Results.NotFound());
app.MapPost("/case/{name}",(string name,Rig r)=>{r.Begin(name);return Results.NoContent();});
app.MapGet("/stats",(Rig r)=>Results.Json(r.Stats()));
await app.StartAsync();File.WriteAllText(Path.Combine(root,"endpoint"),app.Urls.Single());await app.WaitForShutdownAsync();
internal sealed class Rig:IDisposable {
 public readonly object Gate=new();public readonly SignalRBoardPreviewStore Store=new(TimeProvider.System);
 public string Name="happy";public string? Original;public long Start;public int W,R,SpareJoins,InRead,PeakRead,Live,PeakLive,Closed,Cancelled;
 public readonly List<object> Events=[];
 public long Ms=>Start==0?0:(long)Stopwatch.GetElapsedTime(Start).TotalMilliseconds;
 public void Log(string kind,int n=0,int seq=0){lock(Gate){if(Events.Count<200)Events.Add(new {t=Ms,kind,n,seq});}}
 public void Begin(string name){lock(Gate){if(Live!=0)throw new Exception("old connections still active");Name=name;Original=null;Start=0;W=R=SpareJoins=InRead=PeakRead=PeakLive=Closed=Cancelled=0;Events.Clear();}}
 public object Stats(){lock(Gate)return new {name=Name,armed=Original!=null,ms=Ms,publishes=W,reads=R,spareJoins=SpareJoins,activeReads=InRead,peakReads=PeakRead,live=Live,peakLive=PeakLive,closed=Closed,cancelled=Cancelled,events=Events.ToArray()};}
 public Task Until(int ms,CancellationToken ct)=>Task.Delay((int)Math.Max(0,ms-Ms),ct);
 public void Dispose()=>Store.Dispose();
}
internal sealed class Peer(Rig rig):Hub {
 // This is a synthetic loopback peer, not the platform's production auth/DB.
 private string Role=>(string)(Context.Items["role"]??throw new HubException("ACCESS_DENIED"));
 private BoardPrototypeEndpoints.Permit Scope()=>new("w","b",Role,Role,"test",0,long.MaxValue,"jti","member",Role=="editor"?"teacher":"student","session","owner",Guid.Empty);
 public override Task OnConnectedAsync(){lock(rig.Gate){rig.Live++;rig.PeakLive=Math.Max(rig.Live,rig.PeakLive);}return Task.CompletedTask;}
 public override Task OnDisconnectedAsync(Exception? err){rig.Store.Remove(Context.ConnectionId);lock(rig.Gate){rig.Live--;rig.Closed++;}return Task.CompletedTask;}
 public async Task<object> JoinPreview(string token){
   if(token is not ("editor" or "viewer"))throw new HubException("ACCESS_DENIED");
   var ct=Context.ConnectionAborted;bool spare;
   lock(rig.Gate){spare=token=="viewer"&&rig.Original!=null&&Context.ConnectionId!=rig.Original;if(spare)rig.SpareJoins++;}
   if(spare){
      rig.Log("spare-join");if(rig.Name=="deny"){await Task.Delay(100,ct);throw new HubException("ACCESS_DENIED");}
      if(rig.Name=="silent")await Task.Delay(Timeout.Infinite,ct);
      else await Task.Delay(rig.Name is "freeze" or "dead" or "fence"?120:2450,ct);
   }
   Context.Items["role"]=token;return new {protocolVersion=1,previewVersion=1,previewWaitVersion=1,workspace="w",board="b",role=token};
 }
 public async Task<object> WaitPreview(long after){
   var permit=Scope();var ct=Context.ConnectionAborted;
   bool tracked=Role=="viewer"&&(after>=0||rig.Original!=null);int n=0;bool old;
   lock(rig.Gate){
      if(tracked&&rig.Original==null){rig.Original=Context.ConnectionId;rig.Start=Stopwatch.GetTimestamp();}
      old=Context.ConnectionId==rig.Original;
      if(tracked){n=++rig.R;rig.InRead++;rig.PeakRead=Math.Max(rig.PeakRead,rig.InRead);}
   }
   try{
      if(tracked)rig.Log(old?"primary-read":"replacement-read",n);
      if(tracked&&old&&n==1&&rig.Name=="dead"){await Task.Delay(150,ct);Context.Abort();ct.ThrowIfCancellationRequested();throw new OperationCanceledException();}
      if(tracked&&old&&n==1&&rig.Name is "freeze" or "silent" or "deny" or "retire" or "fence")await Task.Delay(Timeout.Infinite,ct);
      if(tracked&&old&&(rig.Name=="slow"||rig.Name=="late")&&n<=2)await rig.Until(n==1?(rig.Name=="late"?2800:2050):4200,ct);
      else if(after>=0)await rig.Store.WaitForChangeAsync(permit,after,ct);
      if(rig.Name=="deny"&&rig.SpareJoins>0&&Role=="viewer")throw new HubException("ACCESS_DENIED");
      var projection=rig.Store.Exchange(Context.ConnectionId,permit,null);
      if(tracked)rig.Log(old?"primary-projection":"replacement-projection",n,projection.Previews.FirstOrDefault()?.Sequence??0);
      return projection;
   }catch(OperationCanceledException){if(tracked){lock(rig.Gate)rig.Cancelled++;rig.Log("read-cancelled",n);}throw;}
   finally{if(tracked){lock(rig.Gate)rig.InRead--;}}
 }
 public async Task<object> PublishPreview(SignalRBoardPreviewStore.Update? update){
   var permit=Scope();if(Role!="editor"||update!=null&&!SignalRBoardPreviewStore.Valid(update))throw new HubException("ACCESS_DENIED");
   int n;lock(rig.Gate){n=++rig.W;}
   if((rig.Name=="slow"||rig.Name=="late")&&n<=5)await rig.Until(new[]{1700,1940,2200,2330,2450}[n-1],Context.ConnectionAborted);
   var reply=rig.Store.Publish(Context.ConnectionId,permit,update);
   rig.Log("apply",n,update?.Sequence??0);return reply;
 }
}
