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

  const smallUnitFmt = new Intl.NumberFormat('es-ES', {
    style: 'decimal',
    minimumFractionDigits: 2,
    maximumFractionDigits: 8,
    useGrouping: 'always'
  });

  function generateId(prefix = 'id') {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `${prefix}_${window.crypto.randomUUID()}`;
    }
    const rand = Math.random().toString(36).slice(2, 10);
    return `${prefix}_${Date.now()}_${rand}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toCents(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    const cents = Math.round(num * 100 + (num >= 0 ? 1e-9 : -1e-9));
    return cents === 0 ? 0 : cents;
  }

  function fromCents(cents) {
    const num = Number(cents);
    if (!Number.isFinite(num) || num === 0) return 0;
    return num / 100;
  }

  function roundMoney(value) {
    return fromCents(toCents(value));
  }

  function toFiniteNonNegative(value, fallback = 0, max = 1e12) {
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return fallback;
    return Math.min(num, max);
  }

  function toFiniteNumber(value, fallback = 0, maxAbs = 1e12) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(-maxAbs, Math.min(maxAbs, num));
  }

  function roundPercentagesTo100(rawValues) {
    const safe = rawValues.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
    const total = safe.reduce((acc, v) => acc + v, 0);
    if (total <= 0) return safe.map(() => 0);

    const exact = safe.map((v) => (v / total) * 100);
    const floors = exact.map((v) => Math.floor(v));
    let remainder = 100 - floors.reduce((acc, v) => acc + v, 0);

    const order = exact
      .map((v, idx) => ({ idx, frac: v - floors[idx] }))
      .sort((a, b) => b.frac - a.frac);

    for (let i = 0; i < order.length && remainder > 0; i++) {
      floors[order[i].idx] += 1;
      remainder -= 1;
    }
    return floors;
  }

  function getTodayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function isValidISODate(str) {
    if (typeof str !== 'string') return false;
    const trimmed = str.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!match) return false;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }

  function normalizeISODate(str, fallback = getTodayISO()) {
    return isValidISODate(str) ? str.trim() : fallback;
  }

  function diffDaysISO(fromIso, toIso) {
    if (!isValidISODate(fromIso) || !isValidISODate(toIso)) return 0;
    const [fy, fm, fd] = fromIso.trim().split('-').map(Number);
    const [ty, tm, td] = toIso.trim().split('-').map(Number);
    const utcFrom = Date.UTC(fy, fm - 1, fd);
    const utcTo = Date.UTC(ty, tm - 1, td);
    return Math.round((utcTo - utcFrom) / 86400000);
  }

  function formatDateES(isoStr) {
    if (!isoStr) return '';
    const str = String(isoStr).trim();
    if (!isValidISODate(str)) return str;
    const parts = str.split('-');
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  const MONTHS_SHORT = Object.freeze(['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']);

  function formatDateShort(isoStr) {
    if (!isoStr) return '';
    const str = String(isoStr).trim();
    if (!isValidISODate(str)) return str;
    const parts = str.split('-');
    const mIdx = parseInt(parts[1], 10) - 1;
    return `${parts[2]} ${MONTHS_SHORT[mIdx]}`;
  }

  function formatMonthYearShort(isoStr) {
    if (!isoStr) return '';
    const str = String(isoStr).trim();
    if (!isValidISODate(str)) return str;
    const parts = str.split('-');
    const mIdx = parseInt(parts[1], 10) - 1;
    return `${MONTHS_SHORT[mIdx]} ${parts[0]}`;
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
    const num = roundMoney(value);
    return currencyFmt.format(num);
  }

  function formatSignedCurrency(value, discreet = false) {
    if (discreet) return '******';
    const num = roundMoney(value);
    const sign = num > 0 ? '+' : '';
    return `${sign}${currencyFmt.format(num)}`;
  }

  function formatUnitPrice(value, discreet = false) {
    if (discreet) return '****';
    const raw = Number(value);
    const num = Number.isFinite(raw) ? raw : 0;
    const fmt = (Math.abs(num) > 0 && Math.abs(num) < 0.01) ? smallUnitFmt : unitFmt;
    return `${fmt.format(num)} €`;
  }

  function formatSignedPercent(value) {
    const raw = Number(value);
    const num = Number.isFinite(raw) ? (Math.abs(raw) < 0.05 ? 0 : raw) : 0;
    const sign = num > 0 ? '+' : '';
    return `${sign}${num.toFixed(1).replace('.', ',')}%`;
  }

  function formatPercent(value) {
    const raw = Number(value);
    const num = Number.isFinite(raw) ? (Math.abs(raw) < 0.05 ? 0 : raw) : 0;
    return `${num.toFixed(1).replace('.', ',')}%`;
  }

  const CATEGORY_KEYS = Object.freeze(['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos']);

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
    cuentas: ['Cuenta corriente', 'Cuenta remunerada', 'Cuenta ahorro', 'Depósito', 'Cuenta conjunta', 'Efectivo'],
    inversiones: ['ETF', 'Fondo indexado', 'Acciones', 'Fondo monetario', 'Plan de inversión', 'Renta fija', 'Oro', 'Materias primas', 'Plan de pensiones'],
    otros: ['Criptomoneda', 'Crowdfunding', 'Vehículo', 'Relojes y joyas', 'Colección', 'Bienes digitales', 'Otro activo'],
    vivienda: ['Vivienda habitual', 'Segunda residencia', 'Inversión / Alquiler', 'Garaje / Trastero', 'Terreno'],
    pasivos: ['Hipoteca', 'Préstamo', 'Préstamo coche', 'Compra a plazos', 'Tarjeta de crédito', 'Amigo / Familiar', 'Fianza', 'Impuestos', 'Deuda']
  };

  const CRYPTO_SUBSTRINGS = ['cripto', 'crypto', 'bitcoin', 'ethereum', 'solana', 'tether', 'cardano', 'ripple', 'dogecoin', 'chainlink', 'polkadot', 'avalanche', 'binance', 'coinbase', 'kraken', 'bit2me', 'kucoin', 'bybit', 'ledger', 'trezor', 'metamask', 'phantom'];
  const CRYPTO_WORDS = ['btc', 'eth', 'sol', 'usdc', 'usdt', 'ada', 'xrp', 'bnb', 'doge', 'avax', 'link', 'dot', 'ton', 'sui', 'wallet'];

  function compileWordPatterns(words) {
    return words.map((w) => {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`);
    });
  }

  const CRYPTO_WORD_PATTERNS = compileWordPatterns(CRYPTO_WORDS);
  const GOLD_WORD_PATTERNS = compileWordPatterns(['oro', 'gold', 'xau', 'sgld', '4gld', 'igln', 'phau', 'gld']);
  const COMMODITY_WORD_PATTERNS = compileWordPatterns(['plata', 'silver', 'xag', 'oil', 'brent', 'wti', 'cobre', 'copper', 'platino', 'platinum', 'paladio', 'uranio', 'litio', 'trigo', 'cafe']);
  const LEGACY_CS2_WORD_PATTERNS = compileWordPatterns(['cs2', 'csgo', 'awp', 'ak47', 'm4a1', 'm4a4', 'knife', 'gloves']);
  const LEGACY_CS2_SUBSTRINGS = ['cs:go', 'counter strike', 'counter-strike', 'ak-47', 'cuchillo', 'guantes', 'karambit', 'butterfly', 'doppler', 'csfloat', 'skinport', 'buff163', 'skins cs2', 'cajas cs2'];
  const CROWDFUNDING_WORD_PATTERNS = compileWordPatterns(['p2p', 'sego']);
  const DIGITAL_ASSET_WORD_PATTERNS = compileWordPatterns(['nft', 'nfts', 'skin', 'skins']);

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

  function hasCompiledWord(text, patterns) {
    return patterns.some((re) => re.test(text));
  }

  function isCryptoText(text) {
    const norm = normalizeText(text).trim();
    if (!norm) return false;
    return hasAny(norm, CRYPTO_SUBSTRINGS) || hasCompiledWord(norm, CRYPTO_WORD_PATTERNS);
  }

  function isLegacyCs2Text(text) {
    const norm = normalizeText(text).trim();
    if (!norm) return false;
    return hasCompiledWord(norm, LEGACY_CS2_WORD_PATTERNS) || hasAny(norm, LEGACY_CS2_SUBSTRINGS);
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
      if (hasAny(text, ['conjunta', 'compartida', 'comun'])) return 'Cuenta conjunta';
      if (hasAny(text, ['deposito', 'plazo fijo'])) return 'Depósito';
      if (hasAny(text, ['remunerada', 'trade republic'])) return 'Cuenta remunerada';
      if (hasAny(text, ['ahorro', 'hucha', 'emergencia'])) return 'Cuenta ahorro';
      return 'Cuenta corriente';
    }

    if (category === 'inversiones') {
      if (hasAny(text, ['pension', 'jubilacion'])) return 'Plan de pensiones';
      if (hasCompiledWord(text, GOLD_WORD_PATTERNS) || hasAny(text, ['lingote', 'physical gold', 'oro fisico'])) return 'Oro';
      if (hasCompiledWord(text, COMMODITY_WORD_PATTERNS) || hasAny(text, ['petroleo', 'crudo', 'gas natural', 'materias primas', 'materia prima', 'commodit'])) return 'Materias primas';
      if (hasAny(text, ['monetario', 'groupama', 'axa tresor', 'dws floating', 'money market'])) return 'Fondo monetario';
      if (hasAny(text, ['bono', 'letra', 'tesoro', 'renta fija'])) return 'Renta fija';
      if (hasAny(text, ['etf', 'ishares', 'spdr', 'xtrackers', 'invesco', 'vwce', 'iwda', 'vuaa', 'cspx', 'qqq', 'eqqq'])) return 'ETF';
      if (hasAny(text, ['plan de inversion', 'plan inversion']) || /^plan\b/.test(text)) return 'Plan de inversión';
      if (hasAny(text, ['fondo', 'indexa'])) return 'Fondo indexado';
      // Prioridad ETF para índices y gestoras compartidas (Nasdaq, S&P 500, MSCI World, etc.)
      if (hasAny(text, ['nasdaq', 'sp500', 's&p', 'sp 500', 'msci', 'world', 'all-world', 'all world', 'vanguard', 'fidelity', 'amundi', 'stoxx', 'eurostoxx', 'emergentes', 'index', 'core'])) return 'ETF';
      return 'Acciones';
    }

    if (category === 'otros') {
      if (isCryptoText(text)) return 'Criptomoneda';
      if (hasCompiledWord(text, CROWDFUNDING_WORD_PATTERNS) || hasAny(text, ['crowdfunding', 'crowdlending', 'urbanitae', 'wecity', 'civislend', 'mintos', 'housers', 'stockcrowd', 'estateguru', 'peerberry', 'robocash', 'fellow funder', 'startupxplore'])) return 'Crowdfunding';
      if (hasAny(text, ['reloj', 'rolex', 'omega', 'patek', 'tudor', 'seiko', 'tissot', 'joya', 'anillo', 'diamante', 'pulsera'])) return 'Relojes y joyas';
      if (hasAny(text, ['coche', 'moto', 'furgoneta', 'vehiculo', 'bici', 'patinete'])) return 'Vehículo';
      if (hasCompiledWord(text, DIGITAL_ASSET_WORD_PATTERNS) || hasAny(text, ['dominio', 'licencia', 'canal', 'steam', 'bien digital', 'bienes digitales'])) return 'Bienes digitales';
      if (hasAny(text, ['coleccion', 'arte', 'carta', 'pokemon', 'magic', 'lego', 'zapatilla', 'sneaker', 'figura'])) return 'Colección';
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
      if (hasAny(text, ['plazos', 'paypal', 'klarna', 'sequra', 'aplazame', 'cofidis', 'fraccionado', 'cuotas'])) return 'Compra a plazos';
      if (hasAny(text, ['coche', 'vehiculo', 'moto'])) return 'Préstamo coche';
      if (hasAny(text, ['prestamo', 'financiacion', 'personal'])) return 'Préstamo';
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
    generateId,
    escapeHtml,
    normalizeText,
    normalizeTicker,
    toCents,
    fromCents,
    roundMoney,
    toFiniteNonNegative,
    toFiniteNumber,
    roundPercentagesTo100,
    getTodayISO,
    isValidISODate,
    normalizeISODate,
    diffDaysISO,
    formatDateES,
    formatDateShort,
    formatMonthYearShort,
    formatTae,
    formatCurrency,
    formatSignedCurrency,
    formatUnitPrice,
    formatSignedPercent,
    formatPercent,
    CATEGORY_KEYS,
    CATEGORIES,
    TAG_PRESETS,
    isCryptoText,
    isLegacyCs2Text,
    detectItemTag,
    getItemTagLabel,
    getItemSubtitle
  };
})();
