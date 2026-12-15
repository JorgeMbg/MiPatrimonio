(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const currencyFmt = new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: 'always'
  });

  const unitFmt = new Intl.NumberFormat('es-ES', {
    style: 'decimal',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
    useGrouping: 'always'
  });

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getTodayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateES(isoStr) {
    if (!isoStr) return '';
    const parts = String(isoStr).split('-');
    if (parts.length !== 3) return isoStr;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatDateShort(isoStr) {
    if (!isoStr) return '';
    const parts = String(isoStr).split('-');
    if (parts.length !== 3) return isoStr;
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
    return `${parts[2]} ${months[mIdx]}`;
  }

  function formatMonthYearShort(isoStr) {
    if (!isoStr) return '';
    const parts = String(isoStr).split('-');
    if (parts.length !== 3) return isoStr;
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
    return `${months[mIdx]} ${parts[0]}`;
  }

  function formatTae(rate) {
    const num = Number(rate);
    if (!Number.isFinite(num)) return '';
    const rounded = Math.round(num * 100) / 100;
    const str = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
    return `${str}% TAE`;
  }

  function formatCurrency(value, discreet = false) {
    if (discreet) return '******';
    const num = Number(value) || 0;
    return currencyFmt.format(num);
  }

  function formatSignedCurrency(value, discreet = false) {
    if (discreet) return '******';
    const num = Number(value) || 0;
    const sign = num > 0 ? '+' : '';
    return `${sign}${currencyFmt.format(num)}`;
  }

  function formatUnitPrice(value, discreet = false) {
    if (discreet) return '****';
    const num = Number(value) || 0;
    return `${unitFmt.format(num)} €`;
  }

  function formatSignedPercent(value) {
    const num = Number(value) || 0;
    const sign = num > 0 ? '+' : '';
    return `${sign}${num.toFixed(1).replace('.', ',')}%`;
  }

  function formatPercent(value) {
    const num = Number(value) || 0;
    return `${num.toFixed(1).replace('.', ',')}%`;
  }

  const CATEGORIES = {
    cuentas: {
      key: 'cuentas',
      title: 'Cuentas Bancarias',
      short: 'Cuentas',
      isLiability: false,
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M3 10h18"/><path d="M5 6l7-3 7 3"/><path d="M4 10v11"/><path d="M20 10v11"/><path d="M8 14v3"/><path d="M12 14v3"/><path d="M16 14v3"/></svg>`
    },
    inversiones: {
      key: 'inversiones',
      title: 'Inversiones y Bolsa',
      short: 'Inversiones',
      isLiability: false,
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`
    },
    otros: {
      key: 'otros',
      title: 'Otros Activos',
      short: 'Otros',
      isLiability: false,
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`
    },
    vivienda: {
      key: 'vivienda',
      title: 'Vivienda',
      short: 'Vivienda',
      isLiability: false,
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>`
    },
    pasivos: {
      key: 'pasivos',
      title: 'Deudas y Préstamos',
      short: 'Deudas',
      isLiability: true,
      iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`
    }
  };

  const TAG_PRESETS = {
    cuentas: ['Cuenta corriente', 'Cuenta remunerada', 'Cuenta ahorro', 'Depósito', 'Efectivo'],
    inversiones: ['ETF', 'Plan de inversión', 'Fondo indexado', 'Acciones', 'Criptomoneda', 'Oro', 'Materias primas', 'Renta fija', 'Plan de pensiones'],
    otros: ['Criptomoneda', 'CS2', 'Crowdfunding', 'Vehículo', 'Colección', 'Otro activo'],
    vivienda: ['Vivienda habitual', 'Segunda residencia', 'Inversión / Alquiler', 'Garaje / Trastero', 'Terreno'],
    pasivos: ['Hipoteca', 'Préstamo', 'Tarjeta de crédito', 'Amigo / Familiar', 'Fianza', 'Impuestos', 'Deuda']
  };

  const CRYPTO_SUBSTRINGS = ['cripto', 'crypto', 'bitcoin', 'ethereum', 'solana', 'tether', 'cardano', 'ripple', 'dogecoin', 'chainlink', 'polkadot', 'avalanche', 'binance', 'coinbase', 'kraken', 'bit2me', 'kucoin', 'bybit', 'ledger', 'trezor', 'metamask', 'phantom'];
  const CRYPTO_WORDS = ['btc', 'eth', 'sol', 'usdc', 'usdt', 'ada', 'xrp', 'bnb', 'doge', 'avax', 'link', 'dot', 'ton', 'sui', 'wallet'];

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function normalizeTicker(str) {
    return String(str || '')
      .trim()
      .replace(/^\$+/, '')
      .toUpperCase()
      .replace(/[^A-Z0-9.-]/g, '')
      .slice(0, 12);
  }

  function hasAny(text, keywords) {
    return keywords.some((kw) => text.includes(kw));
  }

  function hasWord(text, words) {
    return words.some((w) => {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(text);
    });
  }

  function isCryptoText(text) {
    return hasAny(text, CRYPTO_SUBSTRINGS) || hasWord(text, CRYPTO_WORDS);
  }

  function detectItemTag(name, category, customTags = [], direction = 'pagar', ticker = '') {
    const cleanTicker = normalizeTicker(ticker);
    const text = normalizeText(`${name || ''} ${cleanTicker}`).trim();

    // Priorizar etiquetas personalizadas del usuario si el nombre las menciona
    if (text && Array.isArray(customTags) && customTags.length > 0) {
      const matchedCustom = customTags.find((tag) => {
        const normTag = normalizeText(tag).trim();
        return normTag.length >= 2 && text.includes(normTag);
      });
      if (matchedCustom) return matchedCustom;
    }

    if (category === 'cuentas') {
      if (hasAny(text, ['efectivo', 'cartera', 'metalico', 'cash'])) return 'Efectivo';
      if (hasAny(text, ['deposito', 'plazo fijo'])) return 'Depósito';
      if (hasAny(text, ['remunerada', 'trade republic'])) return 'Cuenta remunerada';
      if (hasAny(text, ['ahorro', 'hucha', 'emergencia'])) return 'Cuenta ahorro';
      return 'Cuenta corriente';
    }

    if (category === 'inversiones') {
      if (hasAny(text, ['pension', 'jubilacion'])) return 'Plan de pensiones';
      if (isCryptoText(text)) return 'Criptomoneda';
      if (hasWord(text, ['oro', 'gold', 'xau', 'sgld', '4gld', 'igln', 'phau', 'gld']) || hasAny(text, ['lingote', 'physical gold', 'oro fisico'])) return 'Oro';
      if (hasWord(text, ['plata', 'silver', 'xag', 'oil', 'brent', 'wti', 'cobre', 'copper', 'platino', 'platinum', 'paladio', 'uranio', 'litio', 'trigo', 'cafe']) || hasAny(text, ['petroleo', 'crudo', 'gas natural', 'materias primas', 'materia prima', 'commodit'])) return 'Materias primas';
      if (hasAny(text, ['monetario', 'bono', 'letra', 'tesoro', 'renta fija'])) return 'Renta fija';
      if (hasAny(text, ['etf', 'ishares', 'spdr', 'xtrackers', 'invesco', 'vwce', 'iwda', 'vuaa', 'cspx', 'qqq', 'eqqq'])) return 'ETF';
      if (hasAny(text, ['plan de inversion', 'plan inversion']) || /^plan\b/.test(text)) return 'Plan de inversión';
      if (hasAny(text, ['fondo', 'indexa'])) return 'Fondo indexado';
      // Prioridad ETF para índices y gestoras compartidas (Nasdaq, S&P 500, MSCI World, etc.)
      if (hasAny(text, ['nasdaq', 'sp500', 's&p', 'sp 500', 'msci', 'world', 'all-world', 'all world', 'vanguard', 'fidelity', 'amundi', 'stoxx', 'eurostoxx', 'emergentes', 'index', 'core'])) return 'ETF';
      return 'Acciones';
    }

    if (category === 'otros') {
      if (hasWord(text, ['cs2', 'csgo', 'awp', 'ak47', 'm4a1', 'm4a4', 'knife', 'gloves', 'skin', 'skins']) || hasAny(text, ['cs:go', 'counter strike', 'counter-strike', 'ak-47', 'cuchillo', 'guantes', 'karambit', 'butterfly', 'doppler', 'csfloat', 'skinport', 'buff163', 'steam'])) return 'CS2';
      if (isCryptoText(text)) return 'Criptomoneda';
      if (hasWord(text, ['p2p', 'sego']) || hasAny(text, ['crowdfunding', 'crowdlending', 'urbanitae', 'wecity', 'civislend', 'mintos', 'housers', 'stockcrowd', 'estateguru', 'peerberry', 'robocash', 'fellow funder', 'startupxplore'])) return 'Crowdfunding';
      if (hasAny(text, ['coche', 'moto', 'furgoneta', 'vehiculo', 'bici', 'patinete'])) return 'Vehículo';
      if (hasAny(text, ['coleccion', 'arte', 'carta', 'pokemon', 'magic', 'lego', 'reloj', 'rolex', 'omega', 'joya', 'zapatilla', 'sneaker', 'figura'])) return 'Colección';
      return 'Otro activo';
    }

    if (category === 'vivienda') {
      if (hasAny(text, ['garaje', 'plaza', 'parking', 'trastero'])) return 'Garaje / Trastero';
      if (hasAny(text, ['terreno', 'parcela', 'finca', 'solar'])) return 'Terreno';
      if (hasAny(text, ['alquiler', 'inversion', 'rentabilidad', 'local'])) return 'Inversión / Alquiler';
      if (hasAny(text, ['segunda', 'playa', 'pueblo', 'vacacion', 'chalet'])) return 'Segunda residencia';
      return 'Vivienda habitual';
    }

    if (category === 'pasivos') {
      if (hasAny(text, ['hipoteca'])) return 'Hipoteca';
      if (hasAny(text, ['tarjeta', 'visa', 'mastercard', 'amex'])) return 'Tarjeta de crédito';
      if (hasAny(text, ['fianza', 'deposito', 'devolucion'])) return 'Fianza';
      if (hasAny(text, ['amigo', 'familiar', 'hermano', 'hermana', 'padre', 'madre', 'pareja'])) return 'Amigo / Familiar';
      if (hasAny(text, ['prestamo', 'financiacion', 'coche', 'personal'])) return 'Préstamo';
      if (hasAny(text, ['hacienda', 'impuesto', 'irpf', 'iva'])) return 'Impuestos';
      return direction === 'cobrar' ? 'Préstamo' : 'Deuda';
    }

    return 'Activo';
  }

  function getItemTagLabel(item, customTags = []) {
    return (item.tag && String(item.tag).trim())
      ? String(item.tag).trim()
      : detectItemTag(item.name, item.category, customTags, item.direction || 'pagar', item.ticker || '');
  }

  function getItemSubtitle(item, discreet = false, customTags = []) {
    let label = getItemTagLabel(item, customTags);

    if (item.category === 'inversiones' && item.shares > 0 && item.unitPrice > 0) {
      const sharesDisplay = discreet ? '**' : Number(item.shares);
      label += ` · ${sharesDisplay} ud × ${formatUnitPrice(item.unitPrice, discreet)}`;
    }

    const dateText = item.date ? formatDateES(item.date) : '';
    return dateText ? `${label} • ${dateText}` : label;
  }

  MP.utils = {
    escapeHtml,
    normalizeText,
    normalizeTicker,
    getTodayISO,
    formatDateES,
    formatDateShort,
    formatMonthYearShort,
    formatTae,
    formatCurrency,
    formatSignedCurrency,
    formatUnitPrice,
    formatSignedPercent,
    formatPercent,
    CATEGORIES,
    TAG_PRESETS,
    detectItemTag,
    getItemTagLabel,
    getItemSubtitle
  };
})();
