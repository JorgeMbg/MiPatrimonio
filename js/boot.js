(() => {
  try {
    const raw = localStorage.getItem('mipatrimonio_v2_state');
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.settings && s.settings.theme === 'light') {
        document.documentElement.setAttribute('data-theme', 'light');
      }
    }
    if (localStorage.getItem('mp_v2_lock_enabled') === '1' && localStorage.getItem('mp_v2_pin_hash')) {
      document.documentElement.classList.add('is-app-locked');
    }
  } catch {}
})();
