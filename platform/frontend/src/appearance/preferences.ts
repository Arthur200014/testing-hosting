export const PAIRS=[
 {id:'clear', label:'Точная геометрия', heading:'manrope', body:'plex', titleFont:'Manrope', textFont:'IBM Plex Sans',note:'Строгий заголовок и открытый текст.'},
 {id:'editorial', label:'Тёплая редакция', heading:'lora', body:'manrope', titleFont:'Lora', textFont:'Manrope',note:'Тёплые засечки и нейтральная основа.'},
 {id:'fine', label:'Тонкие линии', heading:'cormorant', body:'plex', titleFont:'Cormorant', textFont:'IBM Plex Sans',note:'Тонкая антиква над собранным текстом.'},
 {id:'tall', label:'Узкий акцент', heading:'oswald', body:'nunito', titleFont:'Oswald', textFont:'Nunito',note:'Вертикальный заголовок и мягкие буквы.'},
 {id:'notebook', label:'Ученическая тетрадь', heading:'caveat', body:'manrope', titleFont:'Caveat', textFont:'Manrope',note:'Почерк в заголовке, ясный текст ниже.'},
 {id:'soft', label:'Мягкая форма', heading:'jost', body:'nunito', titleFont:'Jost', textFont:'Nunito',note:'Прямые формы и круглые штрихи.'},
 {id:'contrast', label:'Контрастный набор', heading:'playfair', body:'plex', titleFont:'Playfair', textFont:'IBM Plex Sans',note:'Выразительные засечки и строгий текст.'},
 {id:'ice', label:'Ледяная геометрия', heading:'montserrat', body:'plex', titleFont:'Montserrat', textFont:'IBM Plex Sans',note:'Широкий заголовок и компактный текст.'},
 {id:'marine', label:'Морской плакат', heading:'oswald', body:'manrope', titleFont:'Oswald', textFont:'Manrope',note:'Узкий заголовок и ровная основа.'},
 {id:'garden', label:'Открытые формы', heading:'raleway', body:'nunito', titleFont:'Raleway', textFont:'Nunito',note:'Лёгкая геометрия и мягкая округлость.'},
 {id:'classic', label:'Спокойная классика', heading:'lora', body:'jost', titleFont:'Lora', textFont:'Jost',note:'Книжные засечки и лаконичный текст.'},
 {id:'luxe', label:'Высокий контраст', heading:'playfair', body:'manrope', titleFont:'Playfair', textFont:'Manrope',note:'Контрастная антиква и спокойный гротеск.'},
] as const
export type PairId=typeof PAIRS[number]['id']
export type PairChoice=PairId|'auto'
export type Finish='glass'|'marble'
export const THEMES=[
  {id:'mirror',label:'Жидкое зеркало',sample:'linear-gradient(140deg,#a9c5e0,#2b4f73 48%,#11243a)',grade:[.03,.06,.10,0,.16,.28,.39,0,.64,.78,.88,0],pair:'clear'},
  {id:'copper',label:'Светлая медь',sample:'linear-gradient(140deg,#fff1dc,#d6a181 55%,#a65d3d)',grade:[.75,.593,.495,1,.895,.790,.695,0,.997,.949,.892,0],pair:'editorial'},
  {id:'pearl',label:'Перламутр',sample:'linear-gradient(140deg,#fffef7,#d2e0e5 55%,#9fb5bd)',grade:[.64,.714,.750,1,.872,.921,.935,0,.999,.995,.974,0],pair:'fine'},
  {id:'jade',label:'Графит и нефрит',sample:'linear-gradient(140deg,#b3ddbb,#477f65 53%,#15332a)',grade:[.020,.064,.052,1,.083,.237,.179,0,.438,.677,.545,0],pair:'tall'},
  {id:'rose',label:'Розовый кварц',sample:'linear-gradient(140deg,#fff2f8,#eebbd5 53%,#ae6286)',grade:[.76,.576,.658,1,.925,.817,.870,0,.999,.961,.980,0],pair:'notebook'},
  {id:'lavender',label:'Лаванда',sample:'linear-gradient(140deg,#faf1ff,#c6b9ed 50%,#8375be)',grade:[.426,.422,.641,1,.73,.695,.866,0,.977,.936,.998,0],pair:'soft'},
  {id:'wine',label:'Тёмное бордо',sample:'linear-gradient(140deg,#ecd0d7,#9e5566 54%,#280f20)',grade:[.077,.020,.038,1,.292,.112,.161,0,.629,.421,.470,0],pair:'contrast'},
  {id:'frost',label:'Ледяной голубой',sample:'linear-gradient(140deg,#e7f8ff,#82c9eb 52%,#3b83c6)',grade:[.306,.565,.769,1,.555,.823,.971,0,.892,.972,.996,0],pair:'ice'},
  {id:'ocean',label:'Морская бирюза',sample:'linear-gradient(140deg,#90eae4,#249999 54%,#032a31)',grade:[.020,.113,.142,1,.050,.340,.366,0,.280,.733,.664,0],pair:'marine'},
  {id:'sage',label:'Нежный шалфей',sample:'linear-gradient(140deg,#f3f8df,#abc692 53%,#668f64)',grade:[.463,.561,.376,1,.697,.793,.589,0,.947,.976,.858,0],pair:'garden'},
  {id:'sand',label:'Сливочный песок',sample:'linear-gradient(140deg,#fff9df,#e8ca85 51%,#a58a43)',grade:[.589,.496,.316,1,.823,.728,.512,0,.989,.950,.815,0],pair:'classic'},
  {id:'graphite',label:'Серый графит',sample:'linear-gradient(140deg,#e0e2e8,#626773 51%,#1a1b22)',grade:[.071,.074,.087,1,.197,.205,.237,0,.550,.561,.599,0],pair:'luxe'},
] as const
export type ThemeId=typeof THEMES[number]['id']

