// The sole Studio parent owns validators, grading/replay model functions and
// React runtime. Child modules receive these exact typed references as props;
// no static child->parent chunk dependency or second runtime.
import {matchesStudioPreviewRubric,parseStudioNumericAnswer} from './document';
import {initialMazeState,mazeMaximumMoves,readMazeState,replayMazePreview} from './maze-model';
import {readSafeState,replaySafePreview,safeMaximumMoves} from './safe-quest-model';
import {detectiveMaximumMoves,detectiveRequestBytes,readDetectiveState} from './detective-model';
import {studioFeedback} from './studio-feedback-audio';
import {mathSortLimits,readSortState} from './math-sort-model';
import {proofBridgeLimits,readBridgeState} from './proof-bridge-model';
import {paperStages,paperMaximumMoves,readPaperState,replayPaperPreview} from './paper-factory-model';
export const nativePlayerRuntime={matchesStudioPreviewRubric,parseStudioNumericAnswer,
 initialMazeState,mazeMaximumMoves,readMazeState,replayMazePreview,
 readSafeState,replaySafePreview,safeMaximumMoves,
 detectiveMaximumMoves,detectiveRequestBytes,readDetectiveState,studioFeedback,
 mathSortLimits,readSortState,proofBridgeLimits,readBridgeState,paperStages,paperMaximumMoves,readPaperState,replayPaperPreview} as const;
export type StudioNativePlayerRuntime=typeof nativePlayerRuntime;
