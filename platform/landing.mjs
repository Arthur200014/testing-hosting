import { createUiMotion } from './ui-motion.mjs';
const motion = createUiMotion();
const lessonDetail = document.getElementById('lesson-detail');
const lessonButtons = document.querySelectorAll('.event');

for (const button of lessonButtons) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    for (const lesson of lessonButtons) {
      lesson.setAttribute('aria-pressed', String(lesson === button));
    }
    lessonDetail.querySelector('strong').textContent = button.dataset.title;
    lessonDetail.querySelector('span').textContent = button.dataset.meta;
    motion.section(lessonDetail,10);
  });
}

const heightButton = document.getElementById('height-toggle');
const geometry = document.getElementById('geometry');
heightButton.hidden = false;
heightButton.addEventListener('click', () => {
  const active = heightButton.getAttribute('aria-pressed') !== 'true';
  heightButton.setAttribute('aria-pressed', String(active));
  heightButton.textContent = active ? 'Скрыть высоту' : 'Показать высоту';
  geometry.classList.toggle('show-height', active);
  geometry.setAttribute('aria-label', active ? 'Треугольник ABC. AD — высота к стороне BC.' : 'Треугольник ABC');
});

if ('IntersectionObserver' in window && !motion.reduced) {
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      if (!motion.reduced) target.classList.add('appear');
    }
  }, { threshold: 0.18 });

  for (const item of document.querySelectorAll('[data-reveal]')) observer.observe(item);
}

// Native details keeps keyboard, focus and content semantics. Pointer opening
// gets one short acknowledgement; closing remains immediately available.
for (const disclosure of document.querySelectorAll('.question-list details')) {
  const panel = disclosure.querySelector('p');
  disclosure.addEventListener('toggle', () => {
    if (disclosure.open) motion.section(panel,10);
    else motion.cancel(panel);
  });
}
