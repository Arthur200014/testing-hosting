namespace TestingHosting.Platform.Telegram;

internal sealed class TelegramInboxWorker(TelegramOptions options,IServiceScopeFactory factory,ILogger<TelegramInboxWorker> logger):BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if(!options.IsOperational)return;
        while(!stoppingToken.IsCancellationRequested)
        {
            var delay=TimeSpan.FromSeconds(1);
            try
            {
                await using var scope=factory.CreateAsyncScope();
                var store=scope.ServiceProvider.GetRequiredService<TelegramStore>();
                var handlers=scope.ServiceProvider.GetServices<ITelegramUpdateHandler>();
                if(await store.ProcessOneAsync(handlers,stoppingToken))delay=TimeSpan.FromMilliseconds(20);
            }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
            catch(Exception){logger.LogWarning("Telegram inbox storage or dispatcher unavailable.");delay=TimeSpan.FromSeconds(5);}
            try{await Task.Delay(delay,stoppingToken);}catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
        }
    }
}
internal sealed class TelegramOutboxWorker(TelegramOptions options,IServiceScopeFactory factory,ITelegramClient client,ILogger<TelegramOutboxWorker> logger):BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if(!options.IsOperational)return;
        while(!stoppingToken.IsCancellationRequested)
        {
            var delay=TimeSpan.FromSeconds(1);
            try
            {
                await using var scope=factory.CreateAsyncScope();
                var store=scope.ServiceProvider.GetRequiredService<TelegramStore>();
                if(await store.ClaimAsync(stoppingToken) is {} row)
                {
                    TelegramSendOutcome? outcome=null;
                    try
                    {
                        // Immediately before dispatch, recheck consent and business state.
                        // A policy storage error is safe to retry; no network request took place.
                        using var policyDeadline=CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                        policyDeadline.CancelAfter(TimeSpan.FromSeconds(20));
                        var policies=scope.ServiceProvider.GetServices<ITelegramOutboundPolicy>().ToArray();
                        // Fail closed on integration mistakes: every send needs identity authorization,
                        // scheduled notifications additionally require a business/consent policy.
                        if(!policies.Any(p=>p is ITelegramIdentityOutboundPolicy)||
                            (row.DedupeKey.StartsWith("notification:v1:",StringComparison.Ordinal)&&!policies.Any(p=>p is ITelegramNotificationOutboundPolicy)))
                            outcome=new("pending","policy_unavailable",10);
                        else foreach(var policy in policies)
                            if(!await policy.CanSendAsync(row.ChatId,row.DedupeKey,policyDeadline.Token)){outcome=new("canceled","policy_rejected");break;}
                    }
                    catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
                    catch(Exception){outcome=new("pending","policy_unavailable",10);}
                    if(outcome is null)
                    {
                        try{outcome=await client.SendAsync(row.Body,stoppingToken);}
                        catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
                        catch(Exception){outcome=new("ambiguous","dispatch_unknown");}
                    }
                    await store.CompleteAsync(row,outcome,stoppingToken);
                    delay=TimeSpan.FromMilliseconds(50);
                }
            }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
            catch(Exception){logger.LogWarning("Telegram outbox storage or dispatcher unavailable.");delay=TimeSpan.FromSeconds(5);}
            try{await Task.Delay(delay,stoppingToken);}catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
        }
    }
}
