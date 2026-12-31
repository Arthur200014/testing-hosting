import type {GameSummary} from './studio-history-api';

const gameNames={maze:'Лабиринт', 'error-detective':'Детектив ошибок','safe-quest':'Сейф','paper-factory':'Математическая фабрика','proof-bridge':'Мост доказательств','math-sort':'Математическая сортировка'} as const;
const gameStatus={'not-started':'Не начато','in-progress':'В процессе',complete:'Завершено',unavailable:'История недоступна'} as const;
export function FormativeGameSummary({games,when}:{games:GameSummary[];when:(value:string)=>string}){
 if(!games?.length)return null;
 return <section aria-label="Игровая практика">
  <h3>Игровая практика</h3><p>Учебные действия, а не оценка или подтверждение освоения темы. Первые попытки могут включать подсказки.</p>
  <div className="tas-studio-rows">{games.map(game=><article key={game.blockId} className="tas-studio-block">
   <strong>{game.title}</strong><p>{gameNames[game.type]} · {gameStatus[game.status]}</p>
   {game.status==='unavailable'?<p>Сохранённые действия не удалось подтвердить.</p>:game.status!=='not-started'&&<>
    <p>Первые попытки: верно {game.firstCorrect} · с ошибкой {game.firstWrong}</p>
    <p>Все проверенные ходы: верно {game.correctMoves} · с ошибкой {game.wrongMoves}</p>
    <p>Действий: {game.commands}{game.remediations!==null&&(game.type==='maze'?' · Возвратов из разбора: ':' · Решено корректирующих задач: ')+game.remediations}{game.hints!==null&&' · Подсказок: '+game.hints}</p>
    {game.firstActivityAt&&game.lastActivityAt&&<p>Первая запись: {when(game.firstActivityAt)} · Последняя: {when(game.lastActivityAt)}</p>}
   </>}
  </article>)}</div>
 </section>;
}