export type FontPairId = PairChoice;
export type Motion = 'system' | 'on' | 'paused';
export type Background = 'topography' | 'liquid' | 'plain';
export type TeacherAppearance = Readonly<{
  themeId: ThemeId;
  fontPairId: FontPairId;
  finish: Finish;
  motion: Motion;
  background: Background;
}>;
export type SyncedAppearance = Omit<TeacherAppearance, 'motion' | 'background'>;

export const DEFAULT_APPEARANCE: TeacherAppearance = Object.freeze({
  themeId: 'mirror',
  fontPairId: 'auto',
  finish: 'glass',
  motion: 'system',
  background: 'topography',
});
export const getTheme = (id: ThemeId) => THEMES.find(theme => theme.id === id) ?? THEMES[0];
export const getPair = (pair: FontPairId, theme: ThemeId) => PAIRS.find(p => p.id === (pair === 'auto' ? getTheme(theme).pair : pair)) ?? PAIRS[0];

export function normalizeAppearance(value: unknown): TeacherAppearance {
  const x = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    themeId: THEMES.find(theme => theme.id === x.themeId)?.id ?? DEFAULT_APPEARANCE.themeId,
    fontPairId: PAIRS.find(pair => pair.id === x.fontPairId)?.id ?? DEFAULT_APPEARANCE.fontPairId,
    finish: x.finish === 'marble' ? 'marble' : DEFAULT_APPEARANCE.finish,
    motion: x.motion === 'paused' || x.motion === 'on' ? x.motion : DEFAULT_APPEARANCE.motion,
    // Older stored records have no background selector. Respect an explicit
    // live/paused choice instead of replacing its selected liquid artwork.
    background: x.background === 'topography' || x.background === 'liquid' || x.background === 'plain'
      ? x.background : x.background === undefined && (x.motion === 'on' || x.motion === 'paused')
        ? 'liquid' : DEFAULT_APPEARANCE.background,
  };
}

export function sameAppearance(a: TeacherAppearance, b: TeacherAppearance) {
  return a.themeId === b.themeId && a.fontPairId === b.fontPairId && a.finish === b.finish && a.motion === b.motion && a.background === b.background;
}
