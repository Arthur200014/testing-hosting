const screens = {
  home:['Главная','Всё важное для вашего учебного дня.','violet'],
  overview:['Мои классы','Собираем пространство для занятий.','violet'],
  students:['Ученики','Открываем список ваших учеников.','blue'],
  lessons:['Расписание','Готовим календарь занятий.','mint'],
  boards:['Доски','Готовим пространство для идей.','blue'],
  homework:['Домашние задания','Открываем работы и задания.','rose'],
  library:['Библиотека','Готовим ваши учебные материалы.','amber'],
  results:['Результаты','Открываем историю успехов.','violet'],
  report:['Аналитика и финансы','Готовим сводку по занятиям.','mint'],
  invoices:['Пэй','Открываем счета и оплаты.','mint'],
  subscriptions:['Абонементы','Готовим абонементы.','mint'],
  profile:['Профиль','Открываем ваш кабинет.','violet'],
  workspaceAccess:['Доступ','Открываем настройки доступа.','violet'],
  student:['Мои задания','Готовим ваш учебный день.','violet']
};
export function renderTasLoading(view) {
  if(!Object.hasOwn(screens,view))view='home';
  const [title,copy,tone]=screens[view];
  return '<section class="tas-loading-scene" data-tas-loading-view="'+view+'" data-tone="'+tone+'" role="status" aria-live="polite"><div class="tas-loading-emblem" aria-hidden="true"><span class="tas-load-orbit"></span><b>T</b><i></i></div><h2>Открываем «'+title+'»'</h2><p>'+copy+'</p></section>';
}
export function showTasLoading(container,view) {
  if(container.querySelector('.tas-loading-scene')?.dataset.tasLoadingView===view)return;
  container.innerHTML=renderTasLoading(view);
}
export function setTasBusy(container,busy) {
  container.setAttribute('aria-busy',String(Boolean(busy)));
  container.toggleAttribute('data-tas-busy',Boolean(busy));
}
