import {validatePaperRubric} from '../../shared/studio/paper-factory-model';
// The parent Studio owns the single renderer, common authoring primitives and
// validated API. Pass this precise capability object as a prop to the child.
// It must never be imported at runtime by StudioAuthorExtras or its modules.
import {StudioRenderer} from '../../shared/studio/renderer';
import {createStudioApi} from './studio-api';
import {createStudioPlanApi,planError,validPlan} from './studio-plan-api';
import {createStudioGenerationApi,generationError,validGenerationSpec,generationTemplates} from './studio-generation-api';
import {studioGeometryLimits as geometry2dLimits,studioPracticeLimits,studioMediaLimits,isStudioMediaType} from '../../shared/studio/document';
import {createStudioGeometryPreset,studioGeometryLimits as geometry3dLimits,studioGeometryPresets} from '../../shared/studio/geometry-model';
import {validStudioMediaId} from '../../shared/studio/media-binary';
import {createStudioDetective} from '../../shared/studio/detective-model';
import {proofBridgeLimits} from '../../shared/studio/proof-bridge-model';
import {changeMazeAnswerKind,createMazeRow,mazeAuthorLimits,readMazeComposition,writeMazeComposition} from './studio-maze-author';
import {mayAppendBlocks} from './studio-composition';
import {createMechanicDemo,libraryPresets,mechanismPurpose} from './studio-library-preview';
export const studioAuthorBridge={validatePaperRubric,StudioRenderer,createStudioApi,createStudioPlanApi,planError,validPlan,createStudioGenerationApi,generationError,validGenerationSpec,generationTemplates,geometry2dLimits,studioPracticeLimits,studioMediaLimits,isStudioMediaType,createStudioGeometryPreset,geometry3dLimits,studioGeometryPresets,validStudioMediaId,createStudioDetective,proofBridgeLimits,changeMazeAnswerKind,createMazeRow,mazeAuthorLimits,readMazeComposition,writeMazeComposition,mayAppendBlocks,createMechanicDemo,libraryPresets,mechanismPurpose} as const;
export type StudioAuthorBridge=typeof studioAuthorBridge;
