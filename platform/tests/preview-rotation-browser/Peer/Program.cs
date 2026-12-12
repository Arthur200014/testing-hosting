using Microsoft.AspNetCore.SignalR;
using System.Net;
using System.Text.Json;
using TestingHosting.Platform.Boards;

var builder=WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(o=>o.Listen(IPAddress.Loopback,0));
builder.Logging.ClearProviders();
builder.Services.AddSignalR(o=>o.MaximumParallelInvocationsPerClient=1);
builder.Services.AddSingleton<Rig>();
var root=Directory.GetCurrentDirectory();
var app=builder.Build();
app.MapHub<Peer>("/hubs/board-rt01");
app.MapGet("/",()=>Results.File(Path.Combine(root,"page.html"),"text/html"));
app.MapGet("/board/editor/{file}",(string file)=>file is
    "scene-client.mjs" or "transient-preview.mjs" or "signalr-transport.mjs" or "room-route.mjs" or "reconcile.mjs" or "hosted-no-legacy.mjs"
    ? Results.File(Path.Combine(root,"editor",file),"text/javascript") : Results.NotFound());
app.MapGet("/lesson-board-ui.mjs",()=>Results.File(Path.Combine(root,"lesson-board-ui.mjs"),"text/javascript"));
app.MapGet("/fractional.mjs",()=>Results.File(Path.Combine(root,"fractional.mjs"),"text/javascript"));
app.MapGet("/stats",(Rig r)=>Results.Json(r.Stats()));
app.MapPost("/start/{epoch:long}",(long epoch,Rig r)=>{r.Begin(epoch);return Results.NoContent();});
await app.StartAsync();File.WriteAllText(Path.Combine(root,"endpoint"),app.Urls.Single());await app.WaitForShutdownAsync();

