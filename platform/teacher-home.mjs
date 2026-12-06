import {calendarDay,calendarTime} from './teacher-calendar.mjs';
import {summarizeHomeDebts} from './teacher-data.mjs';
// Exact decorative crops from the owner's screenshots, embedded for both static cabinet hosts.
const artwork={"social":"data:image/webp;base64,UklGRjAFAABXRUJQVlA4ICQFAABwJQCdASqxAIUAPrVQn0unJKalLVZqiOAWiWMA0bpxZ7SGqcJjtpwcJM75DRqxlrojso0pjniRk6t+Dyy4uIzJJp/MH/JScX2+647wTw1qr3gQ8OxKwk/sg+iDDBxKxDJh7KwJsnsrAx8QCi1vAhYwnlkR0bqRNbhj7v+ITTsmDvKtqoZv7ubXLRgp70oKoDN78CMoZ2O19mo/AcvQeOQ5Fvb6fE0lFto/JjchZRj4ezUcfz/OHawGaS4phAOQF1TJgTm/7s2g/p3vEuwBF18ZfSqSXcRz/Z2R4Jj+eKq1ClX3NnaO76VAxxrEvLrGtw6qDKZAH6zV0PEdtkUmOfmY1P0mDskho64UHxiqI77MxG67ut+myo9bpyAv1RbkatQg+mSGmWx5GsTaNYqfA7I64EUsAAD++bsqmnIy4ds9ccPFNq0uDqRwwRmGYpGjMAF4xD+7/NCSiOApPfBHrCquNmg90zkUf/Sf1gVijgM5NnYcyRFvL+dgXOIBpOy/Sbv9BELmAjBHOdMrSkrrCknWd8HQBxiwaNYL480cmAMgil4Vl0+786DfY1V8vNBRz7m0EPvlgMqpncmbhpv2PXRi6jsoPGRs5pe8Stw3OA0HV4A5EmonFVso1guEJ1Z+psg6ijIfh/hCF3CwmYW0PAefduEhxjqI/r6DIZXkeaIBgdVfBQXRQ14gExfuPWHfI0XSozwGZ2+xDv6taTP/ZbUrPybH+Yte2M1R7JSsvYCupz7dn3Ol1BqzryESV77N3jmeC9ARg5Fkv54St3ndjJ4TRuhIIGhCoDWoO2VjRqlfUFmy5511S7SWif6SqrxTJbSC5Do27zYvinlpsPeVlIZoulLVBJNsdg2dV1Zsg02EIjoD4mdCA/7t7E0BhXt9gSh8I7UU61Re7nk86/HeFVtsb49wVdtu54g1zRG+gbYATjA3USpLui2J+aklltaXhkK18mclaCBn5zuCkDjKAkMEx2bd3ob+48/oKAM1l9yOmWqlq/2YrhM63rEDdsGQ30dGoNMh/xqGtxAkKY+uJd6VFwdOaLWqQo8WPTDzpajC12MMwU0KdzbZ/08yWOWPHv4eJtyTKM/sisE1uiBpyK51M+M6OBcvookP67yBFnJoSsy4KNRNRSr8VE+nVcQcmubB3ZjvQQk0J0gyjLjRBtzYtZNPKYpHnS2Ha2LBLGFnrjtkUhu1Ys9M3Na7+u6UEuJlzbtVlFrf/48vwbJMRkj3XNgCCBVw98ie/2PFUaRSkFQTyolxBT3IDhBa0wIJC//9DaiVj83bZjzqEC8YpRrw1tm52SZ/IxJq6yk2ntvuijpG7h509CNA8XSadV2a+fHU4/VxBYeej63TNNeLO3SgUOWNAs1UgTek3otP6zmhJhFzxVV03EC50WIlh87MAkFMnpFzGFV+pmEKCE7/eDGQWRL1ORrQVQYSZlhxcQUuej7/gbPXyS+KgqOs4AK2/X60sBmvZz/zuOsxwMWPCVuCa/kzgnG0E/Y2fJp56SsrvZ4C1opIMGygFfnHNSxANbWyneIaNcGNxwneiVOOJ8WV003W44R6sQxBS6Hinw/bONwz69/ZWyF1LK5zeoJo1NdL9lTBSVOWlqBsF4g1MKvnFLBTfK/DlHJpjkoBC8wH0NOL5Y9zZAFDkI5KIqx6sgK26vbQZT4isfEQ1CgxHZIjQUre0rq8M6kDfCvO3iob0WCGKddt2glH8K0gyNF6D9IVFSyDioiwV8QyMbAA4qhuZZwAAA==","lesson":"data:image/webp;base64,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","invite":"data:image/webp;base64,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"};
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v)+' ₽';
const paths={home:'<path d="m3 10 9-7 9 7M5.5 9v11h13V9M10 20v-6h4v6"/>',user:'<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a7 7 0 0 1 14 0v2Z"/>',calendar:'<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M7 3v5M17 3v5M3.5 10h17"/>',wallet:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',note:'<path d="M5 3h14v11l-6 7H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM13 21v-7h6"/>',arrow:'<path d="M6 18 18 6M7 6h11v11"/>',plus:'<path d="M12 4v16M4 12h16"/>',spark:'<path d="M12 2c1.9 6.1 3.9 8.1 10 10-6.1 1.9-8.1 3.9-10 10C10.1 15.9 8.1 13.9 2 12 8.1 10.1 10.1 8.1 12 2Z" fill="currentColor" stroke="none"/>'};
export const homeIcon=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
const unavailable='disabled title="Функция пока недоступна в TAS"';
const action=(text,target,kind='solid',attr='')=>`<button type="button" class="home-button home-${kind}" ${target?'data-home-action="'+target+'"':unavailable} ${attr}>${text}</button>`;
const bullets=items=>`<ul class="home-bullets">${items.map(x=>'<li>'+homeIcon('spark')+'<span>'+x+'</span></li>').join('')}</ul>`;
const title=(name,icon,badge,tone='pink')=>`<div class="home-card-head"><span class="home-icon">${homeIcon(icon)}</span><h2>${name}</h2><span class="home-status home-status-${tone}">${badge}</span></div>`;
const numberLabel=n=>n+' '+(n%100>=11&&n%100<=14?'учеников':n%10===1?'ученик':n%10>=2&&n%10<=4?'ученика':'учеников');
// One read-only projection for both renderers; no additional API request.
export function homeAgendaModel(data,studentName,now=new Date()) {
  const day=calendarDay(now), date=day.slice(8)+'.'+day.slice(5,7)+'.'+day.slice(2,4);
  const lessons=(data.lessons||[]).filter(l=>calendarDay(l.lessonAt)===day).sort((a,b)=>Date.parse(a.lessonAt)-Date.parse(b.lessonAt));
  const rows=lessons.map(l=>{
    const end=Date.parse(l.lessonAt)+Math.max(1,...(l.participants||[]).map(p=>Number(p.durationMinutes)||60))*60000;
    const label=l.title||(l.participants||[]).map(p=>studentName(p.membershipId)).join(' · ')||'Занятие';
    return {id:l.id,label,time:calendarTime(l.lessonAt)+'–'+calendarTime(end)};
  });
  return {day,date,rows};
}
export function renderTeacherHome(data,studentName,now=new Date(),financeRead=true) {
  const {day:today,date,rows:agenda}=homeAgendaModel(data,studentName,now);
  const students=data.students||[];
  const summary=data.dashboardDebts?.day===today?data.dashboardDebts:summarizeHomeDebts(data.invoices||[],today);
  const debts=summary.items.map(d=>({...d,name:d.name||studentName(d.membershipId)}));
  const rows=agenda.map(l=>`<div class="home-event">${homeIcon('calendar')}<div><strong>Занятие: ${safe(l.label)}</strong><small>${safe(l.time)}</small></div><button type="button" class="home-circle" data-home-action="lesson" data-home-lesson="${safe(l.id)}" aria-label="Открыть занятие: ${safe(l.label)}">${homeIcon('arrow')}</button></div>`).join('');
  return `<div class="reference-home">
    <h1 class="home-page-title">Ваш путь в TAS</h1>
    <div class="home-journey">
      <section class="home-journey-card" data-home-card="social">
        ${title('Social','globe','Не создана')}
        ${bullets(['Расскажите о себе','Поделитесь ссылкой в соцсетях','Ученики сами запишутся на урок'])}
        ${action('Создать страницу',null)}
        <img class="home-illustration home-social-art" src="${artwork.social}" alt="" width="177" height="133">
      </section>
      <section class="home-journey-card" data-home-card="lessons">
        ${title('Занятия','calendar',numberLabel(students.length),'blue')}
        <h3>Назначьте занятие</h3><p class="home-card-description">Создайте урок — он появится<br class="home-desktop-break"> в расписании, а TAS поможет<br class="home-desktop-break"> с напоминаниями</p>
        ${action('Добавить занятие','add-lesson')}
        <img class="home-illustration home-lesson-art" src="${artwork.lesson}" alt="" width="201" height="173">
      </section>
      ${financeRead?`<section class="home-journey-card" data-home-card="pay">
        ${title('Пэй','wallet','Не подключен')}
        ${bullets(['Подключите СБП','Выставьте счет и получите оплату','Есть интеграция с «Мой налог»'])}
        <div class="home-pay-actions">${action('Подключить Пэй',null)}${action('Гайд по функционалу',null,'outline')}</div>
      </section>`:''}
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
      <section class="home-invite"><h2>Пригласите учеников в TAS</h2><p>Пригласите учеников — они смогут<br class="home-desktop-break"> входить в кабинет и выполнять задания</p><button class="home-link" data-home-action="students" type="button">Подробнее</button><img src="${artwork.invite}" alt="" width="132" height="182"></section>
      ${financeRead?`<section class="home-debts"><h2>Ваши должники</h2><div class="home-debt-rows">${debts.length?debts.slice(0,3).map(d=>`<div class="home-debt"><span class="home-debt-avatar">${safe(d.name?.trim().charAt(0)||'?')}</span><span>${safe(d.name)}</span><strong>${safe(money(d.amount))}</strong></div>`).join(''):'<p class="home-no-debts">Просроченных счетов нет</p>'}</div>${action('Показать всех ('+summary.total+')','overdue','outline')}</section>`:''}
    </div>
    ${financeRead?`<section class="home-panel home-finance">
      <div class="home-finance-column"><header class="home-panel-head"><div><h2>Доход за неделю</h2><p class="home-subtle">Нет данных о поступлениях за период</p></div><button type="button" class="home-currency" disabled>RUB <span>›</span></button></header>
        <div class="home-metrics"><div><span>Заработано за неделю</span><strong>—</strong></div><div><span>Ожидаемый недельный заработок</span><strong>—</strong></div></div><div class="home-income-track"></div><div class="home-income-legend"><span>Ожидается</span><span>Получено</span></div></div>
      <div class="home-finance-column"><header class="home-panel-head"><div><h2>Заработок по месяцам</h2><p class="home-subtle">Фактический доход за год</p></div><strong class="home-big-number">—</strong></header>
        <div class="home-metrics"><div><span>Предыдущий месяц</span><strong>—</strong></div><div><span>Текущий месяц</span><strong>—</strong></div></div><div class="home-chart-empty"><span>Нет разбивки поступлений по месяцам</span></div></div>
      <button type="button" class="home-link home-finance-link" data-home-action="invoices">Счета и поступления</button>
    </section>`:''}
  </div>`;
}
