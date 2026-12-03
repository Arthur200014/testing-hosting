using System.Text.Json;

namespace TestingHosting.Platform.InteractiveLessons;

// Practice summaries are derived from accepted durable events, never imported
// into the existing homework/test score calculation. No second result writer.
internal static class FormulaRoundResults
{
    internal sealed record Entry(string Stream, int Revision, string Target, JsonElement Value);
    internal sealed record Result(Guid RoundId, Guid MembershipId, int AttemptCount, int AnsweredCount,
        int CorrectCount, int CompletedCount, int Percent);
    private sealed record Card(int Id, int[] Order, int Turn);
    private sealed class Round
    {
        public readonly Dictionary<int,Card> Cards = new();
        public readonly HashSet<int> Seen = new(), Done = new();
        public readonly Dictionary<Guid,Score> Scores = new();
        public int? Finish;
    }
    private sealed class Score { public int Attempts, Answered, First, Completed; }
    private static bool Int(JsonElement e,string k,out int n)
    {
        n=0;return e.ValueKind==JsonValueKind.Object&&e.TryGetProperty(k,out var v)&&v.ValueKind==JsonValueKind.Number&&v.TryGetInt32(out n);
    }
    private static bool Id(JsonElement e,out Guid id)
    {
        id=Guid.Empty;return e.ValueKind==JsonValueKind.Object&&e.TryGetProperty("roundId",out var v)&&v.ValueKind==JsonValueKind.String&&Guid.TryParseExact(v.GetString(),"D",out id)&&id!=Guid.Empty;
    }
    private static bool Closed(JsonElement v)=>v.TryGetProperty("finished",out var f)&&f.ValueKind==JsonValueKind.True;
    private static Card? Presentation(JsonElement v)
    {
        if(!Int(v,"cardId",out var card)||card<0||!v.TryGetProperty("order",out var order)||order.ValueKind!=JsonValueKind.Array||order.GetArrayLength()!=4)return null;
        var values=new List<int>();foreach(var x in order.EnumerateArray())if(x.ValueKind!=JsonValueKind.Number||!x.TryGetInt32(out var n)||n is <0 or >3)return null;else values.Add(n);
        if(values.Distinct().Count()!=4)return null;
        return new(card,values.ToArray(),Int(v,"turn",out var seat)?seat:0);
    }
    private static void Count(Round round,Guid member,Card card,int selected)
    {
        if(selected is <0 or >3)return;
        if(!round.Scores.TryGetValue(member,out var score))round.Scores[member]=score=new();
        score.Attempts++;
        var fresh=round.Seen.Add(card.Id);
        if(fresh)score.Answered++;
        if(card.Order[selected]==0)
        {
            if(fresh)score.First++;
            if(round.Done.Add(card.Id))score.Completed++;
        }
    }
    private static Result Row(Guid round,Guid member,Score s)=>new(round,member,s.Attempts,s.Answered,s.First,s.Completed,
        s.Answered==0?0:(int)Math.Round(100.0*s.First/s.Answered,MidpointRounding.AwayFromZero));

    internal static Result[] Project(IEnumerable<Entry> history,Guid[] roster,bool personal,Guid? viewer)
    {
        var entries=history.ToArray();
        var rows=new List<Result>();
        if(personal)
        {
            // Each learner's personal stream is an independent game. Count a
            // new selection only after a fresh card/selection reset, not after
            // navigation, closing/reopening or replaying an identical snapshot.
            foreach(var member in roster.Where(m=>viewer is null||viewer==m))
            {
                var rounds=new Dictionary<Guid,Round>();var previous=new Dictionary<Guid,(int Card,int Selected)>();
                foreach(var e in entries.Where(e=>e.Stream=="student/"+member.ToString("N")&&e.Target=="planimetry:game").OrderBy(e=>e.Revision))
                {
                    if(!Id(e.Value,out var id))continue;
                    if(!rounds.TryGetValue(id,out var r))rounds[id]=r=new();
                    if(r.Finish.HasValue)continue;
                    if(Closed(e.Value)){r.Finish=e.Revision;continue;}
                    var card=Presentation(e.Value);
                    if(card is null||!Int(e.Value,"selected",out var selected)||selected is <0 or >3){previous.Remove(id);continue;}
                    var key=(card.Id,selected);
                    if(previous.TryGetValue(id,out var p)&&p==key)continue;
                    previous[id]=key;Count(r,member,card,selected);
                }
                foreach(var (id,r) in rounds)if(r.Finish.HasValue&&r.Scores.TryGetValue(member,out var score))rows.Add(Row(id,member,score));
            }
        }
        else
        {
            var rounds=new Dictionary<Guid,Round>();
            foreach(var e in entries.Where(e=>e.Stream=="shared"&&e.Target=="planimetry:game-public").OrderBy(e=>e.Revision))
            {
                if(!Id(e.Value,out var id))continue;
                if(!rounds.TryGetValue(id,out var r))rounds[id]=r=new();
                if(r.Finish.HasValue)continue;
                if(!Int(e.Value,"nonce",out var nonce)||nonce<1)continue;
                if(Closed(e.Value)){r.Finish=nonce;continue;}
                var card=Presentation(e.Value);
                if(card is not null&&card.Turn>=1&&card.Turn<=roster.Length)r.Cards.TryAdd(nonce,card);
            }
            // Nonce is the teacher-issued turn sequence across participants.
            // One accepted attempt per (round, nonce, seat) is journal-enforced.
            var accepted=new Dictionary<Guid,SortedDictionary<int,(Guid Member,Card Card,int Selected)>>();
            var slots=roster.Select((member,index)=>(member,index)).ToDictionary(x=>"student/"+x.member.ToString("N"),x=>x.index+1);
            foreach(var e in entries.Where(e=>e.Target.StartsWith("planimetry:attempt:",StringComparison.Ordinal)))
            {
                if(!slots.TryGetValue(e.Stream,out var slot)||!Id(e.Value,out var id)||!rounds.TryGetValue(id,out var r)||
                    !r.Finish.HasValue||!Int(e.Value,"nonce",out var nonce)||nonce>r.Finish.Value||
                    !r.Cards.TryGetValue(nonce,out var card)||card.Turn!=slot||
                    !Int(e.Value,"cardId",out var cardId)||cardId!=card.Id||!Int(e.Value,"selected",out var selected)||selected is <0 or >3)continue;
                if(!accepted.TryGetValue(id,out var attempts))accepted[id]=attempts=new();
                attempts.TryAdd(nonce,(roster[slot-1],card,selected));
            }
            foreach(var (id,attempts) in accepted)
            {
                var r=rounds[id];foreach(var a in attempts.Values)Count(r,a.Member,a.Card,a.Selected);
                foreach(var (member,score) in r.Scores)if(viewer is null||viewer==member)rows.Add(Row(id,member,score));
            }
        }
        return rows.ToArray();
    }
}
