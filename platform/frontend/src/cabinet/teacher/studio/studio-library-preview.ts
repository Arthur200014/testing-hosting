import {createParameterLesson,createStudioBlock,studioRegistry,validateStudioDocument,type StudioDocument,type StudioBlockType} from '../../shared/studio/document';
import {activeScenePresets,scenePresets,type ScenePreset,type ScenePresetId} from './studio-composition';
export type LibraryFilter='all'|'tools'|'games';
export const mechanismPurpose:Record<ScenePresetId,string>={
 explanation:'Прочитайте правило и увидьте короткий пример.',
 'guided-check':'Прочитайте правило, решите задачу и проверьте ответ.',
 numeric:'Введите число, чтобы проверить решение.',
 pairs:'Соотнесите термин и определение, затем проверьте пары.',
 proof:'Проверьте этапы доказательства, откройте подсказку при необходимости.',
 parameter:'Перемещайте уровень a, наблюдайте точки пересечения и отвечайте.',
 planar:'Постройте линию на чертеже, используя поле рисования.',
 spatial:'Поверните куб и ответьте на вопрос о вершинах.',
 material:'Выберите реальный файл библиотеки и поставьте задачу рядом.',
 maze:'Отвечайте на вопросы маршрута: верный ответ открывает следующий шаг.',
 detective:'Найдите неверный шаг, классифицируйте ошибку и исправьте.',
 'math-sort':'Распределите карточки по математическим критериям и исправляйте ошибки.',
 'proof-bridge':'Соедините уже доказанные утверждения с теоремой и докажите все цели.',
 safe:'Выберите порядок независимых заданий и соберите код.',
 factory:'Решайте пять связанных задач о бумаге: каждый расчёт изменяет склад или кассу.',
};
export function libraryPresets(filter:LibraryFilter,query=''){
 const active=new Set(activeScenePresets().map(p=>p.id)),needle=query.trim().toLocaleLowerCase('ru-RU');
 return scenePresets.filter(p=>(filter==='all'||(filter==='games')===(p.category==='Игра'))&&(!needle||[p.title,p.description,p.category,mechanismPurpose[p.id]].some(x=>x.toLocaleLowerCase('ru-RU').includes(needle))))
  .map(p=>({preset:p,available:active.has(p.id)}));
}
export function createMechanicDemo(preset:ScenePreset):StudioDocument|null{
 if(!preset.slots.every(type=>Object.hasOwn(studioRegistry,type))||preset.id==='material')return null;
 const doc=preset.id==='parameter'?createParameterLesson('demo-page',['demo-theory','demo-graph','demo-answer']):{
  schemaVersion:1 as const,title:'Демо: '+preset.title,pages:[{id:'demo-page',blocks:preset.slots.map((t,i)=>{
   const block=createStudioBlock(t as StudioBlockType,'demo-block-'+(i+1));
   if(block.type==='theory')return {...block,config:{text:preset.id==='guided-check'?'Периметр квадрата равен четырём длинам стороны: P = 4a. Если P = 28, длина стороны равна 28 ÷ 4.':'Площадь прямоугольника равна произведению его сторон: S = a · b. При a = 3 и b = 4 площадь равна 12.'}};
   if(block.type==='numeric-question')return {...block,config:{prompt:preset.id==='spatial'?'Сколько вершин у куба?':preset.id==='guided-check'?'Периметр квадрата 28. Найдите сторону.':'Периметр квадрата 24. Найдите сторону.'},rubric:{correctAnswer:preset.id==='spatial'?8:preset.id==='guided-check'?7:6,tolerance:0}};
   if(block.type==='drawing')return {...block,config:{...block.config,prompt:'Набросайте треугольник и высоту от вершины к основанию BC.'}};
   return block;
  })}]};
 return validateStudioDocument(doc).length===0?doc:null;
}