internal sealed class Rig:IDisposable {
 public readonly object Gate=new();public readonly SignalRBoardPreviewStore Store=new(TimeProvider.System);
 public long Start;public int Live,PeakLive,Submitted,Rejected;
 public readonly List<object> Events=[];public readonly List<object> Journal=[];public readonly Dictionary<string,int> MessageIds=[];
 public readonly Dictionary<(int member,int generation),int> PreviewJoinCounts=[];
 public readonly int[] Active=new int[4],PeakReads=new int[4];
 public long Now=>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();public long Ms=>Now-Start;
 public void Log(string kind,int member,int generation,int seq=0){lock(Gate){if(Events.Count<1500)Events.Add(new {t=Ms,kind,member,generation,seq});}}
 public void Begin(long start){
    lock(Gate){if(Start!=0||Live!=0)throw new Exception("Test already running");Start=start;}
 }
 public object Stats(){lock(Gate)return new {ms=Ms,live=Live,peak=PeakLive,submitted=Submitted,rejected=Rejected,commits=Journal.Count,reads=PeakReads.ToArray(),events=Events.ToArray()};}
 public Task Until(int ms,CancellationToken ct)=>Task.Delay((int)Math.Max(0,ms-Ms),ct);
 public void Dispose()=>Store.Dispose();
}
internal sealed class Peer(Rig r):Hub {
 // Local synthetic identities only. Real SignalR transport and board projection store.
 private int M=>(int)Context.Items["m"]!;private int G=>(int)Context.Items["g"]!;
 private CancellationToken Ct=>Context.ConnectionAborted;
 private void Log(string k,int seq=0)=>r.Log(k,M,G,seq);
 private void Verify(){
    if(!Context.Items.TryGetValue("expiry",out var exp)||r.Now>=(long)exp!){
      lock(r.Gate)r.Rejected++;throw new HubException("ACCESS_DENIED");
    }
 }
 private BoardPrototypeEndpoints.Permit Scope(){Verify();return new("w","b","p"+M,"editor","test",0,(long)Context.Items["expiry"]!/1000,"tag","m"+M,M==0?"teacher":"student","session","owner",Guid.Empty);}
 public override Task OnConnectedAsync(){lock(r.Gate){r.Live++;r.PeakLive=Math.Max(r.Live,r.PeakLive);}return Task.CompletedTask;}
 public override Task OnDisconnectedAsync(Exception? err){r.Store.Remove(Context.ConnectionId);if(Context.Items.ContainsKey("m"))Log("close-"+Context.Items["kind"]);lock(r.Gate)r.Live--;return Task.CompletedTask;}
 public Task<object> Join(string token)=>Open(token,false);
 public Task<object> JoinPreview(string token)=>Open(token,true);
 private async Task<object> Open(string token,bool preview){
   var f=token.Split(':');int m=int.Parse(f[0]),g=int.Parse(f[1]);long exp=long.Parse(f[2])*1000;
   if(m is <0 or >3 || g<0||g>2)throw new HubException("ACCESS_DENIED");
   var kind=preview?"preview":"main";Context.Items["m"]=m;Context.Items["g"]=g;Context.Items["expiry"]=exp;Context.Items["kind"]=kind;
   int count=0;if(preview)lock(r.Gate){var k=(m,g);count=r.PreviewJoinCounts[k]=r.PreviewJoinCounts.GetValueOrDefault(k)+1;}
   Log("join-"+kind,count);Verify();
   // Representative controlled lags, not measured per-request server latencies.
   if(g==1){
      var delay=!preview?new[]{0,850,2540,2920}[m]:count==1?new[]{0,1870,849,532}[m]:new[]{0,598,723,700}[m];
      await Task.Delay(delay,Ct);
   }
   Verify();Log("ready-"+kind,count);
   return new {protocolVersion=1,previewVersion=1,previewWaitVersion=1,workspace="w",board="b",role="editor"};
 }
 public async Task<object> WaitPreview(long after){
   var permit=Scope();int m=M;lock(r.Gate)r.PeakReads[m]=Math.Max(r.PeakReads[m],++r.Active[m]);
   try{
    if(after==-1) Log("initial");
    if(after>=0)await r.Store.WaitForChangeAsync(permit,after,Ct);
    if(G==0&&r.Ms>=500&&r.Ms<725)await r.Until(new[]{660,680,662,615}[m],Ct);
    if(G==0&&M==2&&r.Ms>=1160&&r.Ms<=1320)await r.Until(1320,Ct);
    if(G==0&&M==3&&r.Ms>=2120&&r.Ms<=2526)await r.Until(2526,Ct);
    if(G==1&&after==-1)await Task.Delay(new[]{0,636,808,810}[m],Ct);
    Verify();var result=r.Store.Exchange(Context.ConnectionId,permit,null);int seq=result.Previews.FirstOrDefault()?.Sequence??0;
    if(seq>0||after==-1)Log("projection",seq);return result;
   }finally{lock(r.Gate)r.Active[m]--;}
 }
 public async Task<object> PublishPreview(SignalRBoardPreviewStore.Update? update){
   var permit=Scope();if(M!=1||update!=null&&!SignalRBoardPreviewStore.Valid(update))throw new HubException("ACCESS_DENIED");
   if(update!=null){
      if(G==0&&update.Sequence==1)await r.Until(551,Ct);else await Task.Delay(490,Ct);
   }
   Ct.ThrowIfCancellationRequested();Verify();var result=r.Store.Publish(Context.ConnectionId,permit,update);Log("apply",update?.Sequence??0);
   // Distinguish application from delivery of the return frame: signal held input ACK while renewing.
   if(G==0&&update?.Sequence==1)await r.Until(617,Ct);
   return result;
 }
 public object ReplayLegacy(long after){
   Verify();
   lock(r.Gate)return new {ok=true,frames=r.Journal.Skip((int)after).ToArray(),more=false};
 }
 public object SubmitLegacy(JsonElement frame){
   Verify();if(M!=1)throw new HubException("ACCESS_DENIED");var id=frame.GetProperty("messageId").GetString()!;
   lock(r.Gate){
      r.Submitted++;
      if(!r.MessageIds.TryGetValue(id,out var seq)){
       seq=r.Journal.Count+1;r.MessageIds[id]=seq;
       r.Journal.Add(new {seq,iv=frame.GetProperty("iv").GetString(),ciphertext=frame.GetProperty("ciphertext").GetString(),fileIds=Array.Empty<string>()});
      }
      Log("commit",seq);return new {ok=true,seq,messageId=id};
   }
 }
}
