
/** Shared application chrome glyphs. Navigation and material symbols keep their
 * exact existing silhouettes; specialized drawing/media glyphs remain local. */
const paths={
 left:'m15 18-6-6 6-6',
 right:'m9 18 6-6-6-6',
 close:'M6 6l12 12M18 6 6 18',
 calendar:'M5 5h14l2 2v12l-2 2H5l-2-2V7l2-2Zm3-2v4m8-4v4M3 10h18',
 edit:'m4 20 4.5-1 12-12a2.1 2.1 0 0 0-3-3l-12 12L4 20Zm11-13 3 3',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 list:'M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10',
 folderAdd:'M3 6h7l2 2h9v12H3zM12 11v6m-3-3h6',
 refresh:'M20 6v5h-5M20 11a8 8 0 1 0-2 7',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 attach:'M8 13l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7L11 4a1 1 0 0 1 1 1',
 trash:'M3 6h18M9 6V3h6v3m5 0-1 15H5L4 6m5 4v7m6-7v7',
 open:'M5 12h14m-6-6 6 6-6 6',
 back:'M19 12H5m7-7-7 7 7 7',
 info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8h.01',
 report:'M5 3h10l4 4v14H5zM15 3v4h4M8 16v-3m4 3v-6m4 6v-4',
 homework:'m2 9 10-5 10 5-10 5-10-5Zm5 3v5c3 2 7 2 10 0v-5',
 copy:'M8 8h12v13H8zM16 5V3H4v13h2',
 reset:'M4 4l16 16M5 5h14l-5 6v5l-4 2v-7z',
 settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM9 3h6l1 3 3 1 2 4-2 3v3l-4 3-3-1-3 1-4-3v-3l-2-3 2-4 3-1z',
 learningPath:'M8 18H9a3 3 0 0 0 3-3v-1M12 9V8a3 3 0 0 1 3-3h1M5.5 15.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM12 9a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM18.5 2.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
 home:'M3 10 12 3l9 7M5.5 9v11h13V9M10 20v-6h4v6',
 students:'M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 18c0-3.1 3-5 7-5s7 1.9 7 5v1H5v-1Z',
 classes:'M3 5.5c3-.9 6-.8 9 1.2 3-2 6-2.1 9-1.2v13c-3-.8-5.7-.7-9 1.3-3.3-2-6-2.1-9-1.3v-13ZM12 6.7v13.1',
 boards:'M3 5h18v13H3zM9 21l3-3 3 3M7 14l4-4 3 3 3-4',
 navHomework:'m2 9 10-5 10 5-10 5-10-5Zm5 3v5c3 2 7 2 10 0v-5m4-2v7',
 library:'M3 6a2 2 0 0 1 2-2h6l2 2h7v13H3zM7 10h10m-10 4h6',
 results:'M5 3h11l3 3v15H5zM15 3v4h4M8 13l2.5 2.5L16 10',
 navReport:'M3 21h18M4 20v-7h4v7m2 0V4h4v16m2 0v-9h4v9',
 invoices:'M3 5h18v14H3zM3 10h18m-6 5h3',
 menu:'M4 6h16M4 12h16M4 18h16',
 appearance:'M20 14.5A8.5 8.5 0 1 1 12 3.5c4.5 0 8 3.1 8 6.7 0 1.6-.9 2.3-2.3 2.3h-2c-.8 0-1.3.8-.9 1.5l.4.7c.5.8-.1 1.8-1 1.8M7 11h.01M10 7.4h.01M14 7.4h.01M17 10h.01',
 logout:'M10 17v4H4V3h6v4m4 1 4 4-4 4m4-4H8',
 file:'M5 3h9l5 5v13H5zM14 3v6h5',
 link:'M9 15l6-6M9 17l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m4-2 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0',
 task:'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
} as const;
// Preserve the original silhouette while giving the meaning-bearing part its own
// transform: e.g. the arrow in a download moves, not the file or hit target.
const movingParts:Partial<Record<keyof typeof paths,{fixed?:string;moving:string;motion:string}>>={
 left:{moving:paths.left,motion:'left'},right:{moving:paths.right,motion:'right'},
 open:{moving:paths.open,motion:'right'},back:{moving:paths.back,motion:'left'},
 download:{fixed:'M4 16v4h16v-4',moving:'M12 3v12m-5-5 5 5 5-5',motion:'down'},
 folderAdd:{fixed:'M3 6h7l2 2h9v12H3z',moving:'M12 11v6m-3-3h6',motion:'add'},
 copy:{fixed:'M16 5V3H4v13h2',moving:'M8 8h12v13H8z',motion:'copy'},
 trash:{fixed:'M20 6l-1 15H5L4 6m5 4v7m6-7v7',moving:'M3 6h18M9 6V3h6v3',motion:'lid'},
 refresh:{moving:paths.refresh,motion:'refresh'},
 logout:{fixed:'M10 17v4H4V3h6v4',moving:'M14 8l4 4-4 4m4-4H8',motion:'right'},
 calendar:{fixed:'M5 5h14l2 2v12l-2 2H5l-2-2V7l2-2ZM3 10h18',moving:'M8 3v4m8-4v4',motion:'calendar'}
};
export type IconName=keyof typeof paths;
export type ActionIconName='left'|'right'|'close'|'calendar'|'edit'|'grid'|'list'|'folderAdd'|'refresh'|'download'|'attach'|'trash'|'open'|'back'|'info'|'report'|'homework'|'copy'|'reset'|'settings';
export type CabinetIconName='learningPath'|'home'|'students'|'classes'|'calendar'|'boards'|'homework'|'library'|'results'|'report'|'invoices'|'menu'|'close'|'appearance'|'logout';
export function Icon({name,kind='action'}:{name:IconName;kind?:'action'|'nav'|'material'}){
 const parts=movingParts[name];
 const className=kind==='action'?'tas-action-glyph':kind==='nav'?'tas-cab-icon':undefined;
 return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={kind==='material'?'1.6':'1.7'} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable={kind==='action'?'false':undefined} data-tas-icon={name}>{parts?<>{parts.fixed&&<path d={parts.fixed}/>}<path d={parts.moving} data-tas-icon-motion={parts.motion}/></>:<path d={paths[name]}/>}</svg>;
}
