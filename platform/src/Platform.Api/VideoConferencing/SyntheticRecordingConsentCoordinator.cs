namespace TestingHosting.Platform.VideoConferencing;

// Test-only composition seam, not registered with any web host. A real media
// provider cannot be substituted through a flag: actual admission, egress,
// storage and guardian/retention policy must first be implemented and verified.
internal sealed class SyntheticRecordingConsentCoordinator(RecordingConsentStore store,IRecordingFixtureProvider provider)
{
    internal Task<RecordingConsentView?> RequestAsync(RecordingConsentRoom room,RecordingConsentActor teacher,Guid request,CancellationToken ct)=>
        store.RequestAsync(room,teacher,request,ct);
    internal Task<RecordingConsentView?> ReadAsync(RecordingConsentActor actor,Guid request,CancellationToken ct)=>store.ReadAsync(actor,request,ct);

    internal async Task<RecordingConsentView?> ConsentAsync(RecordingConsentRoom room,RecordingConsentActor actor,Guid id,
        Guid operation,bool accepted,CancellationToken ct)
    {
        var changed=await store.ChangeAsync(room,actor,id,operation,accepted?"accept":"revoke",ct);
        if(changed is null)return null;
        if(changed.Row.State=="stopping"&&changed.Row.Command() is {} stop)await StopProvider(stop,ct);
        return await store.ReadAsync(actor,id,ct);
    }
    internal async Task<RecordingConsentView?> StartAsync(RecordingConsentRoom room,RecordingConsentActor teacher,Guid id,Guid operation,CancellationToken ct)
    {
        var changed=await store.ChangeAsync(room,teacher,id,operation,"start",ct);
        if(changed is null)return null;
        if(changed.Row.State=="starting"&&changed.Row.Command() is {} command)
        {
            RecordingProviderReceipt? receipt=null;
            try{receipt=await provider.StartAsync(command,ct);}
            catch(OperationCanceledException) when(ct.IsCancellationRequested)
            {
                // The caller disappeared after the durable START intent. Fence
                // and stop the exact command using a separate bounded cleanup.
                using var cleanup=new CancellationTokenSource(TimeSpan.FromSeconds(2));
                try{await StopProvider(command,cleanup.Token);}catch(Exception){}
                throw;
            }
            catch(Exception){/* uncertain synthetic provider outcome */}
            if(receipt?.Command!=command||receipt?.Active!=true||!await store.ConfirmStartAsync(room,receipt,ct))
                await StopProvider(command,ct);
        }
        return await store.ReadAsync(teacher,id,ct);
    }
    internal async Task<RecordingConsentView?> StopAsync(RecordingConsentRoom room,RecordingConsentActor teacher,Guid id,Guid operation,CancellationToken ct)
    {
        var changed=await store.ChangeAsync(room,teacher,id,operation,"stop",ct);
        if(changed is null)return null;
        if(changed.Row.State=="stopping"&&changed.Row.Command() is {} command)await StopProvider(command,ct);
        return await store.ReadAsync(teacher,id,ct);
    }
    // Lost grant/roster, ended call, stale provider generation or expiry must
    // stop the exact existing request. The provider seam must atomically gate
    // new/unconsented admission before this reconciliation could be enabled
    // for actual media. A fixture test cannot prove a real LiveKit fence.
    internal async Task<bool> ReconcileAsync(RecordingCommand command,RecordingConsentRoom? current,CancellationToken ct)
    {
        if(current is not null&&await store.CanContinueAsync(command,current,ct))return true;
        await StopProvider(command,ct);return false;
    }
    private async Task StopProvider(RecordingCommand command,CancellationToken ct)
    {
        if(await store.RequireStopAsync(command,ct) is null)return;
        RecordingProviderReceipt? receipt=null;
        try{receipt=await provider.StopAsync(command,ct);}
        catch(OperationCanceledException) when(ct.IsCancellationRequested){throw;}
        catch(Exception){/* Keep stopping until an exact verified receipt. */}
        if(receipt?.Command==command&&receipt.Active==false)await store.ConfirmStopAsync(receipt,ct);
    }
}
