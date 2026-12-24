import {collectionPage,collectionPager} from './tas-collection.mjs';
import {homeIcon} from './teacher-home.mjs';
import {calendarTime,calendarDay} from './teacher-calendar.mjs';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v)+' ₽';
const svg=(p)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>';
const icons={search:svg('<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 6 6"/>'),edit:svg('<path d="m4 16-1 5 5-1L21 7l-4-4Z M14 6l4 4"/>'),bell:svg('<path d="M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 21h4"/>'),chevron:svg('<path d="m9 5 7 7-7 7"/>'),file:svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>')};
const art='data:image/webp;base64,UklGRjoFAABXRUJQVlA4IC4FAADQGwCdASpmAIIAPrVQok2nJCMiJjFcYOAWiWUAyqzejfpIr3/vPmosONMM0aYCHPWZjxuG69d9Nf2UgGLybq14lPLqzv/vNCDJWMvfmgn9WY6vJ1zD86jqWB+S3ObOh2PH9iR8ND5v+T275dgaPrlfiUCR9rzYVxumXFd/dejhTfwshWYnRz+WnCKb3QG1v5BXpX6miT7z4z8a2Ft82Hu+p6KGXBfjF6xHO/6wteURa0QJe5SlSh6W1vGcVTNtGA1dk2BU40K7fH4JnGHzbN/bUYfXTCp5/pP9bAVQ2EOna75RZrz+kAAA/vWg/gv9ZeXwIthgyT0ngSb5/49IdsHq1M0aFH92g3BmgJL9h66VXy3a3Ur9OSy03QUjS04B2ukmupmBwIHk/amBLGmquTqPN0gbki84Klgw3iB4QqjgKUlZDKbMfzSg5p2B8PSOfYf+9A1XSLvD0EshZZA3Fj2F+0qWLkfhnkYD/YeAAHLvDC09xgfrc9q2Q7fqUsmpZVl8a591xjb0agOrrWyMmGCXGsCspFWp3z2RKLghgETyHlazNltAjmPuNLw8SUABxr2HP+aQUqwc8D1PXRvrlH4WTN/HRM99FDcA2OtCMvJfANnHqYnHmFZbuDdVOJfXce1RoC2AD5QZ3dytKSY/tOe8jnnYUvPWs2GEWZHWuVJON8MRw6FupNDIFqWYmbLtdGtmyZrEqgYLwawklfY+ykawJ84D7kkus+EK3zr2qbmjFD73qHku5zMxJl09OcEMBY/PjsxjKXUBAr9NhAj8HTz/SnAwz10kxkZsJY3y59DFGrRKfbnIFhj4OWdzIfXIEw6SpS/UeRG4UTxW3lXTiMiMCq/R/dFsqY2FE289Tb1+FXjyyiOnzkoZXGIcS8ws56A9Vw09Xw48OqdvUlsqEBzmOGuqrHjdlerbUm3D8O/WBuDuNSIPd064E5tnFR4PP/JOh/78W36soaxMTpbTIXPs9p+0ASEss5YbRo0kZkzAFhhnQLI9pLl4gg7jPpOttBgIxQSxkd+ikMb3F4XnDTXKHL2KahLGSYQkxArxwr5Yd+kJAkoB0TxJRjuuraO/9qKNsdjm3ds7Z/KTC/M4zRoS4NgqT8iOM5gES9G2yvRi1ULu3CH3JgcEA1AYay1TjF9kB86BYjcaTvTLULBD04u5dbTpYsa0txAWyAlBQwARXaDxukcTwKxBURRyVs1WqzNEC5hoJuaoiZhxV6X9K65nRcv+j0Akc1/mTj+oP8EEqA4LuHic7/aVbUKWF4P5tiRLiBGS7zWbT9Wa9FddjbsGvxRrJECv/vb1FP9+ATH90Be9lsIdDj/RdbtxpIAKrMQrysRZJ/zr/3ZNklR/lNgw8pnM2Wgyjwo+V9yz6lBj1dN+KyNDYk13Df8ojFNfSU+E2WewxO/oLdm4DM+7SEjRKuLWsGmNVhcVEU5Jx/YDeK9gjVlTuvINjTrM1AQBsfKWGTjgGC5Wsg+rQK9TmAxz22hE/MX5/eMzaBxAfmc3z6CeJ866051hYlOu4J9sEy+zBxVdZ4kBSTsGrAIPC62o6DJwX66f6RvoOGyouSPYAsTjEO7kuD5anc80FPQNf4lghPjIRlafpypqL/W6/m1ejb+Qz1GLlxDaMsEA50zUOiGQAvxA0d6WMV1j2M86dsxg+s8+Oq8SBsp/DtfvTqpWi9WIso0SG6h6svKlWTxyt7U3MBbacx3lIL+XwLccD8Yr0j3jeZbJB2AUDadtkMXozs4EeCoKEYbIZaz0AAA=';
const initials=name=>safe(String(name||'?').trim().split(/\s+/).slice(0,1).map(s=>s[0]).join('').toUpperCase());
const button=(text,attrs,kind='outline')=>`<button type="button" class="roster-button roster-${kind}" ${attrs}>${text}</button>`;
const round=(icon,attrs)=>`<button type="button" class="roster-circle" ${attrs}>${icon}</button>`;
const normalized=q=>String(q??'').trim().toLocaleLowerCase('ru-RU');
const matches=(q,...names)=>names.some(name=>normalized(name).includes(normalized(q)));
export function rosterProgramTone(program){let n=0;for(const letter of normalized(program))n=(n*31+letter.codePointAt(0))%3;return n;}
export function rosterRows(data,query='',archived=false,pages={}){
 const students=(data.students||[]).filter(s=>matches(query,s.studentName,s.programName,s.grade));
 const groups=(data.groups||[]).filter(g=>Boolean(g.isArchived)===archived&&matches(query,g.title,...(g.members||[]).map(m=>m.studentName)));
 const archivedClasses=(data.classes||[]).filter(c=>c.isArchived&&matches(query,c.studentName,c.title));
 const invoiceBalance=id=>(data.invoices||[]).filter(i=>i.membershipId===id&&!i.cancelledAt).reduce((sum,i)=>sum+Math.max(0,Math.round(Number(i.amount)*100)-Math.round(Number(i.paid)*100)),0)/100;
 const subMap=new Map((data.subscriptions||[]).map(s=>[s.membershipId,s]));
 const studentPage=collectionPage(archived?archivedClasses:students,pages,'students',6),groupPage=collectionPage(groups,pages,'groups',6);
 const studentCards=archived?[]:studentPage.items.map(s=>{
  const sub=subMap.get(s.membershipId),individual=(data.classes||[]).find(c=>c.studentMembershipId===s.membershipId&&!c.isArchived);
  return {id:s.membershipId,name:String(s.studentName??''),initial:String(s.studentName||'?').trim().split(/\s+/).slice(0,1).map(w=>w[0]).join('').toUpperCase(),program:s.programName||'',programTone:rosterProgramTone(s.programName),inviteClassId:individual&&individual.invitationStatus!=='accepted'?individual.id:null,balance:money(invoiceBalance(s.membershipId)),subscription:sub?String(sub.packageSize)+' занятий':'Абонемента нет'};
 });
 const cards=studentCards.map(s=>{
  const id=safe(s.id),name=safe(s.name);
  return `<article class="roster-student item" data-roster-student="${id}">
   <div class="roster-person"><div><button class="roster-name" type="button" data-open-student="${id}">${name}</button>
   ${s.program?`<span class="roster-program" data-tone="${s.programTone}">${safe(s.program)}</span>`:''}</div></div>
   <div class="roster-meters"><button type="button" class="roster-meter" data-roster-invoice="${id}" aria-label="Счета: ${name}"><strong>${safe(s.balance)}</strong>${homeIcon('plus')}</button>
    <button type="button" class="roster-meter" data-roster-sub="${id}" aria-label="Абонемент: ${name}"><span>${safe(s.subscription)}</span>${homeIcon('plus')}</button></div>
   <div class="roster-card-actions">${round(icons.bell,'disabled aria-label="Напоминания пока недоступны" title="Напоминания пока недоступны"')}${button('ДЗ','data-roster-homework="'+id+'" aria-label="Домашние задания: '+name+'"')}${round(homeIcon('arrow'),'data-roster-open="'+id+'" aria-label="Открыть карточку: '+name+'"')}</div>
   <div class="roster-extra"><button type="button" data-edit-student="${id}">Изменить</button><button type="button" data-report="${id}">Отчёт</button></div>
  </article>`;
 });
 const groupRows=groupPage.items.map(g=>{
   const id=safe(g.id),name=safe(g.title),members=g.members||[];
   const upcoming=(data.lessons||[]).filter(l=>l.groupClassId===g.id&&Date.parse(l.lessonAt)>=Date.now()).sort((a,b)=>Date.parse(a.lessonAt)-Date.parse(b.lessonAt))[0];
   const debt=members.some(m=>invoiceBalance(m.membershipId)>0);
   return `<article class="roster-group"><div class="roster-group-person"><span class="roster-group-avatars">${members.slice(0,2).map(m=>'<span class="roster-avatar">'+initials(m.studentName)+'</span>').join('')||'<span class="roster-avatar">Г</span>'}</span><div><button class="roster-name" type="button" data-roster-class="${id}">${name}</button><small>${members.length} участников</small></div></div><div class="roster-group-meta"><span>Ближайшее занятие: ${upcoming?safe(calendarDay(upcoming.lessonAt).split('-').reverse().join('.')+' '+calendarTime(upcoming.lessonAt)):'—'}</span>${debt?'<strong>Есть неоплаченные счета</strong>':''}</div><div class="roster-group-actions">${button('ДЗ','data-roster-class="'+id+'" data-roster-tab="homework"')}${round(icons.edit,'data-roster-class="'+id+'" data-roster-edit aria-label="Изменить группу: '+name+'"')}${round(icons.file,'data-roster-class="'+id+'" data-roster-tab="information" aria-label="Информация о группе: '+name+'"')}${round(icons.chevron,'data-roster-class="'+id+'" aria-label="Открыть группу: '+name+'"')}</div></article>`;
 });
 return {studentCards,studentPage,studentCount:archived?archivedClasses.length:students.length,groupCount:groups.length,students:(archived?'<p class="roster-archive-note">Архив учеников пока не доступен через API. Ниже архивные индивидуальные обучения.</p>'+studentPage.items.map(c=>`<article class="roster-group"><button class="roster-name" type="button" data-roster-class="${safe(c.id)}">${safe(c.title||c.studentName)}</button></article>`).join(''):cards.join('')||'<p class="roster-empty">Ученики не найдены.</p>')+collectionPager(studentPage),groups:(groupRows.join('')||'<p class="roster-empty">Групп нет.</p>')+collectionPager(groupPage)};
}
export function renderRoster(state,editForm){
 return `<div class="reference-roster">
  <div class="roster-tools"><label class="roster-search"><span class="roster-sr">Поиск учеников и групп</span><input id="studentSearch" type="search" value="${safe(state.studentSearch||'')}" placeholder="Поиск">${icons.search}</label><button type="button" class="roster-link roster-jump" data-roster-jump>Перейти к группам</button></div>
  ${!state.rosterHintHidden? `<section class="roster-promo"><div><h2>Помогите новым ученикам найти вас</h2><p>Создайте страницу в Social, чтобы ученики могли находить вас и сами<br class="roster-break"> записываться на занятия</p><div class="roster-promo-actions">${button('Создать страницу','disabled title="Social пока недоступен"')}${button('Скрыть подсказку','data-roster-hide-hint','link')}</div></div><div class="roster-promo-art" aria-hidden="true"><div class="roster-phone"><div class="roster-phone-camera"></div><small>Ваш профиль</small><span class="roster-phone-avatar">TAS</span><strong>Преподаватель<br>математики</strong><small>Индивидуальные занятия</small><span class="roster-phone-tag">Записаться</span><div class="roster-phone-preview"><span>∫</span><span>π</span><span>√</span></div></div><img src="${art}" alt=""></div></section>` : ''}
  <section class="roster-section"><header class="roster-heading"><h2>Ученики <span id="rosterStudentCount">0</span></h2></header><div id="studentRows" class="roster-student-grid"></div></section>
  <section class="roster-section roster-groups" id="rosterGroups" tabindex="-1"><header class="roster-heading"><h2>Группы <span id="rosterGroupCount">0</span></h2>${button('Создать класс','data-roster-add-group','solid')}</header><div id="rosterGroupRows" class="roster-group-list"></div></section>
  ${editForm}
 </div>`;
}
