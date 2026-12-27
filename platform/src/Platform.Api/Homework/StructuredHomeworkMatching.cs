namespace TestingHosting.Platform.Homework;

// A slot is one requested task, or one complete OGE 1–5 family. The caller
// constructs verified, ordered candidate pools. Distinct resource keys are
// assigned with augmenting paths (not greedy choice or recursive search).
internal static class StructuredHomeworkMatching
{
    internal const int MaxSlots = StructuredHomeworkSelection.MaxTasks * 100;
    internal const int MaxCandidatesPerSlot = 5000;
    internal const int MaxCandidateProbes = 25_000_000;

    internal static bool TryAssign<TCandidate, TKey>(IReadOnlyList<IReadOnlyList<TCandidate>> pools,
        Func<TCandidate, TKey> keySelector, out TCandidate[] selected) where TKey : notnull =>
        TryAssign(pools, keySelector, out selected, out _);

    internal static bool TryAssign<TCandidate, TKey>(IReadOnlyList<IReadOnlyList<TCandidate>> pools,
        Func<TCandidate, TKey> keySelector, out TCandidate[] selected, out bool limitExceeded,
        int candidateProbeBudget = MaxCandidateProbes) where TKey : notnull
    {
        ArgumentNullException.ThrowIfNull(pools);
        ArgumentNullException.ThrowIfNull(keySelector);
        selected = [];
        limitExceeded = false;
        if (pools.Count > MaxSlots || pools.Any(pool => pool.Count > MaxCandidatesPerSlot) ||
            candidateProbeBudget is < 1 or > MaxCandidateProbes)
        {
            limitExceeded = true;
            return false;
        }
        if (pools.Any(pool => pool.Count == 0)) return false;

        // Preserve the caller's slot order in the result. Narrow pools are an
        // optimization only; an augmenting path can move previous choices.
        var order = Enumerable.Range(0, pools.Count).OrderBy(i => pools[i].Count).ToArray();
        var result = new TCandidate[pools.Count];
        var owner = new Dictionary<TKey, int>();
        var probes = 0;
        foreach (var root in order)
        {
            var queue = new Queue<int>();
            var seenSlots = new HashSet<int> { root };
            var seenKeys = new HashSet<TKey>();
            var parents = new Dictionary<int, (int Slot, TCandidate Candidate, TKey Key)>();
            queue.Enqueue(root);
            var assigned = false;
            while (!assigned && queue.TryDequeue(out var slot))
            {
                foreach (var candidate in pools[slot])
                {
                    if (++probes > candidateProbeBudget)
                    {
                        limitExceeded = true;
                        // Never return a partially allocated batch.
                        return false;
                    }
                    var key = keySelector(candidate);
                    if (!seenKeys.Add(key)) continue;
                    if (owner.TryGetValue(key, out var existingSlot))
                    {
                        if (seenSlots.Add(existingSlot))
                        {
                            parents.Add(existingSlot, (slot, candidate, key));
                            queue.Enqueue(existingSlot);
                        }
                        continue;
                    }

                    // A free resource closes the alternating path: assign its
                    // slot, then walk backwards to release each displaced
                    // resource to its waiting predecessor, ending at the root.
                    var next = (Slot: slot, Candidate: candidate, Key: key);
                    while (true)
                    {
                        result[next.Slot] = next.Candidate;
                        owner[next.Key] = next.Slot;
                        if (next.Slot == root) break;
                        next = parents[next.Slot];
                    }
                    assigned = true;
                    break;
                }
            }
            if (!assigned) return false;
        }
        selected = result;
        return true;
    }
}
