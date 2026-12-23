import './action-icon.css';
const paths={
 left:'m15 18-6-6 6-6',right:'m9 18 6-6-6-6',close:'M6 6l12 12M18 6 6 18',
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
} as const;
export type ActionIconName=keyof typeof paths;
export function ActionIcon({name}:{name:ActionIconName}){
 return <svg className="tas-action-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={paths[name]}/></svg>;
}
