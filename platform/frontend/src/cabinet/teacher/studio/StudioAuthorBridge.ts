import {validatePaperRubric} from '../../shared/studio/paper-factory-model';
// The parent Studio owns the single renderer, common authoring primitives and
// validated API. Pass this precise capability object as a prop to the child.
// It must never be imported at runtime by StudioAuthorExtras or its modules.
import {StudioRenderer} from '../../shared/studio/renderer';
import {createStudioApi,studioError} from './studio-api';
import {BackButton} from '../../shared/BackButton';
import {createPracticeApi} from '../../shared/practice/practice-api';
import {bankCode,bankStatus,readBankAssessment,cancelBankAssessment,bankCancelLabels,validBankPins} from '../../shared/studio/bank-assessment';
import {createStudioPlanApi,planError,validPlan,isNativeGameBlock,type NativeGameBlock,transcriptSha256,verifiedPdfBlob,PDF_SOURCE_MAX_BYTES,PDF_TRANSCRIPT_MAX_CHARACTERS} from './studio-plan-api';
import {extractPdfText} from '../homework/pdf-text';
import {PdfPreview} from '../library/pdf-preview';
import {createStudioGenerationApi,generationError,validGenerationSpec,generationTemplates} from './studio-generation-api';
import {studioRegistry,studioGeometryLimits as geometry2dLimits,studioPracticeLimits,studioMediaLimits,isStudioMediaType} from '../../shared/studio/document';
import {createStudioGeometryPreset,studioGeometryLimits as geometry3dLimits,studioGeometryPresets} from '../../shared/studio/geometry-model';
import {validStudioMediaId} from '../../shared/studio/media-binary';
import {createStudioDetective} from '../../shared/studio/detective-model';
import {mathSortLimits} from '../../shared/studio/math-sort-model';
import {proofBridgeLimits} from '../../shared/studio/proof-bridge-model';
import {changeMazeAnswerKind,createMazeRow,mazeAuthorLimits,readMazeComposition,writeMazeComposition} from './studio-maze-author';
import {mayAppendBlocks} from './studio-composition';
import {createMechanicDemo,libraryPresets,mechanismPurpose} from './studio-library-preview';
import {StudioMechanicThumbnail} from './StudioMechanicThumbnail';
import {quickPowerTopic,quickTimes,quickTemplate,quickSupported,quickTemplateTimes} from './studio-quick-plan';
const createNativeGame=(type:NativeGameBlock['type'],id:string):NativeGameBlock=>studioRegistry[type].create(id) as NativeGameBlock;
export const studioAuthorBridge={BackButton,studioError,createPracticeApi,bankCode,bankStatus,readBankAssessment,cancelBankAssessment,bankCancelLabels,validBankPins,createNativeGame,isNativeGameBlock,validatePaperRubric,StudioRenderer,createStudioApi,createStudioPlanApi,planError,validPlan,transcriptSha256,verifiedPdfBlob,PDF_SOURCE_MAX_BYTES,PDF_TRANSCRIPT_MAX_CHARACTERS,extractPdfText,PdfPreview,createStudioGenerationApi,generationError,validGenerationSpec,generationTemplates,geometry2dLimits,studioPracticeLimits,studioMediaLimits,isStudioMediaType,createStudioGeometryPreset,geometry3dLimits,studioGeometryPresets,validStudioMediaId,createStudioDetective,proofBridgeLimits,mathSortLimits,changeMazeAnswerKind,createMazeRow,mazeAuthorLimits,readMazeComposition,writeMazeComposition,mayAppendBlocks,createMechanicDemo,libraryPresets,mechanismPurpose,StudioMechanicThumbnail,quickPowerTopic,quickTimes,quickTemplate,quickSupported,quickTemplateTimes} as const;
export type StudioAuthorBridge=typeof studioAuthorBridge;
