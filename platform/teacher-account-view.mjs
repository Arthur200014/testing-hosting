const text=v=>String(v??'');
export function accountFormModel(kind,data={}){
 if(kind==='profile')return {kind,displayName:text(data.displayName),email:text(data.email)};
 if(kind==='reminders')return {kind,lessonReminders:Boolean(data.lessonReminders),overdueInvoiceReminders:Boolean(data.overdueInvoiceReminders)};
 if(kind==='payment')return {kind,recipient:text(data.paymentRecipient),bank:text(data.paymentBank),url:text(data.paymentUrl)};
 return {kind:'invite'};
}
export function renderAccountFields(m,safe){
 const cancel=(id)=>'<button class="secondary" type="button" data-cancel-account-form="'+id+'">Отменить</button>';
 if(m.kind==='profile')return '<label>Имя в кабинете<input name="displayName" value="'+safe(m.displayName)+'" maxlength="120" autocomplete="name" required></label><p><strong>Email для входа</strong><br><span>'+safe(m.email)+'</span></p><div class="row"><button class="primary" type="submit">Сохранить</button>'+cancel('teacherProfileForm')+'</div>';
 if(m.kind==='reminders')return '<div class="check-list"><label><input type="checkbox" name="lessonReminders" '+(m.lessonReminders?'checked':'')+'> Занятие начнётся в ближайший час</label><label><input type="checkbox" name="overdueInvoiceReminders" '+(m.overdueInvoiceReminders?'checked':'')+'> Есть просроченные счета</label></div><div class="row"><button type="submit" class="primary">Сохранить напоминания</button>'+cancel('teacherRemindersForm')+'</div>';
 if(m.kind==='payment')return '<label>Получатель<input name="recipient" maxlength="120" value="'+safe(m.recipient)+'" required></label><label>Банк получателя<input name="bank" maxlength="120" value="'+safe(m.bank)+'" required></label><label>Ссылка на оплату<input name="url" type="url" maxlength="500" value="'+safe(m.url)+'" required></label><div class="row"><button class="primary" type="submit">Сохранить реквизиты</button>'+cancel('teacherPaymentDetailsForm')+'</div>'+(m.url?'<div class="row"><button class="secondary" type="button" data-copy-payment-details>Скопировать сохранённые реквизиты</button><button class="secondary" type="button" data-clear-payment-details>Очистить реквизиты</button></div>':'');
 return '<label>Почта преподавателя<input name="email" type="email" maxlength="320" required></label><button type="submit" class="primary">Создать код</button>';
}
export function accountRowsModel(kind,rows,{roleLabel,date}){
 return {kind,empty:kind==='members'?'Участников пока нет.':'Действующих приглашений нет.',rows:(rows||[]).map(x=>({id:text(x.id),email:text(x.email),caption:kind==='members'?text(roleLabel(x.role))+' · '+(x.isActive?'Доступ открыт':'Доступ закрыт'):'До '+date(x.expiresAt),action:kind==='members'?(x.isActive&&x.role==='teacher'?'Закрыть доступ':''):'Отменить приглашение'}))};
}
export function renderAccountRows(m,safe){
 return m.rows.length?'<div class="list">'+m.rows.map(x=>'<div class="item"><div><strong>'+safe(x.email)+'</strong><small>'+safe(x.caption)+'</small></div>'+(x.action?'<button type="button" class="secondary" '+(m.kind==='members'?'data-revoke-workspace-member':'data-revoke-teacher-invitation')+'="'+safe(x.id)+'">'+safe(x.action)+'</button>':'')+'</div>').join('')+'</div>':'<div class="empty">'+safe(m.empty)+'</div>';
}
