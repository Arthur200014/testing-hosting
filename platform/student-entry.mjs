// The link is used exactly here: no storage, no account lookup by name, no automatic joining.
export function createStudentEntry({api, browserSession, hold, enter, signOut, reset}) {
  const $ = id => document.getElementById(id);
  const preview = $('invitePreview'), login = $('login'), form = $('inviteAuth');
  const loginInput = $('inviteLogin'), name = $('inviteName'), password = $('invitePassword');
  const account = $('inviteAccount'), accept = $('inviteAccept'), error = $('inviteError');
  const notice = $('inviteStatus'), title = $('inviteTitle'), hint = $('inviteHint');
  let code = '', info = null, session = null, mode = 'login', busy = false, version = 0;
  let joined = null;

  function lock(value) {
    busy = value;
    for (const button of document.querySelectorAll('#login button, #invitePreview button')) button.disabled = value;
    for (const input of document.querySelectorAll('#login input')) input.readOnly = value;
    form.setAttribute('aria-busy', String(value));
  }

  function showError(text, target) {
    const node = preview.hidden ? error : notice;
    node.hidden = false;
    node.classList.add('is-error');
    node.textContent = text;
    if (target) target.setAttribute('aria-invalid', 'true');
    (target || node).focus();
  }

  function clearError() {
    error.hidden = true;
    error.textContent = notice.textContent = '';
    notice.classList.remove('is-error');
    form.querySelectorAll('[aria-invalid]').forEach(field => field.removeAttribute('aria-invalid'));
  }

  function reveal(visible) {
    password.type = visible ? 'text' : 'password';
    $('inviteReveal').setAttribute('aria-pressed',String(visible));
    $('inviteEyeSlash').style.display = visible ? '' : 'none';
  }
  $('inviteReveal').addEventListener('click', () => reveal(password.type === 'password'));

  function auth(next, focus = true) {
    mode = next;
    clearError();
    reveal(false);
    password.value = '';
    const register = mode === 'register';
    preview.hidden = true;
    login.hidden = false;
    $('entryTitle').textContent = register ? 'Регистрация ученика' : 'Вход ученика';
    $('inviteContext').textContent = info ? info.title : 'Впервые здесь? Откройте ссылку от преподавателя, чтобы зарегистрироваться.';
    const needsName = register && info.kind === 'group' && !info.personal;
    $('inviteNameField').hidden = name.disabled = !needsName;
    name.required = needsName;
    $('inviteLoginTip').hidden = $('invitePasswordTip').hidden = !register;
    if (register) {
      loginInput.setAttribute('aria-describedby', 'inviteLoginTip');
      password.setAttribute('aria-describedby', 'invitePasswordTip');
    } else {
      loginInput.removeAttribute('aria-describedby');
      password.removeAttribute('aria-describedby');
    }
    password.autocomplete = register ? 'new-password' : 'current-password';
    $('inviteSubmit').textContent = register ? 'Зарегистрироваться' : 'Войти';
    $('inviteSwitch').hidden = !info?.canRegister;
    $('inviteSwitch').textContent = register ? 'У меня уже есть аккаунт' : 'Создать аккаунт';
    $('inviteBack').hidden = !info;
    $('representativeLink').hidden = !!info;
    if (focus) (needsName ? name : loginInput).focus();
  }

  function showPreview() {
    clearError();
    login.hidden = true;
    preview.hidden = false;
    password.value = '';
    const group = info.kind === 'group';
    const teacher = info.teacherDisplayName?.trim();
    $('inviteTeacherLine').hidden = !teacher;
    $('inviteTeacher').textContent = teacher || '';
    $('inviteInitials').textContent = teacher?.split(/\s+/).slice(0,2).map(s => s[0]).join('').toUpperCase() || '';
    $('inviteKind').textContent = group ? 'Приглашение в группу' : 'Приглашение на занятия';
    title.textContent = info.title;
    hint.textContent = group && info.full
      ? 'В группе нет свободных мест. Если вы уже в списке, войдите в свой аккаунт. В остальных случаях обратитесь к преподавателю.'
      : group && !info.personal && !info.autoApprove
      ? 'После входа преподаватель получит вашу заявку. Класс откроется после подтверждения.'
      : session ? 'Примите приглашение, чтобы перейти к занятиям.'
      : info.canRegister ? 'Примите приглашение, затем создайте аккаунт или войдите в свой.'
      : 'Примите приглашение и войдите в свой аккаунт ученика.';
    account.hidden = $('inviteChange').hidden = !session;
    account.textContent = session ? 'Вы вошли как ' + (session.student?.displayName || 'ученик') : '';
    accept.hidden = false;
    $('inviteRetry').hidden = $('inviteExit').hidden = true;
    title.focus();
  }

  function unavailable(retry) {
    login.hidden = true;
    preview.hidden = false;
    accept.hidden = account.hidden = $('inviteChange').hidden = $('inviteTeacherLine').hidden = true;
    $('inviteExit').hidden = false;
    $('inviteRetry').hidden = !retry;
    title.textContent = retry ? 'Не удалось открыть приглашение' : 'Приглашение недоступно';
    hint.textContent = retry ? 'Проверьте соединение и попробуйте снова.' : 'Ссылка уже использована, отозвана или устарела. Попросите преподавателя прислать новую.';
    if (!retry) { code = ''; info = null; }
    password.value = '';
    title.focus();
  }

  async function load() {
    if (busy) return;
    if (!code) { unavailable(false); return; }
    const before = version;
    lock(true);
    clearError();
    $('inviteRetry').hidden = true;
    title.textContent = 'Открываем приглашение…';
    hint.textContent = '';
    try {
      const [data, restored] = await Promise.all([
        api('student-invitations/preview', {code}, false),
        browserSession.restore()
      ]);
      if (before !== version) return;
      if (!data?.kind || !data.title) throw new Error();
      info = data;
      if (restored) { session = restored; hold(session); }
      showPreview();
    } catch (e) {
      if (before === version) unavailable(e.status !== 404 && e.status !== 400);
    } finally { if (before === version) lock(false); }
  }

  function openLink(hash) {
    code = /^#invite=([a-f0-9]{64})$/i.exec(hash)?.[1] || '';
    history.replaceState(null, '', location.pathname);
    $('sessionStartup').hidden = login.hidden = true;
    preview.hidden = false;
    return load();
  }

  function clear() {
    ++version;
    lock(false);
    preview.hidden = login.hidden = true;
    code = '';
    session = info = joined = null;
    form.reset();
    $('joinedClass').hidden = true;
    $('joinedClassTitle').textContent = $('joinedClassStatus').textContent = '';
    $('inviteTeacher').textContent = $('inviteInitials').textContent = account.textContent = '';
    title.textContent = $('inviteContext').textContent = '';
    $('joinedBoard').hidden = true;
    $('joinedBoard').removeAttribute('data-open-class-board');
  }

  function updateClass(boards) {
    if (!joined) return;
    const key = joined.kind + '/' + joined.classId;
    const current = boards.get(key);
    $('joinedBoard').hidden = !current;
    if (!current) return;
    if (joined.status === 'pending') {
      joined.status = 'approved';
      $('joinedClassStatus').textContent = 'Преподаватель подтвердил вашу заявку.';
    }
    $('joinedClassTitle').textContent = current.title;
    $('joinedBoard').dataset.openClassBoard = key;
  }

  async function complete(result) {
    const pupil = session, classInfo = info;
    clear();
    if (result) {
      joined = result;
      $('joinedClassTitle').textContent = classInfo.title;
      $('joinedClassStatus').textContent = result.status === 'pending' ?
        'Заявка отправлена. Преподаватель должен подтвердить ваше участие.' :
        'Приглашение принято. Вы в классе!';
      $('joinedClass').hidden = false;
    }
    await enter(pupil, true);
  }

  async function submit(action) {
    if (busy) return;
    const before = version;
    lock(true);
    clearError();
    let target, problem;
    try {
      if (action === 'register') {
        const reply = await api('student-invitations/register', {code,
          ...(info.kind === 'group' && !info.personal ? {displayName:name.value.trim()} : {}),
          login:loginInput.value.trim(), password:password.value, persistent:browserSession.enabled}, false);
        if (before !== version) return;
        session = reply.session;
        return await complete({kind:reply.kind, classId:reply.classId, status:reply.status});
      }
      if (!session) {
        const existing = await api('student-sessions/login', {
          login:loginInput.value.trim(), password:password.value, persistent:browserSession.enabled
        }, false);
        if (before !== version) return;
        session = existing;
        password.value = '';
        if (!info) return await complete();
        hold(session);
      }
      const result = await api('student-invitations/accept', {code});
      if (before === version) await complete(result);
    } catch (e) {
      if (before !== version) return;
      if (e.status === 404 && info) { unavailable(false); return; }
      if (session) {
        if (e.status === 401) { reset(); session = null; auth('login', false); }
        else showPreview();
      }
      if (e.reason === 'login_taken') {
        problem = 'Этот логин уже занят. Выберите другой или войдите в свой аккаунт.';
        target = loginInput;
      } else if (e.reason === 'sign_in_required') {
        info.canRegister = false;
        auth('login', false);
        problem = 'Аккаунт уже создан. Войдите с логином и паролем.';
        target = loginInput;
      } else if (e.reason === 'wrong_account') problem = 'Это приглашение для другого ученика. Смените аккаунт.';
      else if (e.reason === 'group_full') problem = 'В группе больше нет мест. Обратитесь к преподавателю.';
      else if (e.status === 401) problem = action === 'accept' ? 'Сессия истекла. Войдите ещё раз.' : 'Неверный логин или пароль.';
      else if (e.status === 429) problem = 'Слишком много попыток. Попробуйте позже.';
      else if (e.status === 400) problem = 'Проверьте данные формы.';
      else if (e.status === 409) problem = 'Приглашение изменилось. Откройте ссылку заново.';
      else problem = 'Не удалось завершить действие. Проверьте соединение и попробуйте снова.';
    } finally {
      if (before === version) {
        lock(false);
        if (problem) showError(problem, target);
      }
    }
  }

  accept.addEventListener('click', () => {
    if (session) void submit('accept');
    else auth(info.canRegister ? 'register' : 'login');
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (mode === 'register') {
      if (!name.disabled && !name.value.trim()) return showError('Укажите имя ученика.', name);
      if (!/^[a-z0-9][a-z0-9._-]{2,63}$/i.test(loginInput.value.trim()))
        return showError('Проверьте логин. Используйте латинские буквы и цифры, от 3 до 64 символов.', loginInput);
      if (password.value.length < 12) return showError('Пароль должен содержать не менее 12 символов.', password);
    }
    void submit(mode);
  });
  $('inviteSwitch').addEventListener('click', () => auth(mode === 'register' ? 'login' : 'register'));
  $('inviteBack').addEventListener('click', showPreview);
  $('inviteRetry').addEventListener('click', load);
  $('inviteChange').addEventListener('click', async () => {
    if (busy) return;
    const before = version;
    lock(true);
    try {
      await signOut();
      if (before !== version) return;
      reset();
      session = null;
      form.reset();
      showPreview();
    } catch { if (before === version) showError('Не удалось выйти. Попробуйте ещё раз.'); }
    finally { if (before === version) lock(false); }
  });

  function signedOut() {
    clear();
    auth('login');
  }
  reveal(false);
  return {openLink, updateClass, signedOut};
}
