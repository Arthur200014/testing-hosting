using System.Text.Json;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.Studio;

// Typed dispatch leaves each mechanic's command grammar and public state
// intact. Both share the same bounded progress history and assignment scope.
internal sealed record StudioGameAdapter<TCommand, TState>(
    string Type, int Version,
    Func<JsonElement, TCommand?[], TState?> Replay,
    Func<TState, int> Moves,
    Func<TCommand, Guid> OperationId,
    Func<TCommand, TCommand, bool> SameCommand,
    string InvalidHistoryCode, string RevisionConflictCode)
    where TCommand : class where TState : class;

internal static class StudioFormativeGameAdapters
{
    internal static readonly StudioGameAdapter<StudioMazeCommand, StudioMazeState> Maze = new(
        "maze", 1, StudioGameRegistry.Replay,
        state => state.Steps, command => command.OperationId, (left, right) => left == right,
        "invalid_maze_history", "maze_revision_conflict");

    internal static readonly StudioGameAdapter<PaperFactoryCommand, PaperFactoryState> PaperFactory = new(
        "paper-factory", 1, (block, history) => StudioDocument.ReadPaperFactory(block)?.Replay(history),
        state => state.Steps, command => command.OperationId, (left,right) => left == right,
        "invalid_paper_factory_history", "paper_factory_revision_conflict");

    internal static readonly StudioGameAdapter<SafeQuestCommand, SafeQuestState> SafeQuest = new(
        "safe-quest", 1, (block, history) => StudioDocument.ReadSafeQuest(block)?.Replay(history),
        state => state.Steps, command => command.OperationId, (left,right) => left == right,
        "invalid_safe_quest_history", "safe_quest_revision_conflict");

    internal static readonly StudioGameAdapter<StudioProofBridgeCommand, StudioProofBridgeState> ProofBridge = new(
        "proof-bridge", 1, (block, history) => StudioProofBridge.Replay(StudioDocument.ReadBridgeDefinition(block), history),
        state => state.Moves, command => command.OperationId, StudioProofBridge.SameCommand,
        "invalid_proof_bridge_history", "proof_bridge_revision_conflict");

    internal static readonly StudioGameAdapter<StudioMathSortCommand, StudioMathSortState> MathSort = new(
        "math-sort", 1, (block, history) => StudioMathSort.Replay(StudioDocument.ReadSortDefinition(block), history),
        state => state.Moves, command => command.OperationId, StudioMathSort.SameCommand,
        "invalid_math_sort_history", "math_sort_revision_conflict");

    internal static readonly StudioGameAdapter<StudioDetectiveCommand, StudioDetectiveState> Detective = new(
        "error-detective", 1, (block, history) => StudioErrorDetective.Replay(StudioDocument.ReadDetectiveDefinition(block), history),
        state => state.Moves, command => command.OperationId, StudioErrorDetective.SameCommand,
        "invalid_detective_history", "detective_revision_conflict");
}
