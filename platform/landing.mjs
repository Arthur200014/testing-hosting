const motion = matchMedia('(prefers-reduced-motion: reduce)');
const lessonDetail = document.getElementById('lesson-detail');
const lessonButtons = document.querySelectorAll('.event');
let detailAnimation;

for (const button of lessonButtons) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    for (const lesson of lessonButtons) {
      lesson.setAttribute('aria-pressed', String(lesson === button));
    }
    lessonDetail.querySelector('strong').textContent = button.dataset.title;
    lessonDetail.querySelector('span').textContent = button.dataset.meta;
    detailAnimation?.cancel();
    if (!motion.matches) {
      detailAnimation = lessonDetail.animate(
        [{ opacity: 0.55, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 180, easing: 'ease-out' },
      );
    }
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

if ('IntersectionObserver' in window && !motion.matches) {
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      if (!motion.matches) target.classList.add('appear');
    }
  }, { threshold: 0.18 });

  for (const item of document.querySelectorAll('[data-reveal]')) observer.observe(item);
}
