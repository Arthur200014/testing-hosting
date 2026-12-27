/** Inert authoring configuration and bounded live ink wire format. */
export type StudioDrawingConfig={label:string;prompt:string;grid:boolean};
export type StudioInkPoint=readonly [number,number];
export type StudioInkStroke=ReadonlyArray<StudioInkPoint>;
export type StudioInkSnapshot=ReadonlyArray<StudioInkStroke>;
export const studioDrawingLimits={width:1000,height:600,points:128,totalPoints:1024,strokes:32,blocks:4} as const;
const {width,height,points,totalPoints,strokes}=studioDrawingLimits;
export const validStudioInkPoint=(p:unknown):p is StudioInkPoint=>Array.isArray(p)&&p.length===2&&Number.isSafeInteger(p[0])&&Number.isSafeInteger(p[1])&&p[0]>=0&&p[0]<=width&&p[1]>=0&&p[1]<=height;
export const validStudioInkStroke=(s:unknown):s is StudioInkStroke=>Array.isArray(s)&&s.length>=1&&s.length<=points&&s.every(validStudioInkPoint);
export const validStudioInkSnapshot=(s:unknown):s is StudioInkSnapshot=>Array.isArray(s)&&s.length<=strokes&&s.every(validStudioInkStroke)&&s.reduce((n,stroke)=>n+stroke.length,0)<=totalPoints;
const clamp=(x:number,max:number)=>Math.max(0,Math.min(max,Math.round(x)));
export function studioInkPoint(x:number,y:number):StudioInkPoint|null{
 return Number.isFinite(x)&&Number.isFinite(y)?[clamp(x,width),clamp(y,height)]:null;
}
export function appendStudioInkPoint(stroke:StudioInkStroke,p:StudioInkPoint):StudioInkStroke{
 if(!validStudioInkPoint(p)||stroke.length>=points)return stroke;
 const last=stroke.at(-1);
 return last&&last[0]===p[0]&&last[1]===p[1]?stroke:[...stroke,p];
}
export const studioInkPrefix='studio:ink:';
export const studioInkActor=(id:unknown):string|null=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)&&id!=='00000000-0000-0000-0000-000000000000'?id.replaceAll('-','').toLowerCase():null;

// Homework uses the same bounded ink engine with a larger, per-item budget.
// The default Studio wire validator above remains unchanged for live scenes.
export type StudioInkLimits=Readonly<{strokes:number;totalPoints:number}>;
export function validBoundedStudioInkSnapshot(value:unknown,limits:StudioInkLimits):value is StudioInkSnapshot{
 return Number.isSafeInteger(limits.strokes)&&limits.strokes>=0&&limits.strokes<=128&&Number.isSafeInteger(limits.totalPoints)&&limits.totalPoints>=0&&limits.totalPoints<=4096&&Array.isArray(value)&&value.length<=limits.strokes&&value.every(validStudioInkStroke)&&value.reduce((n,stroke)=>n+stroke.length,0)<=limits.totalPoints;
}
