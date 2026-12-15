(() => {
  try {
    if (localStorage.getItem('mp_v2_lock_enabled') === '1' && localStorage.getItem('mp_v2_pin_hash')) {
      document.documentElement.classList.add('is-app-locked');
    }
  } catch {}
  try {
    let theme = localStorage.getItem('mp_v2_theme');
    if (!theme) {
      const raw = localStorage.getItem('mipatrimonio_v2_state');
      if (raw) {
        const s = JSON.parse(raw);
        theme = s?.settings?.theme || '';
      }
    }
    if (theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    }
  } catch {}
})();
