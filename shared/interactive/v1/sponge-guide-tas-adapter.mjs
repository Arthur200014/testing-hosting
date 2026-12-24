// Board-only TAS adapter. Authored content/scroll navigation remains local.
import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const spongeMaterial='ege9-spongebob-guide-current-v1';
export const spongeTopics=Object.freeze(['algo','stepen','korni','pokaz','log','kvadrat','parabola','drobi','edinicy','errors']);
export const spongePractice=Object.freeze(spongeTopics.slice(1,-1).map(s=>'practice-'+s));
export const spongePads=Object.freeze(spongeTopics.slice(1,-1).map(s=>'pad-'+s));
export const spongeAnchors=Object.freeze(['hero','tail',...spongeTopics,...spongePractice,...spongePads]);
const policy=anchoredGuidePolicy(spongeAnchors);
export const validSpongeInk=policy.validInk,validSpongeCursor=policy.validCursor;
export function validSpongeAction(v){return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===1&&Object.hasOwn(v,'type')&&v.type==='clearBoard';}
export const spongeInitialState=()=>({boardEpoch:0});
export const spongeReduce=(state,v)=>v.type==='clearBoard'?{boardEpoch:state.boardEpoch+1}:state;
export function createSpongeGuideTasAdapter(options){return createAnchoredGuideTasAdapter({...options,createState:spongeInitialState,reduce:spongeReduce,policy:{...policy,maxSeats:8,materialId:spongeMaterial,prefix:'sponge-guide',validAction:validSpongeAction}});}
