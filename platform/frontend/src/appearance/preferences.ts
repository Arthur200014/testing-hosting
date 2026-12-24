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
// Stable IDs and grade values remain compatible with existing preferences and archived assets.
// Live appearance palettes use CSS color tokens only; samples show solid palette swatches.
export const THEMES=[
  {id:'mirror',label:'Ink & Pop',sample:'linear-gradient(90deg,#f8f7f2 0 42%,#222226 42% 70%,#dcf684 70%)',grade:[.03,.06,.10,0,.16,.28,.39,0,.64,.78,.88,0],pair:'clear'},
  {id:'copper',label:'Тёплая редакция',sample:'linear-gradient(90deg,#fcf8f2 0 42%,#ae382d 42% 70%,#f3d9c6 70%)',grade:[.75,.593,.495,1,.895,.790,.695,0,.997,.949,.892,0],pair:'editorial'},
  {id:'pearl',label:'Перламутр',sample:'linear-gradient(90deg,#f5f8f8 0 42%,#366778 42% 70%,#dcecef 70%)',grade:[.64,.714,.750,1,.872,.921,.935,0,.999,.995,.974,0],pair:'fine'},
  {id:'jade',label:'Нефрит',sample:'linear-gradient(90deg,#f5f8f2 0 42%,#21634d 42% 70%,#cfeadc 70%)',grade:[.020,.064,.052,1,.083,.237,.179,0,.438,.677,.545,0],pair:'tall'},
  {id:'rose',label:'Розовый кварц',sample:'linear-gradient(90deg,#fbf6f7 0 42%,#9b365f 42% 70%,#f9dde9 70%)',grade:[.76,.576,.658,1,.925,.817,.870,0,.999,.961,.980,0],pair:'notebook'},
  {id:'lavender',label:'Лаванда',sample:'linear-gradient(90deg,#f8f6fc 0 42%,#6040b8 42% 70%,#ede0ff 70%)',grade:[.426,.422,.641,1,.73,.695,.866,0,.977,.936,.998,0],pair:'soft'},
  {id:'wine',label:'Бордо',sample:'linear-gradient(90deg,#fbf6f7 0 42%,#8e2d48 42% 70%,#f3dce4 70%)',grade:[.077,.020,.038,1,.292,.112,.161,0,.629,.421,.470,0],pair:'contrast'},
  {id:'frost',label:'Светлый класс',sample:'linear-gradient(90deg,#f4f7fc 0 42%,#244fd1 42% 70%,#e4ff7b 70%)',grade:[.306,.565,.769,1,.555,.823,.971,0,.892,.972,.996,0],pair:'ice'},
  {id:'ocean',label:'Морская бирюза',sample:'linear-gradient(90deg,#f3f8f6 0 42%,#126368 42% 70%,#cfefec 70%)',grade:[.020,.113,.142,1,.050,.340,.366,0,.280,.733,.664,0],pair:'marine'},
  {id:'sage',label:'Нежный шалфей',sample:'linear-gradient(90deg,#f5f8ef 0 42%,#4b6735 42% 70%,#ddeac9 70%)',grade:[.463,.561,.376,1,.697,.793,.589,0,.947,.976,.858,0],pair:'garden'},
  {id:'sand',label:'Сливочный песок',sample:'linear-gradient(90deg,#faf6ec 0 42%,#785921 42% 70%,#f2e6bf 70%)',grade:[.589,.496,.316,1,.823,.728,.512,0,.989,.950,.815,0],pair:'classic'},
  {id:'graphite',label:'Графит',sample:'linear-gradient(90deg,#f5f6f5 0 42%,#38474f 42% 70%,#e3ebee 70%)',grade:[.071,.074,.087,1,.197,.205,.237,0,.550,.561,.599,0],pair:'luxe'},
] as const
export type ThemeId=typeof THEMES[number]['id']

export type FontPairId = PairChoice;
export type Motion = 'system' | 'on' | 'paused';
export type TeacherAppearance = Readonly<{
  themeId: ThemeId;
  fontPairId: FontPairId;
  finish: Finish;
  motion: Motion;
}>;
export type SyncedAppearance = Omit<TeacherAppearance, 'motion'>;

export const DEFAULT_APPEARANCE: TeacherAppearance = Object.freeze({
  themeId: 'copper',
  fontPairId: 'auto',
  finish: 'glass',
  motion: 'system',
});
export const getTheme = (id: ThemeId) => THEMES.find(theme => theme.id === id) ?? THEMES.find(theme => theme.id === DEFAULT_APPEARANCE.themeId)!;
export const getPair = (pair: FontPairId, theme: ThemeId) => PAIRS.find(p => p.id === (pair === 'auto' ? getTheme(theme).pair : pair)) ?? PAIRS[0];

export function normalizeAppearance(value: unknown): TeacherAppearance {
  const x = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    themeId: THEMES.find(theme => theme.id === x.themeId)?.id ?? DEFAULT_APPEARANCE.themeId,
    fontPairId: PAIRS.find(pair => pair.id === x.fontPairId)?.id ?? DEFAULT_APPEARANCE.fontPairId,
    finish: x.finish === 'marble' ? 'marble' : DEFAULT_APPEARANCE.finish,
    motion: x.motion === 'paused' || x.motion === 'on' ? x.motion : DEFAULT_APPEARANCE.motion,
  };
}

export function sameAppearance(a: TeacherAppearance, b: TeacherAppearance) {
  return a.themeId === b.themeId && a.fontPairId === b.fontPairId && a.finish === b.finish && a.motion === b.motion;
}
