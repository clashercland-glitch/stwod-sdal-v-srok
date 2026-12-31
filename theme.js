(() => {
  const root = document.documentElement;
  const key = 'sdal-theme';
  try {
    if (localStorage.getItem(key) === 'light') root.dataset.theme = 'light';
  } catch {}
  document.addEventListener('DOMContentLoaded', () => {
    const header = document.querySelector('header');
    if (!header) return;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'theme-toggle';
    toggle.setAttribute('aria-label', 'Светлая тема');
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    toggle.append(icon);
    function update() {
      const light = root.dataset.theme === 'light';
      toggle.setAttribute('aria-pressed', String(light));
      toggle.title = light ? 'Включить тёмную тему' : 'Включить светлую тему';
      icon.textContent = light ? '☾' : '☀';
    }
    toggle.addEventListener('click', () => {
      if (root.dataset.theme === 'light') delete root.dataset.theme;
      else root.dataset.theme = 'light';
      try { localStorage.setItem(key, root.dataset.theme || 'dark'); } catch {}
      update();
    });
    (header.querySelector('.header-account, .orders-header-actions') || header).append(toggle);
    update();
  });
})();
