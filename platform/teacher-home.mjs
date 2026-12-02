import {calendarDay,calendarTime} from './teacher-calendar.mjs';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v)+' ₽';
const paths={home:'<path d="m3 10 9-7 9 7M5.5 9v11h13V9M10 20v-6h4v6"/>',user:'<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a7 7 0 0 1 14 0v2Z"/>',calendar:'<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M7 3v5M17 3v5M3.5 10h17"/>',wallet:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',note:'<path d="M5 3h14v11l-6 7H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM13 21v-7h6"/>',arrow:'<path d="M6 18 18 6M7 6h11v11"/>',plus:'<path d="M12 4v16M4 12h16"/>',spark:'<path d="M12 2c1.9 6.1 3.9 8.1 10 10-6.1 1.9-8.1 3.9-10 10C10.1 15.9 8.1 13.9 2 12 8.1 10.1 10.1 8.1 12 2Z" fill="currentColor" stroke="none"/>'};
export const homeIcon=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
const unavailable='disabled title="Функция пока недоступна в TAS"';
const action=(text,target,kind='solid',attr='')=>`<button type="button" class="home-button home-${kind}" ${target?'data-home-action="'+target+'"':unavailable} ${attr}>${text}</button>`;
const bullets=items=>`<ul class="home-bullets">${items.map(x=>'<li>'+homeIcon('spark')+'<span>'+x+'</span></li>').join('')}</ul>`;
const title=(name,icon,badge,tone='pink')=>`<div class="home-card-head"><span class="home-icon">${homeIcon(icon)}</span><h2>${name}</h2><span class="home-status home-status-${tone}">${badge}</span></div>`;
const numberLabel=n=>n+' '+(n%100>=11&&n%100<=14?'учеников':n%10===1?'ученик':n%10>=2&&n%10<=4?'ученика':'учеников');
export function renderTeacherHome(data,studentName,now=new Date()) {
  const today=calendarDay(now), date=today.slice(8)+'.'+today.slice(5,7)+'.'+today.slice(2,4);
  const students=data.students||[];
  const lessons=(data.lessons||[]).filter(l=>calendarDay(l.lessonAt)===today).sort((a,b)=>Date.parse(a.lessonAt)-Date.parse(b.lessonAt));
  const overdue=(data.invoices||[]).filter(i=>!i.cancelledAt&&i.dueOn&&i.dueOn<today&&Number(i.amount)>Number(i.paid));
  const debtMap=new Map();
  for(const i of overdue){const old=debtMap.get(i.membershipId)||{name:i.studentName||studentName(i.membershipId),amount:0};old.amount+=(Math.round(i.amount*100)-Math.round(i.paid*100))/100;debtMap.set(i.membershipId,old);}
  const debts=[...debtMap.values()];
  const rows=lessons.map(l=>{
    const end=Date.parse(l.lessonAt)+Math.max(1,...(l.participants||[]).map(p=>Number(p.durationMinutes)||60))*60000;
    const label=l.title||(l.participants||[]).map(p=>studentName(p.membershipId)).join(' · ')||'Занятие';
    return `<div class="home-event">${homeIcon('calendar')}<div><strong>Занятие: ${safe(label)}</strong><small>${calendarTime(l.lessonAt)}–${calendarTime(end)}</small></div><button type="button" class="home-circle" data-home-action="lesson" data-home-lesson="${safe(l.id)}" aria-label="Открыть занятие: ${safe(label)}">${homeIcon('arrow')}</button></div>`;
  }).join('');
  return `<div class="reference-home">
    <h1 class="home-page-title">Ваш путь в TAS</h1>
    <div class="home-journey">
      <section class="home-journey-card" data-home-card="social">
        ${title('Social','globe','Не создана')}
        ${bullets(['Расскажите о себе','Поделитесь ссылкой в соцсетях','Ученики сами запишутся на урок'])}
        ${action('Создать страницу',null)}
        <img class="home-illustration home-social-art" src="./home-social.webp" alt="" width="177" height="133">
      </section>
      <section class="home-journey-card" data-home-card="lessons">
        ${title('Занятия','calendar',numberLabel(students.length),'blue')}
        <h3>Назначьте занятие</h3><p class="home-card-description">Создайте урок — он появится<br class="home-desktop-break"> в расписании, а TAS поможет<br class="home-desktop-break"> с напоминаниями</p>
        ${action('Добавить занятие','add-lesson')}
        <img class="home-illustration home-lesson-art" src="./home-lesson.webp" alt="" width="201" height="173">
      </section>
      <section class="home-journey-card" data-home-card="pay">
        ${title('Пэй','wallet','Не подключен')}
        ${bullets(['Подключите СБП','Выставьте счет и получите оплату','Есть интеграция с «Мой налог»'])}
        <div class="home-pay-actions">${action('Подключить Пэй',null)}${action('Гайд по функционалу',null,'outline')}</div>
      </section>
    </div>
    <section class="home-panel home-agenda" aria-label="Расписание и заметки">
      <div class="home-agenda-column"><header class="home-panel-head"><h2>Расписание на сегодня, ${date}</h2><button class="home-circle" type="button" data-home-action="add-lesson" aria-label="Добавить занятие">${homeIcon('plus')}</button></header>
        <div class="home-event-list">${rows||'<div class="home-event home-empty">'+homeIcon('calendar')+'<span>На сегодня занятий нет</span></div>'}</div>
        ${action('Открыть ленту событий','calendar','outline')}
      </div>
      <div class="home-agenda-column"><header class="home-panel-head"><h2>Заметки на сегодня, ${date}</h2><button type="button" class="home-circle" ${unavailable} aria-label="Добавить заметку (недоступно)">${homeIcon('plus')}</button></header>
        <div class="home-event-list"><div class="home-event home-note">${homeIcon('note')}<span>Заметки пока недоступны</span></div></div>
        ${action('Заметки на неделю',null,'outline')}
      </div>
    </section>
    <div class="home-middle">
      <section class="home-invite"><h2>Пригласите учеников в TAS</h2><p>Пригласите учеников — они смогут<br class="home-desktop-break"> входить в кабинет и выполнять задания</p><button class="home-link" data-home-action="students" type="button">Подробнее</button><img src="./home-invite.webp" alt="" width="132" height="182"></section>
      <section class="home-debts"><h2>Ваши должники</h2><div class="home-debt-rows">${debts.length?debts.slice(0,3).map(d=>`<div class="home-debt"><span class="home-debt-avatar">${safe(d.name?.trim().charAt(0)||'?')}</span><span>${safe(d.name)}</span><strong>${safe(money(d.amount))}</strong></div>`).join(''):'<p class="home-no-debts">Просроченных счетов нет</p>'}</div>${action('Показать всех ('+debts.length+')','overdue','outline')}</section>
    </div>
    <section class="home-panel home-finance">
      <div class="home-finance-column"><header class="home-panel-head"><div><h2>Доход за неделю</h2><p class="home-subtle">Нет данных о поступлениях за период</p></div><button type="button" class="home-currency" disabled>RUB <span>›</span></button></header>
        <div class="home-metrics"><div><span>Заработано за неделю</span><strong>—</strong></div><div><span>Ожидаемый недельный заработок</span><strong>—</strong></div></div><div class="home-income-track"></div><div class="home-income-legend"><span>Ожидается</span><span>Получено</span></div></div>
      <div class="home-finance-column"><header class="home-panel-head"><div><h2>Заработок по месяцам</h2><p class="home-subtle">Фактический доход за год</p></div><strong class="home-big-number">—</strong></header>
        <div class="home-metrics"><div><span>Предыдущий месяц</span><strong>—</strong></div><div><span>Текущий месяц</span><strong>—</strong></div></div><div class="home-chart-empty"><span>Нет разбивки поступлений по месяцам</span></div></div>
      <button type="button" class="home-link home-finance-link" data-home-action="invoices">Счета и поступления</button>
    </section>
  </div>`;
}
