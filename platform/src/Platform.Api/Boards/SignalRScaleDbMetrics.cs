using System.Diagnostics;
using System.Diagnostics.Metrics;

namespace TestingHosting.Platform.Boards;

// An isolated diagnostics listener for the Npgsql 10 meter, not a production
// metrics endpoint. Never retain/export tags: the pool name can be a connection
// string. Fixed buckets and counters keep memory independent of query volume.
internal sealed class SignalRScaleDbMetrics : IDisposable
{
    private static readonly double[] UpperMs = [1,2.5,5,10,25,50,100,250,500,1000,2500,5000,10000];
    private readonly long[] buckets = new long[UpperMs.Length+1];
    private readonly MeterListener listener = new();
    private readonly object sampleGate = new();
    private long failed,pending,pendingPeak,timeouts,executing;
    private long used,idle,max,usedMeasurements,idleMeasurements,maxMeasurements;
    private long lastSample;
    private Snapshot? cached;

    public sealed record Snapshot(long At,long OperationCount,long Failed,long Pending,long PendingPeak,long Timeouts,long Executing,
        long PoolUsed,long PoolIdle,long PoolMax,double[] BucketUpperMs,long[] BucketCounts)
    {
        // Number of observable gauge measurements, not inferred distinct pool names.
        public long PoolUsedMeasurements { get; init; }
        public long PoolIdleMeasurements { get; init; }
        public long PoolMaxMeasurements { get; init; }
    }

    internal void Start()
    {
        listener.InstrumentPublished=(instrument,l)=>
        {
            if(instrument.Meter.Name=="Npgsql"&&instrument.Name is
                ("db.client.operation.duration" or "db.client.operation.failed" or "db.client.operation.npgsql.executing"
                or "db.client.connection.count" or "db.client.connection.max" or "db.client.connection.npgsql.pending_requests"
                or "db.client.connection.npgsql.timeouts"))
                l.EnableMeasurementEvents(instrument);
        };
        listener.SetMeasurementEventCallback<double>((instrument,value,_,_2)=>
        {
            if(instrument.Name!="db.client.operation.duration"||!double.IsFinite(value)||value<0)return;
            var ms=value*1000;
            var index=Array.FindIndex(UpperMs,b=>ms<=b);
            Interlocked.Increment(ref buckets[index<0?UpperMs.Length:index]);
        });
        listener.SetMeasurementEventCallback<int>((instrument,value,tags,_) =>
        {
            switch(instrument.Name)
            {
                case "db.client.operation.failed":Interlocked.Add(ref failed,value);break;
                case "db.client.operation.npgsql.executing":Interlocked.Add(ref executing,value);break;
                case "db.client.connection.npgsql.timeouts":Interlocked.Add(ref timeouts,value);break;
                case "db.client.connection.npgsql.pending_requests":
                    var current=Interlocked.Add(ref pending,value);
                    long peak;
                    while(current>(peak=Interlocked.Read(ref pendingPeak))&&Interlocked.CompareExchange(ref pendingPeak,current,peak)!=peak){}
                    break;
                case "db.client.connection.max":Interlocked.Add(ref max,value);Interlocked.Increment(ref maxMeasurements);break;
                case "db.client.connection.count":
                    foreach(var tag in tags)
                    {
                        if(tag.Key!="db.client.connection.state")continue;
                        if(tag.Value is "used"){Interlocked.Add(ref used,value);Interlocked.Increment(ref usedMeasurements);}
                        else if(tag.Value is "idle"){Interlocked.Add(ref idle,value);Interlocked.Increment(ref idleMeasurements);}
                    }
                    break;
            }
        });
        listener.Start();
    }

    internal Snapshot Read()
    {
        var existing=Volatile.Read(ref cached);
        if(existing is not null&&Stopwatch.GetElapsedTime(Interlocked.Read(ref lastSample))<TimeSpan.FromSeconds(1))return existing;
        lock(sampleGate)
        {
            existing=cached;
            if(existing is not null&&Stopwatch.GetElapsedTime(lastSample)<TimeSpan.FromSeconds(1))return existing;
            Interlocked.Exchange(ref used,0);Interlocked.Exchange(ref idle,0);Interlocked.Exchange(ref max,0);
            Interlocked.Exchange(ref usedMeasurements,0);Interlocked.Exchange(ref idleMeasurements,0);Interlocked.Exchange(ref maxMeasurements,0);
            listener.RecordObservableInstruments();
            var counts=new long[buckets.Length];
            for(var i=0;i<counts.Length;i++)counts[i]=Interlocked.Read(ref buckets[i]);
            var result=new Snapshot(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),counts.Sum(),
                Interlocked.Read(ref failed),Interlocked.Read(ref pending),Interlocked.Read(ref pendingPeak),Interlocked.Read(ref timeouts),
                Interlocked.Read(ref executing),Interlocked.Read(ref used),Interlocked.Read(ref idle),Interlocked.Read(ref max),UpperMs,counts)
            { PoolUsedMeasurements=Interlocked.Read(ref usedMeasurements),PoolIdleMeasurements=Interlocked.Read(ref idleMeasurements),PoolMaxMeasurements=Interlocked.Read(ref maxMeasurements) };
            Interlocked.Exchange(ref lastSample,Stopwatch.GetTimestamp());
            Volatile.Write(ref cached,result);
            return result;
        }
    }

    public void Dispose()=>listener.Dispose();
}
