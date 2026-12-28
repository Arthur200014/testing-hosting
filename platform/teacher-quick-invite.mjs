// A link is a one-time display, not part of the class model, URL query or browser storage.
export function createQuickInvite({ api, state, motion, approveWrite, changed }) {
  const $ = id => document.getElementById(id);
  const dialog = $('quickInviteDialog');
  const url = $('quickInviteUrl');
  const copy = $('quickInviteCopy');
  const replace = $('quickInviteReplace');
  const status = $('quickInviteStatus');
  const revoke = $('quickInviteRevoke');
  const programField = $('quickInviteProgramField');
  const program = $('quickInviteProgram');
  let active = null;
  let writing = false;

  function note(text, error = false) {
    status.textContent = text;
    status.classList.toggle('is-error', error);
  }
  function dispose() {
    active = null;
    url.value = '';
    programField.hidden = program.disabled = true;
    program.replaceChildren();
    $('quickInviteClass').textContent = $('quickInviteHint').textContent = '';
    motion.cancel(dialog);
  }
  function close() {
    dialog.close();
    dispose();
  }
  $('quickInviteClose').addEventListener('click', close);
  dialog.addEventListener('close', () => { if (!dialog.open) dispose(); });
  dialog.addEventListener('cancel', dispose);
  url.addEventListener('click', () => url.select());
  copy.addEventListener('click', async () => {
    const current = active;
    if (!current || !url.value) return;
    if (Date.parse(current.expiresAt) <= Date.now()) {
      url.value = '';
      url.hidden = copy.hidden = true;
      note('Срок ссылки истёк. Закройте окно и создайте новую.', true);
      $('quickInviteClose').focus();
      return;
    }
    try {
      await navigator.clipboard.writeText(url.value);
      if (current === active) note('Ссылка скопирована. Отправьте её ученику.');
    } catch {
      if (current !== active) return;
      url.focus();
      url.select();
      note('Выделили ссылку. Скопируйте её вручную.', true);
    }
  });

  async function chooseProgram(current) {
    note('Загружаем программы…');
    try {
      const programs = await api('teacher/programs');
      if (current !== active || !dialog.open) return;
      if (!programs.length) {
        note('Нет активной программы для новых учеников. Сначала добавьте программу.', true);
        return;
      }
      const placeholder = new Option('Выберите программу', '', true, true);
      placeholder.disabled = true;
      program.replaceChildren(placeholder, ...programs.map(row => new Option(row.displayName, row.id)));
      programField.hidden = program.disabled = false;
      program.dispatchEvent(new Event('change', {bubbles:true}));
      replace.textContent = 'Создать ссылку';
      replace.hidden = false;
      note(current.root==='groups'?'Программа определит занятия и задания новых учеников группы.':'Программа определит занятия и задания ученика.');
      (programField.querySelector('[role=combobox]') || program).focus();
    } catch {
      if (active === current) note('Не удалось загрузить программы. Откройте приглашение снова.', true);
    }
  }

  async function issue() {
    const current = active;
    if (writing || !current || current.generation !== state.generation || state.restrictedPilot) return;
    const { id, root, revision, membershipId } = current;
    if (!programField.hidden && !program.value) {
      note('Выберите программу обучения.', true);
      (programField.querySelector('[role=combobox]') || program).focus();
      return;
    }
    const programId = programField.hidden ? null : program.value;
    programField.hidden = program.disabled = true;
    writing = true;
    revoke.hidden = replace.hidden = true;
    note('Создаём ссылку…');
    try {
      const result = await api('teacher/' + root + '/' + encodeURIComponent(id) + '/invitation',
        { method: 'POST', body: { expectedRevision: revision, quickLink: true,
          ...(programId ? {programId} : {}), ...(membershipId ? {membershipId} : {}) } });
      if (state.generation !== current.generation) return;
      if (!membershipId) changed(root, id, revision, result);
      if (current !== active || !dialog.open) return;
      if (!/^[a-f0-9]{64}$/i.test(result.code) || !Number.isFinite(Date.parse(result.expiresAt))) {
        note('Ответ сервера неполный. Обновите класс и создайте новую ссылку.', true);
        return;
      }
      const link = new URL('./student.html', location.href);
      link.hash = 'invite=' + result.code;
      current.expiresAt = result.expiresAt;
      url.value = link.href;
      url.hidden = copy.hidden = false;
      revoke.hidden = !membershipId;
      const until = new Date(result.expiresAt).toLocaleString('ru-RU', {dateStyle:'long', timeStyle:'short'});
      $('quickInviteValidity').textContent = 'Действует до ' + until + '. Повторно посмотреть ссылку после закрытия нельзя.';
      note('');
      copy.focus({preventScroll:true});
    } catch (error) {
      if (current !== active || !dialog.open) return;
      if (error.status === 409 && error.reason === 'program_required') {
        await chooseProgram(current);
        return;
      }
      note(error.status === 409 ? 'Класс изменился. Обновите данные и откройте приглашение снова.'
        : 'Не удалось создать ссылку. Проверьте соединение и обновите данные класса.', true);
    } finally { writing = false; }
  }
  replace.addEventListener('click', issue);

  revoke.addEventListener('click', async () => {
    const current = active;
    if (writing || !current?.membershipId || current.generation !== state.generation || state.restrictedPilot) return;
    if (!await approveWrite(revoke,'Отозвать личную ссылку?','Общая ссылка группы останется прежней.','Отозвать') ||
        writing || current !== active || !dialog.open || current.generation !== state.generation || state.restrictedPilot) return;
    writing = true;
    revoke.disabled = copy.disabled = replace.disabled = true;
    try {
      await api('teacher/groups/' + encodeURIComponent(current.id) + '/invitation/revoke',
        {method:'POST', body:{expectedRevision:current.revision, quickLink:true, membershipId:current.membershipId}});
      if (current !== active || !dialog.open) return;
      url.value = $('quickInviteValidity').textContent = '';
      url.hidden = copy.hidden = revoke.hidden = true;
      replace.hidden = false;
      replace.textContent = 'Создать личную ссылку';
      note('Личная ссылка отозвана.');
    } catch (e) {
      if (current === active) note(e.status === 404 ? 'Нет активной личной ссылки.' :
        'Не удалось отозвать ссылку. Обновите класс и повторите попытку.', true);
    } finally {
      writing = false;
      revoke.disabled = copy.disabled = replace.disabled = false;
      if (current === active && !replace.hidden) replace.focus();
    }
  });

  function open(item, member) {
    if (!item?.persistent || item.isArchived || state.restrictedPilot || dialog.open) return;
    const group = item.kind === 'group';
    active = {id:item.id, membershipId:member?.membershipId, root: group ? 'groups' : 'classes', revision:item.revision, generation:state.generation};
    $('quickInviteClass').textContent = member ? member.studentName + ' · ' + item.title : item.title;
    $('quickInviteHint').textContent = member
      ? 'Отправьте личную ссылку только этому ученику. Его занятия и результаты сохранятся.'
      : group
      ? 'Эта ссылка для новых учеников. Для тех, кто уже в группе, нажмите «Пригласить» рядом с именем. ' + (item.autoApproveInvites ? 'После входа они сразу попадут в класс.' : 'Вам нужно будет подтвердить каждую заявку.')
      : 'Отправьте ссылку только ученику этого класса. По ней он сможет зарегистрироваться и получить доступ к занятиям.';
    $('quickInviteValidity').textContent = '';
    url.value = '';
    revoke.hidden = url.hidden = copy.hidden = replace.hidden = true;
    programField.hidden = program.disabled = true;
    replace.textContent = 'Создать новую ссылку';
    note('');
    dialog.showModal();
    motion.enter(dialog,'drawer');
    if (writing) {
      note('Предыдущая ссылка ещё создаётся. Откройте приглашение снова через несколько секунд.');
    } else if (member) {
      note('Новая личная ссылка заменит прежнюю только у этого ученика.');
      revoke.hidden = replace.hidden = false;
      replace.textContent = 'Создать личную ссылку';
      replace.focus();
    } else if (item.invitationStatus === 'pending' && Date.parse(item.invitationExpiresAt) > Date.now()) {
      note('Приглашение уже действует. Если создать новую ссылку, прежнее приглашение перестанет работать.');
      replace.hidden = false;
      replace.focus();
    } else if(!group&&!item.studentMembershipId){
      void chooseProgram(active);
    } else {
      void issue();
    }
  }
  return {open, close};
}
