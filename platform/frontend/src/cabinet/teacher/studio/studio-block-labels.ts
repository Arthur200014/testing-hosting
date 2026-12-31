import {studioRegistry,type StudioBlockType} from '../../shared/studio/document';
export const blockLabels=Object.fromEntries(Object.entries(studioRegistry).map(([type,definition])=>[type,definition.label])) as Record<StudioBlockType,string>;
