(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const MAX_MATH_LEN = 200;
  const MAX_MATH_DEPTH = 20;
  const VALID_CATEGORIES = ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'];
  const VALID_SUB_CATEGORIES = ['streaming', 'software', 'salud', 'hogar', 'seguros', 'otros'];
  const SUB_CATEGORY_LABELS = {
    streaming: 'Streaming y ocio',
    software: 'IA y Software',
    salud: 'Salud y Gym',
    hogar: 'Hogar y Telco',
    seguros: 'Seguros y Coche',
    otros: 'Otros fijos'
  };
  const VALID_FREQS = new Set(['semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual', 'unico']);

  const MATH_FUNCS = {
    sqrt: (a) => Math.sqrt(a),
    abs: (a) => Math.abs(a),
    round: (a, decimals) => {
      if (decimals === undefined) return Math.round(a);
      const factor = Math.pow(10, Math.max(0, Math.min(8, Math.round(decimals))));
      return Math.round(a * factor) / factor;
    },
    floor: (a) => Math.floor(a),
    ceil: (a) => Math.ceil(a),
    log: (a) => Math.log(a),
    ln: (a) => Math.log(a),
    log10: (a) => Math.log10(a),
    pow: (a, b) => Math.pow(a, b),
    min: (...args) => Math.min(...args),
    max: (...args) => Math.max(...args)
  };

  const MATH_CONSTS = {
    pi: Math.PI,
    e: Math.E
  };

  // =========================================================================
  // Evaluador matemático seguro por descenso recursivo (cero eval / CSP-safe)
  // =========================================================================
  function tokenizeMath(input) {
    const tokens = [];
    let i = 0;
    const len = input.length;

    while (i < len) {
      const ch = input[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < len && input[i + 1] >= '0' && input[i + 1] <= '9')) {
        let numStr = '';
        let hasDot = false;
        while (i < len && ((input[i] >= '0' && input[i] <= '9') || (input[i] === '.' && !hasDot))) {
          if (input[i] === '.') hasDot = true;
          numStr += input[i++];
        }
        if (i < len && (input[i] === 'e' || input[i] === 'E')) {
          let expPart = input[i];
          let j = i + 1;
          if (j < len && (input[j] === '+' || input[j] === '-')) {
            expPart += input[j++];
          }
          let digits = '';
          while (j < len && input[j] >= '0' && input[j] <= '9') {
            digits += input[j++];
          }
          if (digits.length > 0) {
            numStr += expPart + digits;
            i = j;
          }
        }
        const val = Number(numStr);
        if (!Number.isFinite(val)) throw new Error('Número inválido en la expresión.');
        tokens.push({ type: 'num', value: val });
        continue;
      }
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
        let ident = '';
        while (i < len && /[a-zA-Z0-9_]/.test(input[i])) {
          ident += input[i++];
        }
        tokens.push({ type: 'ident', value: ident.toLowerCase() });
        continue;
      }
      if (ch === '*' && input[i + 1] === '*') {
        tokens.push({ type: 'op', value: '^' });
        i += 2;
        continue;
      }
      if ('+-*/^(),'.includes(ch)) {
        tokens.push({ type: ch === '(' || ch === ')' || ch === ',' ? ch : 'op', value: ch });
        i += 1;
        continue;
      }
      throw new Error(`Carácter no permitido: "${ch}"`);
    }
    return tokens;
  }

  function evaluateMathExpression(rawExpr) {
    if (typeof rawExpr !== 'string') {
      return { ok: false, error: 'La expresión debe ser texto.' };
    }
    const expr = rawExpr
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/−/g, '-')
      .trim();

    if (!expr || expr.length > MAX_MATH_LEN) {
      return { ok: false, error: `Expresión vacía o demasiado larga (máx. ${MAX_MATH_LEN} caracteres).` };
    }

    try {
      const tokens = tokenizeMath(expr);
      if (tokens.length === 0) {
        return { ok: false, error: 'Expresión vacía.' };
      }

      let pos = 0;
      const peek = () => tokens[pos] || null;
      const consume = () => tokens[pos++];

      const parseExpr = (depth) => {
        if (depth > MAX_MATH_DEPTH) throw new Error('Expresión demasiado anidada.');
        let left = parseTerm(depth);
        while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
          const op = consume().value;
          const right = parseTerm(depth);
          left = op === '+' ? left + right : left - right;
        }
        return left;
      };

      const parseTerm = (depth) => {
        let left = parseUnary(depth);
        while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
          const op = consume().value;
          const right = parseUnary(depth);
          if (op === '/') {
            if (right === 0) throw new Error('División por cero.');
            left = left / right;
          } else {
            left = left * right;
          }
        }
        return left;
      };

      const parseUnary = (depth) => {
        if (depth > MAX_MATH_DEPTH) throw new Error('Expresión demasiado anidada.');
        if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
          const op = consume().value;
          const val = parseUnary(depth + 1);
          return op === '-' ? -val : val;
        }
        return parsePower(depth);
      };

      const parsePower = (depth) => {
        const base = parsePrimary(depth);
        if (peek() && peek().type === 'op' && peek().value === '^') {
          consume();
          const exp = parseUnary(depth + 1);
          return Math.pow(base, exp);
        }
        return base;
      };

      const parsePrimary = (depth) => {
        if (depth > MAX_MATH_DEPTH) throw new Error('Expresión demasiado anidada.');
        const tok = peek();
        if (!tok) throw new Error('Expresión incompleta.');

        if (tok.type === 'num') {
          consume();
          return tok.value;
        }

        if (tok.type === '(') {
          consume();
          const val = parseExpr(depth + 1);
          if (!peek() || peek().type !== ')') {
            throw new Error('Falta paréntesis de cierre.');
          }
          consume();
          return val;
        }

        if (tok.type === 'ident') {
          consume();
          const name = tok.value;
          if (peek() && peek().type === '(') {
            const fn = MATH_FUNCS[name];
            if (!fn) throw new Error(`Función no permitida: "${name}"`);
            consume(); // '('
            const args = [];
            if (!peek() || peek().type !== ')') {
              args.push(parseExpr(depth + 1));
              while (peek() && peek().type === ',') {
                consume();
                args.push(parseExpr(depth + 1));
                if (args.length > 8) throw new Error('Demasiados argumentos.');
              }
            }
            if (!peek() || peek().type !== ')') {
              throw new Error(`Falta ")" en ${name}().`);
            }
            consume();
            if (args.length === 0) throw new Error(`Faltan argumentos en ${name}().`);
            if (name === 'pow' && args.length !== 2) throw new Error('pow() requiere 2 argumentos.');
            return fn(...args);
          }
          if (Object.prototype.hasOwnProperty.call(MATH_CONSTS, name)) {
            return MATH_CONSTS[name];
          }
          throw new Error(`Identificador no permitido: "${name}"`);
        }

        throw new Error(`Token inesperado: "${tok.value}"`);
      };

      const result = parseExpr(0);
      if (pos < tokens.length) {
        throw new Error('Sobran caracteres al final de la expresión.');
      }
      if (!Number.isFinite(result)) {
        return { ok: false, error: 'El resultado no es un número finito.' };
      }
      return {
        ok: true,
        result,
        rounded2: Number(result.toFixed(2)),
        rounded4: Number(result.toFixed(4))
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Expresión matemática inválida.' };
    }
  }

  // =========================================================================
  // Lectura mínima bajo demanda (sin notes ni cadastralRef)
  // =========================================================================
  function getCategoryLabel(catKey) {
    return MP.utils.CATEGORIES?.[catKey]?.title || catKey;
  }

  function sanitizeItemForAi(item, customTagsForCat, { anonymizeNames = false, anonIndex = 1 } = {}) {
    const effectiveTag = MP.utils.getItemTagLabel(item, customTagsForCat);
    const out = {
      id: item.id,
      name: anonymizeNames ? `${getCategoryLabel(item.category)} #${anonIndex}` : item.name,
      category: item.category,
      tag: effectiveTag,
      value: item.value,
      date: item.date || ''
    };
    if (item.category === 'pasivos') {
      out.direction = item.direction === 'cobrar' ? 'cobrar' : 'pagar';
      if (item.paymentFrequency) out.paymentFrequency = item.paymentFrequency;
      if (item.installmentAmount > 0) out.installmentAmount = item.installmentAmount;
      if (item.interestRate !== undefined) out.interestRate = item.interestRate;
      if (item.originalDebt > 0) out.originalDebt = item.originalDebt;
      if (item.dueDate) out.dueDate = item.dueDate;
    } else {
      if (item.originalCost > 0) out.originalCost = item.originalCost;
      if (MP.storage.isPortfolioCategory(item.category)) {
        out.includeInPortfolio = item.includeInPortfolio !== false;
      }
    }
    if (item.category === 'inversiones') {
      if (item.ticker && !anonymizeNames) out.ticker = item.ticker;
      if (item.shares > 0) out.shares = item.shares;
      if (item.unitPrice > 0) out.unitPrice = item.unitPrice;
    }
    if (item.category === 'vivienda') {
      if (item.location && !anonymizeNames) out.location = item.location;
      if (item.areaSqm > 0) out.areaSqm = item.areaSqm;
      if (item.ownershipPct > 0) out.ownershipPct = item.ownershipPct;
      if (item.monthlyRent > 0) out.monthlyRent = item.monthlyRent;
      if (item.annualExpenses !== undefined) out.annualExpenses = item.annualExpenses;
      if (item.purchaseYear > 0) out.purchaseYear = item.purchaseYear;
    }
    // Nunca incluimos notes ni cadastralRef
    return out;
  }

  function readSummaryTotals(state, options = {}) {
    const anonymizeNames = Boolean(options?.anonymizeNames);
    const summary = MP.storage.computeSummary(state);
    const countsByCategory = { cuentas: 0, inversiones: 0, otros: 0, vivienda: 0, pasivos: 0 };
    const tagsByCategory = { cuentas: new Set(), inversiones: new Set(), otros: new Set(), vivienda: new Set(), pasivos: new Set() };

    (state.items || []).forEach((it) => {
      if (!it || !countsByCategory.hasOwnProperty(it.category)) return;
      countsByCategory[it.category] += 1;
      const customForCat = state.customTags?.[it.category] || [];
      const tag = MP.utils.getItemTagLabel(it, customForCat);
      if (tag) {
        if (anonymizeNames) {
          const builtIns = new Set((MP.utils.TAG_PRESETS[it.category] || []).map((t) => MP.utils.normalizeText(t).trim()));
          if (builtIns.has(MP.utils.normalizeText(tag).trim())) {
            tagsByCategory[it.category].add(tag);
          }
        } else {
          tagsByCategory[it.category].add(tag);
        }
      }
    });

    const coreTotal = summary.coreAssets || 0;
    const rawPcts = MP.utils.roundPercentagesTo100([
      summary.cuentas,
      summary.inversiones,
      summary.otros,
      summary.vivienda
    ]);

    const goalTarget = state.goal?.target > 0 ? state.goal.target : 0;
    const goalProgressPct = goalTarget > 0
      ? Number(Math.max(0, (summary.totalNet / goalTarget) * 100).toFixed(2))
      : 0;

    return {
      today: MP.utils.getTodayISO(),
      currency: 'EUR',
      totalNet: summary.totalNet,
      totalAssets: summary.totalAssets,
      totalLiabilities: summary.totalLiabilities,
      portfolioTotal: summary.portfolioTotal,
      categories: {
        cuentas: { total: summary.cuentas, pctOfCore: coreTotal > 0 ? rawPcts[0] : 0, count: countsByCategory.cuentas, tags: [...tagsByCategory.cuentas] },
        inversiones: { total: summary.inversiones, pctOfCore: coreTotal > 0 ? rawPcts[1] : 0, count: countsByCategory.inversiones, tags: [...tagsByCategory.inversiones] },
        otros: { total: summary.otros, pctOfCore: coreTotal > 0 ? rawPcts[2] : 0, count: countsByCategory.otros, tags: [...tagsByCategory.otros] },
        vivienda: { total: summary.vivienda, pctOfCore: coreTotal > 0 ? rawPcts[3] : 0, count: countsByCategory.vivienda, tags: [...tagsByCategory.vivienda] },
        pasivos: {
          pagar: summary.pasivosPagar,
          cobrar: summary.pasivosCobrar,
          neto: summary.pasivosNeto,
          count: countsByCategory.pasivos,
          tags: [...tagsByCategory.pasivos]
        }
      },
      goal: {
        title: anonymizeNames ? 'Objetivo de Patrimonio' : (state.goal?.title || 'Objetivo de Patrimonio'),
        target: goalTarget,
        progressPct: goalProgressPct,
        remaining: Math.max(0, MP.utils.roundMoney(goalTarget - summary.totalNet))
      },
      customTags: anonymizeNames ? {} : (state.customTags || {}),
      groupOverrides: anonymizeNames ? {} : (state.groupOverrides || {}),
      snapshotsCount: (state.snapshots || []).length
    };
  }

  function searchPortfolioItems(state, args = {}, options = {}) {
    const anonymizeNames = Boolean(options.anonymizeNames);
    const catFilter = typeof args.categoria === 'string' && VALID_CATEGORIES.includes(args.categoria.trim().toLowerCase())
      ? args.categoria.trim().toLowerCase()
      : '';
    const tagFilter = typeof args.etiqueta === 'string' ? MP.utils.normalizeText(args.etiqueta).trim() : '';
    const queryFilter = typeof args.consulta === 'string' ? MP.utils.normalizeText(args.consulta).trim() : '';
    const beforeDate = (typeof args.actualizadoAntesDe === 'string' && MP.utils.isValidISODate(args.actualizadoAntesDe.trim()))
      ? args.actualizadoAntesDe.trim()
      : '';

    const items = Array.isArray(state.items) ? state.items : [];
    const matched = [];

    items.forEach((it) => {
      if (!it) return;
      if (catFilter && it.category !== catFilter) return;
      if (beforeDate && it.date && it.date >= beforeDate) return;
      const customForCat = state.customTags?.[it.category] || [];
      const effectiveTag = MP.utils.getItemTagLabel(it, customForCat);
      const normTag = MP.utils.normalizeText(effectiveTag).trim();
      if (tagFilter && !normTag.includes(tagFilter) && !tagFilter.includes(normTag)) return;

      if (queryFilter) {
        const haystack = MP.utils.normalizeText(`${it.name || ''} ${effectiveTag} ${it.ticker || ''}`);
        const words = queryFilter.split(/\s+/).filter(Boolean);
        if (!words.every((w) => haystack.includes(w))) return;
      }
      matched.push({ item: it, customForCat });
    });

    const capped = matched.slice(0, 100);
    const sanitized = capped.map((entry, idx) =>
      sanitizeItemForAi(entry.item, entry.customForCat, { anonymizeNames, anonIndex: idx + 1 })
    );
    let matchedAssetsCents = 0;
    let matchedLiabilitiesCents = 0;
    matched.forEach((entry) => {
      const valC = MP.utils.toCents(entry.item.value);
      if (entry.item.category === 'pasivos' && entry.item.direction !== 'cobrar') {
        matchedLiabilitiesCents += valC;
      } else {
        matchedAssetsCents += valC;
      }
    });
    const matchedNetCents = matchedAssetsCents - matchedLiabilitiesCents;

    return {
      matchedCount: matched.length,
      truncated: matched.length > capped.length,
      matchedTotal: MP.utils.fromCents(matchedNetCents),
      matchedAssetsTotal: MP.utils.fromCents(matchedAssetsCents),
      matchedLiabilitiesTotal: MP.utils.fromCents(matchedLiabilitiesCents),
      items: sanitized
    };
  }

  function readHistorySnapshots(state, args = {}) {
    const rawLimit = Number(args.limite);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(12, Math.round(rawLimit))) : 6;
    const snaps = Array.isArray(state.snapshots) ? state.snapshots.slice(0, limit) : [];
    return {
      totalSnapshots: (state.snapshots || []).length,
      snapshots: snaps.map((s) => ({
        date: s.date,
        totalNet: s.totalNet,
        totalAssets: s.totalAssets,
        totalLiabilities: s.totalLiabilities,
        details: s.details || {}
      }))
    };
  }

  // =========================================================================
  // Propuestas validadas de modificación (siempre requieren confirmación UI)
  // =========================================================================
  function findMatchingItems(state, itemId, nameMatch) {
    const items = Array.isArray(state.items) ? state.items : [];
    if (typeof itemId === 'string' && itemId.trim()) {
      const exactById = items.find((it) => it.id === itemId.trim());
      if (exactById) return [exactById];
    }
    const q = MP.utils.normalizeText(nameMatch || '').trim();
    if (!q) return [];
    const exactName = items.filter((it) => MP.utils.normalizeText(it.name).trim() === q);
    if (exactName.length > 0) return exactName;

    const words = q.split(/\s+/).filter(Boolean);
    return items.filter((it) => {
      const hay = MP.utils.normalizeText(`${it.name || ''} ${it.ticker || ''}`);
      return words.every((w) => hay.includes(w));
    });
  }

  const ITEM_PATCH_KEYS = [
    'name', 'category', 'value', 'date', 'tag', 'notes',
    'groupByTag', 'includeInPortfolio', 'originalCost',
    'ticker', 'shares', 'unitPrice',
    'location', 'cadastralRef', 'areaSqm', 'ownershipPct', 'monthlyRent', 'annualExpenses', 'purchaseYear',
    'direction', 'paymentFrequency', 'installmentAmount', 'interestRate', 'originalDebt', 'dueDate'
  ];
  const SUB_PATCH_KEYS = ['name', 'amount', 'intervalMonths', 'startMonth', 'autoRenew', 'category', 'paused', 'notes'];

  function buildObjectPatch(prevObj, nextObj, keys) {
    const patch = {};
    keys.forEach((k) => {
      const prevVal = prevObj?.[k];
      const nextVal = nextObj?.[k];
      if (prevVal !== nextVal) {
        patch[k] = nextVal === undefined ? null : nextVal;
      }
    });
    return patch;
  }

  function applyObjectPatch(liveObj, patch) {
    const merged = { ...liveObj };
    Object.keys(patch || {}).forEach((k) => {
      if (patch[k] === null || patch[k] === undefined) {
        delete merged[k];
      } else {
        merged[k] = patch[k];
      }
    });
    return merged;
  }

  function buildCreateProposal(state, args = {}) {
    const name = typeof args.name === 'string' ? args.name.trim().slice(0, 100) : '';
    const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    let rawValue = (args.value !== undefined && args.value !== null && args.value !== '') ? Number(args.value) : NaN;
    if ((!Number.isFinite(rawValue) || rawValue <= 0) && category === 'inversiones') {
      const sh = Number(args.shares);
      const up = Number(args.unitPrice);
      if (Number.isFinite(sh) && sh > 0 && Number.isFinite(up) && up > 0) {
        rawValue = sh * up;
      }
    }

    if (!name) return { ok: false, error: 'Falta el nombre del activo.' };
    if (!VALID_CATEGORIES.includes(category)) {
      return { ok: false, error: `Categoría inválida. Usa una de: ${VALID_CATEGORIES.join(', ')}.` };
    }
    if (!Number.isFinite(rawValue) || rawValue < 0 || rawValue > 1e12) {
      return { ok: false, error: 'El importe debe ser un número mayor o igual a 0.' };
    }

    const today = MP.utils.getTodayISO();
    const customDate = (typeof args.date === 'string' && args.date.trim()) ? args.date.trim() : today;
    if (!MP.utils.isValidISODate(customDate) || customDate > today) {
      return { ok: false, error: 'La fecha debe tener formato YYYY-MM-DD válido y no puede ser futura.' };
    }

    const rawItem = {
      id: MP.utils.generateId('item'),
      name,
      category,
      value: rawValue,
      date: customDate,
      createdAt: Date.now()
    };

    if (typeof args.tag === 'string' && args.tag.trim()) rawItem.tag = args.tag.trim().slice(0, 30);
    if (typeof args.notes === 'string' && args.notes.trim()) rawItem.notes = args.notes.trim().slice(0, 300);
    if (typeof args.groupByTag === 'boolean') rawItem.groupByTag = args.groupByTag;
    if (typeof args.includeInPortfolio === 'boolean') rawItem.includeInPortfolio = args.includeInPortfolio;

    if (category === 'pasivos') {
      rawItem.direction = args.direction === 'cobrar' ? 'cobrar' : 'pagar';
      if (typeof args.paymentFrequency === 'string' && VALID_FREQS.has(args.paymentFrequency)) {
        rawItem.paymentFrequency = args.paymentFrequency;
      }
      if (args.installmentAmount !== undefined && args.installmentAmount !== null && args.installmentAmount !== '') {
        const inst = Number(args.installmentAmount);
        if (!Number.isFinite(inst) || inst < 0 || inst > 1e12) {
          return { ok: false, error: 'El importe de la cuota debe ser un número válido mayor o igual a 0.' };
        }
        if (inst > 0) rawItem.installmentAmount = inst;
      }
      if (args.interestRate !== undefined && args.interestRate !== null && args.interestRate !== '') {
        const rate = Number(args.interestRate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
          return { ok: false, error: 'El interés (TAE) debe estar entre 0% y 100%.' };
        }
        rawItem.interestRate = rate;
      }
      if (args.originalDebt !== undefined && args.originalDebt !== null && args.originalDebt !== '') {
        const origDebt = Number(args.originalDebt);
        if (!Number.isFinite(origDebt) || origDebt < 0 || origDebt > 1e12) {
          return { ok: false, error: 'El importe original de la deuda debe ser un número válido mayor o igual a 0.' };
        }
        if (origDebt > 0) rawItem.originalDebt = origDebt;
      }
      if (typeof args.dueDate === 'string' && args.dueDate.trim()) {
        if (!MP.utils.isValidISODate(args.dueDate.trim())) {
          return { ok: false, error: 'La fecha de vencimiento debe tener formato YYYY-MM-DD válido.' };
        }
        rawItem.dueDate = args.dueDate.trim();
      }
    } else if (category !== 'cuentas') {
      if (args.originalCost !== undefined && args.originalCost !== null && args.originalCost !== '') {
        const cost = Number(args.originalCost);
        if (!Number.isFinite(cost) || cost < 0 || cost > 1e12) {
          return { ok: false, error: 'El coste original debe ser un importe válido entre 0 y 1 billón €.' };
        }
        if (cost > 0) rawItem.originalCost = cost;
      }
    }

    if (category === 'inversiones') {
      if (typeof args.ticker === 'string' && args.ticker.trim()) rawItem.ticker = args.ticker.trim();
      if (args.shares !== undefined && args.shares !== null && args.shares !== '') {
        const sh = Number(args.shares);
        if (!Number.isFinite(sh) || sh < 0 || sh > 1e12) {
          return { ok: false, error: 'Las acciones / unidades deben ser un número válido mayor o igual a 0.' };
        }
        if (sh > 0) rawItem.shares = sh;
      }
      if (args.unitPrice !== undefined && args.unitPrice !== null && args.unitPrice !== '') {
        const up = Number(args.unitPrice);
        if (!Number.isFinite(up) || up < 0 || up > 1e9) {
          return { ok: false, error: 'El precio unitario debe ser un importe válido mayor o igual a 0.' };
        }
        if (up > 0) rawItem.unitPrice = up;
      }
      if (rawItem.unitPrice > 0 && !(rawItem.shares > 0)) {
        return { ok: false, error: 'Para guardar un precio unitario, indica también las acciones / unidades.' };
      }
    }

    if (category === 'vivienda') {
      if (typeof args.location === 'string' && args.location.trim()) rawItem.location = args.location.trim();
      if (typeof args.cadastralRef === 'string' && args.cadastralRef.trim()) rawItem.cadastralRef = args.cadastralRef.trim();
      if (args.areaSqm !== undefined && args.areaSqm !== null && args.areaSqm !== '') {
        const sqm = Number(args.areaSqm);
        if (!Number.isFinite(sqm) || sqm < 0 || sqm > 1e7) {
          return { ok: false, error: 'La superficie (m²) debe ser un número válido entre 0 y 10.000.000.' };
        }
        if (sqm > 0) rawItem.areaSqm = sqm;
      }
      if (args.ownershipPct !== undefined && args.ownershipPct !== null && args.ownershipPct !== '') {
        const own = Number(args.ownershipPct);
        if (!Number.isFinite(own) || own < 0 || own > 100) {
          return { ok: false, error: 'El porcentaje de propiedad debe estar entre 0% y 100%.' };
        }
        if (own > 0) rawItem.ownershipPct = own;
      }
      if (args.monthlyRent !== undefined && args.monthlyRent !== null && args.monthlyRent !== '') {
        const rent = Number(args.monthlyRent);
        if (!Number.isFinite(rent) || rent < 0 || rent > 1e9) {
          return { ok: false, error: 'El alquiler mensual debe ser un importe válido mayor o igual a 0.' };
        }
        if (rent > 0) rawItem.monthlyRent = rent;
      }
      if (args.annualExpenses !== undefined && args.annualExpenses !== null && args.annualExpenses !== '') {
        const exp = Number(args.annualExpenses);
        if (!Number.isFinite(exp) || exp < 0 || exp > 1e9) {
          return { ok: false, error: 'Los gastos anuales deben ser un importe válido mayor o igual a 0.' };
        }
        rawItem.annualExpenses = exp;
      }
      if (args.purchaseYear !== undefined && args.purchaseYear !== null && args.purchaseYear !== '' && args.purchaseYear !== 0) {
        const yr = Math.round(Number(args.purchaseYear));
        if (!Number.isFinite(yr) || yr < 1900 || yr > 2100) {
          return { ok: false, error: 'El año de compra debe estar entre 1900 y 2100.' };
        }
        rawItem.purchaseYear = yr;
      }
    }

    const normalized = MP.storage.normalizeItem(rawItem);
    const customTagsForCat = state.customTags?.[category] || [];
    const effectiveTag = MP.utils.getItemTagLabel(normalized, customTagsForCat);

    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'create',
        status: 'pending',
        summary: `Añadir ${normalized.name} (${getCategoryLabel(category)}) · ${MP.utils.formatCurrency(normalized.value)}`,
        payload: {
          item: normalized,
          effectiveTag
        }
      }
    };
  }

  function computeItemDiff(existing, next) {
    const diff = {};
    if (next.name !== existing.name) diff.name = { from: existing.name, to: next.name };
    if (next.category !== existing.category) {
      diff.category = { from: getCategoryLabel(existing.category), to: getCategoryLabel(next.category) };
    }
    if (next.value !== existing.value) diff.value = { from: existing.value, to: next.value };
    if ((next.tag || '') !== (existing.tag || '')) diff.tag = { from: existing.tag || 'Auto', to: next.tag || 'Auto' };
    if ((next.notes || '') !== (existing.notes || '')) diff.notes = { from: existing.notes || '—', to: next.notes || '—' };
    if ((next.date || '') !== (existing.date || '')) {
      diff.date = {
        from: existing.date ? MP.utils.formatDateES(existing.date) : '—',
        to: next.date ? MP.utils.formatDateES(next.date) : '—'
      };
    }
    if ((next.groupByTag !== false) !== (existing.groupByTag !== false)) {
      diff.groupByTag = { from: existing.groupByTag !== false, to: next.groupByTag !== false };
    }
    if (MP.storage.isPortfolioCategory(next.category) && (next.includeInPortfolio !== false) !== (existing.includeInPortfolio !== false)) {
      diff.includeInPortfolio = { from: existing.includeInPortfolio !== false, to: next.includeInPortfolio !== false };
    }
    if ((next.originalCost || 0) !== (existing.originalCost || 0)) {
      diff.originalCost = { from: existing.originalCost || 0, to: next.originalCost || 0 };
    }
    if (next.category === 'inversiones') {
      if ((next.ticker || '') !== (existing.ticker || '')) diff.ticker = { from: existing.ticker || '—', to: next.ticker || '—' };
      if ((next.shares || 0) !== (existing.shares || 0)) diff.shares = { from: existing.shares || 0, to: next.shares || 0 };
      if ((next.unitPrice || 0) !== (existing.unitPrice || 0)) diff.unitPrice = { from: existing.unitPrice || 0, to: next.unitPrice || 0 };
    }
    if (next.category === 'vivienda') {
      if ((next.location || '') !== (existing.location || '')) diff.location = { from: existing.location || '—', to: next.location || '—' };
      if ((next.cadastralRef || '') !== (existing.cadastralRef || '')) diff.cadastralRef = { from: existing.cadastralRef || '—', to: next.cadastralRef || '—' };
      if ((next.areaSqm || 0) !== (existing.areaSqm || 0)) diff.areaSqm = { from: existing.areaSqm || 0, to: next.areaSqm || 0 };
      if ((next.ownershipPct || 0) !== (existing.ownershipPct || 0)) diff.ownershipPct = { from: existing.ownershipPct || 0, to: next.ownershipPct || 0 };
      if ((next.monthlyRent || 0) !== (existing.monthlyRent || 0)) diff.monthlyRent = { from: existing.monthlyRent || 0, to: next.monthlyRent || 0 };
      if ((next.annualExpenses ?? '') !== (existing.annualExpenses ?? '')) {
        diff.annualExpenses = { from: existing.annualExpenses ?? 0, to: next.annualExpenses ?? 0 };
      }
      if ((next.purchaseYear || 0) !== (existing.purchaseYear || 0)) diff.purchaseYear = { from: existing.purchaseYear || '—', to: next.purchaseYear || '—' };
    }
    if (next.category === 'pasivos') {
      if ((next.direction || 'pagar') !== (existing.direction || 'pagar')) diff.direction = { from: existing.direction || 'pagar', to: next.direction || 'pagar' };
      if ((next.paymentFrequency || '') !== (existing.paymentFrequency || '')) diff.paymentFrequency = { from: existing.paymentFrequency || '—', to: next.paymentFrequency || '—' };
      if ((next.installmentAmount || 0) !== (existing.installmentAmount || 0)) diff.installmentAmount = { from: existing.installmentAmount || 0, to: next.installmentAmount || 0 };
      if ((next.interestRate ?? '') !== (existing.interestRate ?? '')) diff.interestRate = { from: existing.interestRate ?? '—', to: next.interestRate ?? '—' };
      if ((next.originalDebt || 0) !== (existing.originalDebt || 0)) diff.originalDebt = { from: existing.originalDebt || 0, to: next.originalDebt || 0 };
      if ((next.dueDate || '') !== (existing.dueDate || '')) {
        diff.dueDate = {
          from: existing.dueDate ? MP.utils.formatDateES(existing.dueDate) : '—',
          to: next.dueDate ? MP.utils.formatDateES(next.dueDate) : '—'
        };
      }
    }
    return diff;
  }

  function buildUpdateProposal(state, args = {}, options = {}) {
    const anonymizeNames = Boolean(options?.anonymizeNames);
    const matches = findMatchingItems(state, args.itemId, args.nameMatch);
    if (matches.length === 0) {
      return { ok: false, error: 'No encontré ningún activo que coincida. Pide al usuario aclaración o usa buscar_activos.' };
    }
    if (matches.length > 1) {
      const namesHint = anonymizeNames
        ? ''
        : ` (${matches.slice(0, 4).map((m) => m.name).join(', ')})`;
      return {
        ok: false,
        error: `Hay ${matches.length} activos coincidentes${namesHint}. Especifica el itemId exacto o pregunta al usuario.`
      };
    }

    const existing = matches[0];
    const updates = args.updates && typeof args.updates === 'object' ? args.updates : {};
    const nextCategory = (typeof updates.category === 'string' && VALID_CATEGORIES.includes(updates.category.trim().toLowerCase()))
      ? updates.category.trim().toLowerCase()
      : existing.category;
    const mergedRaw = { ...existing, category: nextCategory, date: existing.date || MP.utils.getTodayISO() };
    let touchedNonDate = false;
    let valueUpdated = false;
    let sharesUpdated = false;
    let unitPriceUpdated = false;

    if (typeof updates.name === 'string' && updates.name.trim()) {
      mergedRaw.name = updates.name.trim().slice(0, 100);
      touchedNonDate = true;
    }
    if (updates.category !== undefined && nextCategory !== existing.category) {
      if (typeof updates.tag !== 'string') {
        mergedRaw.tag = undefined;
      }
      touchedNonDate = true;
    }
    if (updates.value !== undefined && updates.value !== null && updates.value !== '') {
      const nextVal = Number(updates.value);
      if (!Number.isFinite(nextVal) || nextVal < 0 || nextVal > 1e12) {
        return { ok: false, error: 'El nuevo importe no es válido.' };
      }
      mergedRaw.value = MP.utils.roundMoney(nextVal);
      valueUpdated = true;
      touchedNonDate = true;
    }
    if (typeof updates.tag === 'string') {
      const nextTag = updates.tag.trim().slice(0, 30);
      mergedRaw.tag = nextTag || undefined;
      touchedNonDate = true;
    }
    if (typeof updates.notes === 'string') {
      const nextNotes = updates.notes.trim().slice(0, 300);
      mergedRaw.notes = nextNotes || undefined;
      touchedNonDate = true;
    }
    if (updates.originalCost !== undefined && updates.originalCost !== null && nextCategory !== 'cuentas' && nextCategory !== 'pasivos') {
      if (updates.originalCost === '') {
        mergedRaw.originalCost = undefined;
      } else {
        const nextCost = Number(updates.originalCost);
        if (!Number.isFinite(nextCost) || nextCost < 0 || nextCost > 1e12) {
          return { ok: false, error: 'El coste original debe ser un importe válido entre 0 y 1 billón €.' };
        }
        mergedRaw.originalCost = nextCost > 0 ? nextCost : undefined;
      }
      touchedNonDate = true;
    }
    if (typeof updates.groupByTag === 'boolean') {
      mergedRaw.groupByTag = updates.groupByTag;
      touchedNonDate = true;
    }
    if (typeof updates.includeInPortfolio === 'boolean' && MP.storage.isPortfolioCategory(nextCategory)) {
      mergedRaw.includeInPortfolio = updates.includeInPortfolio;
      touchedNonDate = true;
    }
    if (nextCategory === 'inversiones') {
      if (typeof updates.ticker === 'string') {
        mergedRaw.ticker = updates.ticker.trim() || undefined;
        touchedNonDate = true;
      }
      if (updates.shares !== undefined && updates.shares !== null) {
        if (updates.shares === '') {
          mergedRaw.shares = undefined;
        } else {
          const nextShares = Number(updates.shares);
          if (!Number.isFinite(nextShares) || nextShares < 0 || nextShares > 1e12) {
            return { ok: false, error: 'Las acciones / unidades deben ser un número válido mayor o igual a 0.' };
          }
          mergedRaw.shares = nextShares > 0 ? nextShares : undefined;
        }
        sharesUpdated = true;
        touchedNonDate = true;
      }
      if (updates.unitPrice !== undefined && updates.unitPrice !== null) {
        if (updates.unitPrice === '') {
          mergedRaw.unitPrice = undefined;
        } else {
          const nextUnit = Number(updates.unitPrice);
          if (!Number.isFinite(nextUnit) || nextUnit < 0 || nextUnit > 1e9) {
            return { ok: false, error: 'El precio unitario debe ser un importe válido mayor o igual a 0.' };
          }
          mergedRaw.unitPrice = nextUnit > 0 ? nextUnit : undefined;
        }
        unitPriceUpdated = true;
        touchedNonDate = true;
      }
      if (unitPriceUpdated && mergedRaw.unitPrice > 0 && !(mergedRaw.shares > 0)) {
        return { ok: false, error: 'Para guardar un precio unitario, indica también las acciones / unidades.' };
      }
      // Mantener coherencia entre value, shares y unitPrice igual que en item-modal.js
      if ((sharesUpdated || unitPriceUpdated) && !valueUpdated) {
        if (mergedRaw.shares > 0 && mergedRaw.unitPrice > 0) {
          mergedRaw.value = MP.utils.roundMoney(mergedRaw.shares * mergedRaw.unitPrice);
        }
      } else if (valueUpdated && !unitPriceUpdated && mergedRaw.shares > 0) {
        if (mergedRaw.value > 0) {
          const rawUnit = mergedRaw.value / mergedRaw.shares;
          const decimals = rawUnit >= 1 ? 4 : 8;
          const roundedUnit = Number(rawUnit.toFixed(decimals));
          mergedRaw.unitPrice = roundedUnit > 0 ? roundedUnit : undefined;
        } else {
          mergedRaw.unitPrice = undefined;
        }
      }
    }
    if (nextCategory === 'vivienda') {
      if (typeof updates.location === 'string') {
        mergedRaw.location = updates.location.trim() || undefined;
        touchedNonDate = true;
      }
      if (typeof updates.cadastralRef === 'string') {
        mergedRaw.cadastralRef = updates.cadastralRef.trim() || undefined;
        touchedNonDate = true;
      }
      if (updates.areaSqm !== undefined && updates.areaSqm !== null) {
        if (updates.areaSqm === '') {
          mergedRaw.areaSqm = undefined;
        } else {
          const nextSqm = Number(updates.areaSqm);
          if (!Number.isFinite(nextSqm) || nextSqm < 0 || nextSqm > 1e7) {
            return { ok: false, error: 'La superficie (m²) debe ser un número válido entre 0 y 10.000.000.' };
          }
          mergedRaw.areaSqm = nextSqm > 0 ? nextSqm : undefined;
        }
        touchedNonDate = true;
      }
      if (updates.ownershipPct !== undefined && updates.ownershipPct !== null) {
        if (updates.ownershipPct === '') {
          mergedRaw.ownershipPct = undefined;
        } else {
          const nextOwn = Number(updates.ownershipPct);
          if (!Number.isFinite(nextOwn) || nextOwn < 0 || nextOwn > 100) {
            return { ok: false, error: 'El porcentaje de propiedad debe estar entre 0% y 100%.' };
          }
          mergedRaw.ownershipPct = nextOwn > 0 ? nextOwn : undefined;
        }
        touchedNonDate = true;
      }
      if (updates.monthlyRent !== undefined && updates.monthlyRent !== null) {
        if (updates.monthlyRent === '') {
          mergedRaw.monthlyRent = undefined;
        } else {
          const nextRent = Number(updates.monthlyRent);
          if (!Number.isFinite(nextRent) || nextRent < 0 || nextRent > 1e9) {
            return { ok: false, error: 'El alquiler mensual debe ser un importe válido mayor o igual a 0.' };
          }
          mergedRaw.monthlyRent = nextRent > 0 ? nextRent : undefined;
        }
        touchedNonDate = true;
      }
      if (updates.annualExpenses === '' || updates.annualExpenses === null) {
        mergedRaw.annualExpenses = undefined;
        touchedNonDate = true;
      } else if (updates.annualExpenses !== undefined) {
        const nextExp = Number(updates.annualExpenses);
        if (!Number.isFinite(nextExp) || nextExp < 0 || nextExp > 1e9) {
          return { ok: false, error: 'Los gastos anuales deben ser un importe válido mayor o igual a 0.' };
        }
        mergedRaw.annualExpenses = nextExp;
        touchedNonDate = true;
      }
      if (updates.purchaseYear === '' || updates.purchaseYear === null || updates.purchaseYear === 0) {
        mergedRaw.purchaseYear = undefined;
        touchedNonDate = true;
      } else if (updates.purchaseYear !== undefined) {
        const nextYear = Math.round(Number(updates.purchaseYear));
        if (!Number.isFinite(nextYear) || nextYear < 1900 || nextYear > 2100) {
          return { ok: false, error: 'El año de compra debe estar entre 1900 y 2100.' };
        }
        mergedRaw.purchaseYear = nextYear;
        touchedNonDate = true;
      }
    }
    if (nextCategory === 'pasivos') {
      if (updates.direction === 'pagar' || updates.direction === 'cobrar') {
        mergedRaw.direction = updates.direction;
        touchedNonDate = true;
      }
      if (typeof updates.paymentFrequency === 'string') {
        mergedRaw.paymentFrequency = VALID_FREQS.has(updates.paymentFrequency) ? updates.paymentFrequency : undefined;
        touchedNonDate = true;
      }
      if (updates.installmentAmount !== undefined && updates.installmentAmount !== null) {
        if (updates.installmentAmount === '') {
          mergedRaw.installmentAmount = undefined;
        } else {
          const nextInst = Number(updates.installmentAmount);
          if (!Number.isFinite(nextInst) || nextInst < 0 || nextInst > 1e12) {
            return { ok: false, error: 'El importe de la cuota debe ser un número válido mayor o igual a 0.' };
          }
          mergedRaw.installmentAmount = nextInst > 0 ? nextInst : undefined;
        }
        touchedNonDate = true;
      }
      if (updates.interestRate === '' || updates.interestRate === null) {
        mergedRaw.interestRate = undefined;
        touchedNonDate = true;
      } else if (updates.interestRate !== undefined) {
        const nextRate = Number(updates.interestRate);
        if (!Number.isFinite(nextRate) || nextRate < 0 || nextRate > 100) {
          return { ok: false, error: 'El interés (TAE) debe estar entre 0% y 100%.' };
        }
        mergedRaw.interestRate = nextRate;
        touchedNonDate = true;
      }
      if (updates.originalDebt !== undefined && updates.originalDebt !== null) {
        if (updates.originalDebt === '') {
          mergedRaw.originalDebt = undefined;
        } else {
          const nextOrig = Number(updates.originalDebt);
          if (!Number.isFinite(nextOrig) || nextOrig < 0 || nextOrig > 1e12) {
            return { ok: false, error: 'El importe original de la deuda debe ser un número válido mayor o igual a 0.' };
          }
          mergedRaw.originalDebt = nextOrig > 0 ? nextOrig : undefined;
        }
        touchedNonDate = true;
      }
      if (typeof updates.dueDate === 'string') {
        const cleanDue = updates.dueDate.trim();
        if (cleanDue && !MP.utils.isValidISODate(cleanDue)) {
          return { ok: false, error: 'La fecha de vencimiento debe tener formato YYYY-MM-DD válido.' };
        }
        mergedRaw.dueDate = cleanDue || undefined;
        touchedNonDate = true;
      }
    }

    const explicitDate = (typeof updates.date === 'string' && updates.date.trim()) ? updates.date.trim() : '';
    if (explicitDate) {
      if (!MP.utils.isValidISODate(explicitDate) || explicitDate > MP.utils.getTodayISO()) {
        return { ok: false, error: 'La nueva fecha debe ser YYYY-MM-DD válida y no futura.' };
      }
      mergedRaw.date = explicitDate;
    }

    // Validar que realmente cambió algún campo antes de auto-refrescar la fecha a hoy
    let normalized = MP.storage.normalizeItem(mergedRaw);
    let diff = computeItemDiff(existing, normalized);
    if (Object.keys(diff).length === 0) {
      return { ok: false, error: 'No hay cambios distintos respecto al valor actual del activo.' };
    }
    if (!explicitDate && touchedNonDate && Object.keys(diff).some((k) => k !== 'date')) {
      const todayIso = MP.utils.getTodayISO();
      if (normalized.date !== todayIso) {
        mergedRaw.date = todayIso;
        normalized = MP.storage.normalizeItem(mergedRaw);
        diff = computeItemDiff(existing, normalized);
      }
    }

    const patch = buildObjectPatch(existing, normalized, ITEM_PATCH_KEYS);
    if (nextCategory === 'inversiones') {
      if ((sharesUpdated || unitPriceUpdated) && !valueUpdated && mergedRaw.shares > 0 && mergedRaw.unitPrice > 0) {
        delete patch.value;
      } else if (valueUpdated && !unitPriceUpdated && mergedRaw.shares > 0) {
        delete patch.unitPrice;
      }
    }
    const valDesc = diff.value
      ? `${MP.utils.formatCurrency(diff.value.from)} → ${MP.utils.formatCurrency(diff.value.to)}`
      : `${Object.keys(diff).length} campo(s) actualizado(s)`;

    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'update',
        status: 'pending',
        summary: `Actualizar ${existing.name}: ${valDesc}`,
        payload: {
          itemId: existing.id,
          itemName: existing.name,
          category: normalized.category,
          nextItem: normalized,
          patch
        },
        diff
      }
    };
  }

  function rebuildActionFromEditedItem(state, action, editedItem) {
    if (!action || !editedItem) return action;
    const normalized = MP.storage.normalizeItem(editedItem);

    if (action.type === 'create') {
      const customTagsForCat = state.customTags?.[normalized.category] || [];
      const effectiveTag = MP.utils.getItemTagLabel(normalized, customTagsForCat);
      action.payload = {
        item: normalized,
        effectiveTag
      };
      action.summary = `Añadir ${normalized.name} (${getCategoryLabel(normalized.category)}) · ${MP.utils.formatCurrency(normalized.value)}`;
      return action;
    }

    if (action.type === 'update') {
      const existing = (state.items || []).find((it) => it.id === action.payload?.itemId);
      const prevNext = action.payload?.nextItem || existing || {};
      const userDelta = buildObjectPatch(prevNext, normalized, ITEM_PATCH_KEYS);
      const prevPatch = (action.payload?.patch && typeof action.payload.patch === 'object')
        ? { ...action.payload.patch }
        : (existing ? buildObjectPatch(existing, prevNext, ITEM_PATCH_KEYS) : {});
      const nextPatch = { ...prevPatch, ...userDelta };
      if (existing) {
        Object.keys(nextPatch).forEach((k) => {
          const targetVal = nextPatch[k] === null ? undefined : nextPatch[k];
          if (existing[k] === targetVal) delete nextPatch[k];
        });
      }
      const nextDiff = existing ? computeItemDiff(existing, normalized) : {};
      const diffKeys = Object.keys(nextDiff);
      let valDesc;
      if (!existing) {
        valDesc = 'activo original no encontrado';
      } else if (nextDiff.value) {
        valDesc = `${MP.utils.formatCurrency(nextDiff.value.from)} → ${MP.utils.formatCurrency(nextDiff.value.to)}`;
      } else if (diffKeys.length === 0) {
        valDesc = 'sin cambios respecto al valor actual';
      } else {
        valDesc = `${diffKeys.length} campo(s) actualizado(s)`;
      }
      action.payload = {
        ...action.payload,
        category: normalized.category,
        nextItem: normalized,
        patch: nextPatch
      };
      action.diff = nextDiff;
      action.summary = `Actualizar ${existing?.name || normalized.name}: ${valDesc}`;
      return action;
    }

    return action;
  }

  function buildDeleteProposal(state, args = {}, options = {}) {
    const anonymizeNames = Boolean(options?.anonymizeNames);
    const matches = findMatchingItems(state, args.itemId, args.nameMatch);
    if (matches.length === 0) {
      return { ok: false, error: 'No encontré ningún activo para eliminar con ese nombre o ID.' };
    }
    if (matches.length > 1) {
      const namesHint = anonymizeNames
        ? ''
        : ` (${matches.slice(0, 4).map((m) => m.name).join(', ')})`;
      return {
        ok: false,
        error: `Hay ${matches.length} activos coincidentes${namesHint}. Especifica cuál eliminar.`
      };
    }
    const target = matches[0];
    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'delete',
        status: 'pending',
        summary: `Eliminar ${target.name} (${getCategoryLabel(target.category)}) · ${MP.utils.formatCurrency(target.value)}`,
        payload: {
          itemId: target.id,
          itemName: target.name,
          category: target.category,
          value: target.value
        }
      }
    };
  }

  function buildSnapshotProposal(state, args = {}) {
    const today = MP.utils.getTodayISO();
    const date = (typeof args.date === 'string' && args.date.trim()) ? args.date.trim() : today;
    if (!MP.utils.isValidISODate(date)) {
      return { ok: false, error: 'La fecha del snapshot debe tener formato YYYY-MM-DD válido.' };
    }
    if (date > today) {
      return { ok: false, error: 'No se puede guardar un snapshot con fecha futura.' };
    }
    const existingSameDate = (state.snapshots || []).some((s) => s.date === date);
    const totals = MP.storage.computeTotalsFromItems(state.items || []);
    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'snapshot',
        status: 'pending',
        summary: existingSameDate
          ? `Reemplazar snapshot del ${MP.utils.formatDateES(date)} (${MP.utils.formatCurrency(totals.totalNet)})`
          : `Guardar snapshot del ${MP.utils.formatDateES(date)} (${MP.utils.formatCurrency(totals.totalNet)})`,
        payload: {
          date,
          replaceExisting: existingSameDate,
          totalNet: totals.totalNet
        }
      }
    };
  }

  function buildBulkDatesProposal(state, args = {}) {
    const today = MP.utils.getTodayISO();
    const targetDate = (typeof args.fecha === 'string' && args.fecha.trim()) ? args.fecha.trim() : today;
    if (!MP.utils.isValidISODate(targetDate) || targetDate > today) {
      return { ok: false, error: 'La fecha destino debe tener formato YYYY-MM-DD válido y no puede ser futura.' };
    }
    const catFilter = (typeof args.categoria === 'string' && VALID_CATEGORIES.includes(args.categoria.trim().toLowerCase()))
      ? args.categoria.trim().toLowerCase()
      : '';
    const explicitIds = Array.isArray(args.itemIds)
      ? new Set(args.itemIds.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))
      : null;
    const onlyBefore = (typeof args.soloAnterioresA === 'string' && MP.utils.isValidISODate(args.soloAnterioresA.trim()))
      ? args.soloAnterioresA.trim()
      : targetDate;

    const items = Array.isArray(state.items) ? state.items : [];
    const matched = items.filter((it) => {
      if (!it) return false;
      if (explicitIds && explicitIds.size > 0 && !explicitIds.has(it.id)) return false;
      if (catFilter && it.category !== catFilter) return false;
      if (!explicitIds || explicitIds.size === 0) {
        return !it.date || it.date < onlyBefore;
      }
      return it.date !== targetDate;
    });

    if (matched.length === 0) {
      return { ok: false, error: `Todos los activos seleccionados ya están actualizados a ${MP.utils.formatDateES(targetDate)}.` };
    }

    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'bulk-dates',
        status: 'pending',
        summary: `Actualizar fecha a ${MP.utils.formatDateES(targetDate)} en ${matched.length} activo${matched.length === 1 ? '' : 's'}`,
        payload: {
          date: targetDate,
          itemIds: matched.map((it) => it.id),
          sampleNames: matched.slice(0, 6).map((it) => it.name),
          count: matched.length,
          categoria: catFilter || ''
        }
      }
    };
  }

  function buildGoalProposal(state, args = {}) {
    const prevGoal = state.goal || { title: 'Objetivo de Patrimonio', target: 60000 };
    const nextTitle = (typeof args.title === 'string' && args.title.trim())
      ? args.title.trim().slice(0, 60)
      : prevGoal.title;
    let nextTarget = prevGoal.target;
    if (args.target !== undefined && args.target !== null) {
      const num = Number(args.target);
      if (!Number.isFinite(num) || num <= 0 || num > 1e12) {
        return { ok: false, error: 'El importe objetivo debe ser un número mayor que 0.' };
      }
      nextTarget = MP.utils.roundMoney(num);
    }

    const diff = {};
    if (nextTitle !== prevGoal.title) diff.title = { from: prevGoal.title, to: nextTitle };
    if (nextTarget !== prevGoal.target) diff.target = { from: prevGoal.target, to: nextTarget };
    if (Object.keys(diff).length === 0) {
      return { ok: false, error: 'El objetivo ya tiene ese mismo título e importe.' };
    }

    const summary = diff.target
      ? `Cambiar objetivo: ${MP.utils.formatCurrency(diff.target.from)} → ${MP.utils.formatCurrency(diff.target.to)}`
      : `Renombrar objetivo a «${nextTitle}»`;

    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'goal',
        status: 'pending',
        summary,
        payload: { title: nextTitle, target: nextTarget },
        diff
      }
    };
  }

  function buildBulkUpdateProposal(state, args = {}, options = {}) {
    const rawList = Array.isArray(args.cambios) ? args.cambios : [];
    if (rawList.length === 0) {
      return { ok: false, error: 'Debes indicar al menos un cambio en el lote.' };
    }
    if (rawList.length > 20) {
      return { ok: false, error: 'Máximo 20 cambios por lote.' };
    }

    const proposals = [];
    for (const ch of rawList) {
      const single = buildUpdateProposal(state, ch || {}, options);
      if (!single.ok) {
        return { ok: false, error: single.error };
      }
      proposals.push(single.proposal);
    }

    return {
      ok: true,
      proposals
    };
  }

  function countLinkedCustomTagItems(state, category, normTag) {
    const customs = Array.isArray(state.customTags?.[category]) ? state.customTags[category] : [];
    return (state.items || []).filter((it) => {
      if (!it || it.category !== category) return false;
      return MP.utils.normalizeText(MP.utils.getItemTagLabel(it, customs)).trim() === normTag;
    }).length;
  }

  function buildFolderProposal(state, args = {}) {
    const category = typeof args.categoria === 'string' ? args.categoria.trim().toLowerCase() : '';
    const tagRaw = typeof args.etiqueta === 'string' ? args.etiqueta.trim() : '';
    if (!VALID_CATEGORIES.includes(category)) {
      return { ok: false, error: `Categoría inválida. Usa: ${VALID_CATEGORIES.join(', ')}.` };
    }
    if (!tagRaw) {
      return { ok: false, error: 'Indica la etiqueta original de la carpeta (ej: "ETF", "Fondo indexado", "Oro").' };
    }
    const normTag = MP.utils.normalizeText(tagRaw).trim();
    let groupKey = `${category}::${normTag}`;
    let directionLabel = '';
    if (category === 'pasivos') {
      const rawDir = typeof args.direccion === 'string'
        ? args.direccion.trim().toLowerCase()
        : (typeof args.direction === 'string' ? args.direction.trim().toLowerCase() : '');
      let resolvedDir = (rawDir === 'cobrar' || rawDir === 'pagar') ? rawDir : '';
      if (!resolvedDir) {
        const customForCat = state.customTags?.pasivos || [];
        const dirs = new Set();
        (state.items || []).forEach((it) => {
          if (!it || it.category !== 'pasivos') return;
          const eff = MP.utils.normalizeText(MP.utils.getItemTagLabel(it, customForCat)).trim();
          if (eff === normTag) {
            dirs.add(it.direction === 'cobrar' ? 'cobrar' : 'pagar');
          }
        });
        if (dirs.size === 1) {
          resolvedDir = [...dirs][0];
        } else if (dirs.size > 1) {
          return {
            ok: false,
            error: `Existen carpetas «${tagRaw}» tanto "A pagar" como "A cobrar". Especifica direccion ("pagar" o "cobrar").`
          };
        } else {
          resolvedDir = 'pagar';
        }
      }
      groupKey = `pasivos::${normTag}::${resolvedDir}`;
      directionLabel = resolvedDir === 'cobrar' ? ' · A cobrar' : ' · A pagar';
    }
    const reset = Boolean(args.restablecer);
    const name = typeof args.nombre === 'string' ? args.nombre.trim().slice(0, 40) : '';
    const logoQuery = typeof args.logoQuery === 'string' ? args.logoQuery.trim().slice(0, 40) : '';

    if (!reset && !name && !logoQuery) {
      return { ok: false, error: 'Indica un nuevo nombre, un logoQuery o restablecer: true.' };
    }

    const parts = [];
    if (reset) parts.push('restablecer a valores automáticos');
    else {
      if (name) parts.push(`nombre «${name}»`);
      if (logoQuery) parts.push(`logo «${logoQuery}»`);
    }

    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'folder',
        status: 'pending',
        summary: `Carpeta «${tagRaw}» (${getCategoryLabel(category)}${directionLabel}): ${parts.join(' · ')}`,
        payload: { groupKey, category, tagRaw, name, logoQuery, reset }
      }
    };
  }

  function buildTagProposal(state, args = {}) {
    const accion = args.accion === 'eliminar' ? 'eliminar' : (args.accion === 'crear' ? 'crear' : '');
    const category = typeof args.categoria === 'string' ? args.categoria.trim().toLowerCase() : '';
    const tag = typeof args.etiqueta === 'string' ? args.etiqueta.trim().slice(0, 30) : '';
    if (!accion) return { ok: false, error: 'La acción debe ser "crear" o "eliminar".' };
    if (!VALID_CATEGORIES.includes(category)) {
      return { ok: false, error: `Categoría inválida. Usa: ${VALID_CATEGORIES.join(', ')}.` };
    }
    if (!tag) return { ok: false, error: 'Indica el nombre de la etiqueta.' };

    const norm = MP.utils.normalizeText(tag).trim();
    const builtIns = new Set((MP.utils.TAG_PRESETS[category] || []).map((t) => MP.utils.normalizeText(t).trim()));
    if (builtIns.has(norm)) {
      return { ok: false, error: `«${tag}» es una etiqueta integrada de ${getCategoryLabel(category)} y no se puede crear ni eliminar manualmente.` };
    }

    const existing = (state.customTags?.[category] || []).some((t) => MP.utils.normalizeText(t).trim() === norm);
    if (accion === 'crear' && existing) {
      return { ok: false, error: `La etiqueta «${tag}» ya existe en ${getCategoryLabel(category)}.` };
    }
    if (accion === 'eliminar' && !existing) {
      return { ok: false, error: `La etiqueta personalizada «${tag}» no existe en ${getCategoryLabel(category)}.` };
    }
    if (accion === 'eliminar') {
      const linkedCount = countLinkedCustomTagItems(state, category, norm);
      if (linkedCount > 0) {
        return {
          ok: false,
          error: `No puedes eliminar «${tag}»: tiene ${linkedCount} ${linkedCount === 1 ? 'elemento vinculado' : 'elementos vinculados'}. Cambia primero su etiqueta.`
        };
      }
    }

    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'tag',
        status: 'pending',
        summary: accion === 'crear'
          ? `Crear etiqueta «${tag}» en ${getCategoryLabel(category)}`
          : `Eliminar etiqueta «${tag}» de ${getCategoryLabel(category)}`,
        payload: { accion, category, tag }
      }
    };
  }

  // =========================================================================
  // Herramientas de Suscripciones (lectura bajo demanda + propuestas + edición)
  // =========================================================================
  function getSubCategoryLabel(cat) {
    return SUB_CATEGORY_LABELS[cat] || cat || 'Otros fijos';
  }

  function inferSubscriptionCategory(rawName) {
    const norm = MP.utils.normalizeText(rawName || '').trim();
    if (!norm) return 'otros';
    if (/(netflix|spotify|disney|hbo|max|youtube|prime|dazn|filmin|crunchyroll|skyshowtime|twitch|audible|playstation|ps plus|xbox|nintendo|apple tv|apple music|movistar\+)/.test(norm)) {
      return 'streaming';
    }
    if (/(chatgpt|openai|claude|anthropic|icloud|google one|microsoft|office|adobe|canva|notion|dropbox|github|copilot|cursor|figma|1password|bitwarden|proton|vpn|duolingo|perplexity|gemini)/.test(norm)) {
      return 'software';
    }
    if (/(gym|gimnasio|basic[- ]?fit|mcfit|vivagym|altafit|strava|sanitas|adeslas|dkv|salud|pilates|crossfit|natacion|fisio)/.test(norm)) {
      return 'salud';
    }
    if (/(fibra|movil|digi|orange|vodafone|movistar|o2|pepephone|lowi|jazztel|masmovil|luz|agua|gas|electricidad|alquiler|comunidad|internet|telefono|parking|garaje)/.test(norm)) {
      return 'hogar';
    }
    if (/(seguro|mapfre|mutua|linea directa|allianz|axa|verti|pelayo|poliza|coche|moto)/.test(norm)) {
      return 'seguros';
    }
    return 'otros';
  }

  function findMatchingSubscriptions(state, subId, nameMatch) {
    const subs = Array.isArray(state.subscriptions) ? state.subscriptions : [];
    if (typeof subId === 'string' && subId.trim()) {
      const exact = subs.find((s) => s.id === subId.trim());
      return exact ? [exact] : [];
    }
    const q = MP.utils.normalizeText(nameMatch || '').trim();
    if (!q) return [];
    const exactName = subs.filter((s) => MP.utils.normalizeText(s.name).trim() === q);
    if (exactName.length > 0) return exactName;

    const words = q.split(/\s+/).filter(Boolean);
    return subs.filter((s) => {
      const hay = MP.utils.normalizeText(s.name);
      return hay.includes(q) || (words.length > 0 && words.every((w) => hay.includes(w)));
    });
  }

  function formatSubMonthLabel(ym) {
    if (MP.subscriptions?.formatYearMonthShort) {
      return MP.subscriptions.formatYearMonthShort(ym);
    }
    return String(ym || '');
  }

  function formatSubIntervalText(intervalMonths, autoRenew) {
    if (MP.subscriptions?.formatIntervalLabel) {
      return MP.subscriptions.formatIntervalLabel(intervalMonths, autoRenew);
    }
    const n = Math.max(1, Math.min(24, Math.round(Number(intervalMonths) || 1)));
    return n === 1 ? 'Mensual' : `Cada ${n} meses`;
  }

  function computeSubscriptionDiff(prevSub, nextSub) {
    const diff = {};
    if (prevSub.name !== nextSub.name) diff.name = { from: prevSub.name, to: nextSub.name };
    if (prevSub.amount !== nextSub.amount) diff.amount = { from: prevSub.amount, to: nextSub.amount };
    if (prevSub.intervalMonths !== nextSub.intervalMonths) {
      diff.intervalMonths = { from: prevSub.intervalMonths, to: nextSub.intervalMonths };
    }
    if (prevSub.startMonth !== nextSub.startMonth) {
      diff.startMonth = { from: prevSub.startMonth, to: nextSub.startMonth };
    }
    if (Boolean(prevSub.autoRenew) !== Boolean(nextSub.autoRenew)) {
      diff.autoRenew = { from: Boolean(prevSub.autoRenew), to: Boolean(nextSub.autoRenew) };
    }
    if (prevSub.category !== nextSub.category) {
      diff.category = { from: getSubCategoryLabel(prevSub.category), to: getSubCategoryLabel(nextSub.category) };
    }
    if (Boolean(prevSub.paused) !== Boolean(nextSub.paused)) {
      diff.paused = { from: Boolean(prevSub.paused), to: Boolean(nextSub.paused) };
    }
    if ((prevSub.notes || '') !== (nextSub.notes || '')) {
      diff.notes = { from: prevSub.notes || '—', to: nextSub.notes || '—' };
    }
    return diff;
  }

  function readSubscriptionsData(state, args = {}, options = {}) {
    const anonymizeNames = Boolean(options?.anonymizeNames);
    const S = MP.subscriptions;
    const nowYm = S?.getCurrentYearMonth ? S.getCurrentYearMonth() : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const rawMes = typeof args.mes === 'string' ? args.mes.trim() : '';
    const hasExplicitMonth = Boolean(rawMes && MP.storage.isValidYearMonth(rawMes));
    const refMonth = hasExplicitMonth ? rawMes : nowYm;

    const allSubs = Array.isArray(state.subscriptions) ? state.subscriptions : [];
    const catFilter = (typeof args.categoria === 'string' && VALID_SUB_CATEGORIES.includes(args.categoria.trim().toLowerCase()))
      ? args.categoria.trim().toLowerCase()
      : '';
    const queryFilter = MP.utils.normalizeText(args.consulta || '').trim();
    const includePaused = args.incluirPausadas !== false;

    const summary = S?.computeSubscriptionsSummary
      ? S.computeSubscriptionsSummary(allSubs, refMonth)
      : { monthlyTotal: 0, annualTotal: 0, currentMonthCashflow: 0, activeCount: 0, pausedCount: 0, expiredCount: 0, totalCount: allSubs.length, byCategory: {}, pctRounded: {} };

    const filtered = allSubs.filter((sub) => {
      if (!sub) return false;
      if (!includePaused && sub.paused) return false;
      if (catFilter && sub.category !== catFilter) return false;
      if (queryFilter) {
        const hay = MP.utils.normalizeText(`${sub.name} ${getSubCategoryLabel(sub.category)}`);
        const words = queryFilter.split(/\s+/).filter(Boolean);
        if (!hay.includes(queryFilter) && !words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });

    const anonNameMap = new Map();
    const getSafeName = (sub, idx) => {
      if (!anonymizeNames) return sub.name;
      if (!anonNameMap.has(sub.id)) {
        anonNameMap.set(sub.id, `Suscripción ${getSubCategoryLabel(sub.category)} #${anonNameMap.size + 1}`);
      }
      return anonNameMap.get(sub.id);
    };

    const itemsOut = filtered.slice(0, 40).map((sub, idx) => {
      const st = S?.getSubscriptionStatusInMonth ? S.getSubscriptionStatusInMonth(sub, refMonth) : null;
      const entry = {
        id: sub.id,
        name: getSafeName(sub, idx),
        category: sub.category,
        categoryLabel: getSubCategoryLabel(sub.category),
        amount: sub.amount,
        intervalMonths: sub.intervalMonths,
        startMonth: sub.startMonth,
        autoRenew: sub.autoRenew !== false,
        paused: Boolean(sub.paused)
      };
      if (st) {
        entry.monthlyEquivalent = st.monthlyEquivalent;
        entry.annualEquivalent = st.annualEquivalent;
        entry.isPaymentMonth = st.isPaymentMonth;
        entry.isCovered = st.isCovered;
        entry.isExpired = st.isExpired;
        if (st.intervalMonths > 1) {
          entry.cycleStart = st.cycleStart;
          entry.cycleEnd = st.cycleEnd;
          entry.monthInCycle = st.monthInCycle;
          entry.totalMonths = st.totalMonths;
        }
        if (st.nextPaymentMonth) entry.nextPaymentMonth = st.nextPaymentMonth;
      }
      // Nunca exponemos notes privadas
      return entry;
    });

    const out = {
      ok: true,
      referenceMonth: refMonth,
      summary: {
        monthlyProratedTotal: summary.monthlyTotal,
        annualEstimatedTotal: summary.annualTotal,
        referenceMonthCashflow: summary.currentMonthCashflow,
        activeCount: summary.activeCount,
        pausedCount: summary.pausedCount,
        expiredCount: summary.expiredCount,
        upcomingCount: summary.upcomingCount || 0,
        byCategoryMonthly: summary.byCategory,
        pctByCategory: summary.pctRounded
      },
      matchedCount: filtered.length,
      returnedCount: itemsOut.length,
      subscriptions: itemsOut
    };

    if (hasExplicitMonth && S?.getMonthBreakdown) {
      const bd = S.getMonthBreakdown(filtered, refMonth);
      out.monthBreakdown = {
        yearMonth: refMonth,
        totalDue: bd.totalDue,
        totalProrated: bd.totalProrated,
        paymentsDue: bd.paymentsDue.map(({ sub, status }, i) => ({
          id: sub.id,
          name: getSafeName(sub, i),
          amount: status.amount,
          monthlyEquivalent: status.monthlyEquivalent,
          intervalMonths: status.intervalMonths,
          cycleEnd: status.cycleEnd
        })),
        coveredFromEarlier: bd.coveredFromEarlier.map(({ sub, status }, i) => ({
          id: sub.id,
          name: getSafeName(sub, i),
          amountPaid: status.amount,
          monthlyEquivalent: status.monthlyEquivalent,
          cycleStart: status.cycleStart,
          cycleEnd: status.cycleEnd,
          monthInCycle: status.monthInCycle,
          totalMonths: status.totalMonths
        }))
      };
    }

    return out;
  }

  function buildCreateSubscriptionProposal(state, args = {}) {
    const name = typeof args.name === 'string' ? args.name.trim().slice(0, 80) : '';
    if (!name) return { ok: false, error: 'Falta el nombre de la suscripción o gasto fijo.' };

    const amount = Number(args.amount);
    if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) {
      return { ok: false, error: 'El importe debe ser un número válido mayor o igual a 0.' };
    }

    const rawInterval = args.intervalMonths !== undefined && args.intervalMonths !== null && args.intervalMonths !== ''
      ? Math.round(Number(args.intervalMonths))
      : 1;
    if (!Number.isFinite(rawInterval) || rawInterval < 1 || rawInterval > 24) {
      return { ok: false, error: 'La periodicidad (intervalMonths) debe estar entre 1 y 24 meses.' };
    }

    const S = MP.subscriptions;
    const defaultYm = S?.getCurrentYearMonth ? S.getCurrentYearMonth() : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const rawStart = typeof args.startMonth === 'string' ? args.startMonth.trim() : '';
    if (rawStart && !MP.storage.isValidYearMonth(rawStart)) {
      return { ok: false, error: 'El mes de inicio (startMonth) debe tener formato YYYY-MM válido (ej: "2026-01").' };
    }
    const startMonth = rawStart || defaultYm;

    const rawCat = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const category = VALID_SUB_CATEGORIES.includes(rawCat) ? rawCat : inferSubscriptionCategory(name);
    const autoRenew = args.autoRenew !== false;
    const notes = typeof args.notes === 'string' ? args.notes.trim().slice(0, 200) : '';

    const normalized = MP.storage.normalizeSubscription({
      id: MP.utils.generateId('sub'),
      name,
      amount: MP.utils.roundMoney(amount),
      intervalMonths: rawInterval,
      startMonth,
      autoRenew,
      category,
      paused: false,
      notes: notes || undefined,
      createdAt: Date.now()
    });

    const periodText = formatSubIntervalText(normalized.intervalMonths, normalized.autoRenew);
    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'sub-create',
        status: 'pending',
        summary: `Añadir ${normalized.name} (${periodText}) · ${MP.utils.formatCurrency(normalized.amount)}`,
        payload: {
          subscription: normalized
        }
      }
    };
  }

  function buildUpdateSubscriptionProposal(state, args = {}, options = {}) {
    const anonymizeNames = Boolean(options?.anonymizeNames);
    const matches = findMatchingSubscriptions(state, args.subId, args.nameMatch);
    if (matches.length === 0) {
      return { ok: false, error: 'No encontré ninguna suscripción que coincida con ese nombre o ID.' };
    }
    if (matches.length > 1) {
      const namesHint = anonymizeNames
        ? ''
        : ` (${matches.slice(0, 4).map((m) => m.name).join(', ')})`;
      return {
        ok: false,
        error: `Hay ${matches.length} suscripciones coincidentes${namesHint}. Pide al usuario que especifique cuál actualizar.`
      };
    }

    const existing = matches[0];
    const updates = args.updates && typeof args.updates === 'object' ? args.updates : {};
    const mergedRaw = { ...existing };

    if (typeof updates.name === 'string' && updates.name.trim()) {
      mergedRaw.name = updates.name.trim().slice(0, 80);
    }
    if (updates.amount !== undefined && updates.amount !== null && updates.amount !== '') {
      const nextAmt = Number(updates.amount);
      if (!Number.isFinite(nextAmt) || nextAmt < 0 || nextAmt > 1e9) {
        return { ok: false, error: 'El nuevo importe debe ser un número válido mayor o igual a 0.' };
      }
      mergedRaw.amount = MP.utils.roundMoney(nextAmt);
    }
    if (updates.intervalMonths !== undefined && updates.intervalMonths !== null && updates.intervalMonths !== '') {
      const nextInt = Math.round(Number(updates.intervalMonths));
      if (!Number.isFinite(nextInt) || nextInt < 1 || nextInt > 24) {
        return { ok: false, error: 'La periodicidad (intervalMonths) debe estar entre 1 y 24 meses.' };
      }
      mergedRaw.intervalMonths = nextInt;
    }
    if (typeof updates.startMonth === 'string' && updates.startMonth.trim()) {
      const nextYm = updates.startMonth.trim();
      if (!MP.storage.isValidYearMonth(nextYm)) {
        return { ok: false, error: 'El mes de pago/inicio debe tener formato YYYY-MM válido.' };
      }
      mergedRaw.startMonth = nextYm;
    }
    if (typeof updates.autoRenew === 'boolean') {
      mergedRaw.autoRenew = updates.autoRenew;
    }
    if (typeof updates.category === 'string' && updates.category.trim()) {
      const nextCat = updates.category.trim().toLowerCase();
      if (!VALID_SUB_CATEGORIES.includes(nextCat)) {
        return { ok: false, error: `Categoría de suscripción inválida. Usa: ${VALID_SUB_CATEGORIES.join(', ')}.` };
      }
      mergedRaw.category = nextCat;
    }
    if (typeof updates.paused === 'boolean') {
      mergedRaw.paused = updates.paused;
    }
    if (typeof updates.notes === 'string') {
      mergedRaw.notes = updates.notes.trim().slice(0, 200) || undefined;
    }

    const normalized = MP.storage.normalizeSubscription(mergedRaw);
    const diff = computeSubscriptionDiff(existing, normalized);
    if (Object.keys(diff).length === 0) {
      return { ok: false, error: 'No hay cambios distintos respecto a la suscripción actual.' };
    }
    const patch = buildObjectPatch(existing, normalized, SUB_PATCH_KEYS);

    let changeDesc = `${Object.keys(diff).length} campo(s) actualizado(s)`;
    if (diff.amount) {
      changeDesc = `${MP.utils.formatCurrency(diff.amount.from)} → ${MP.utils.formatCurrency(diff.amount.to)}`;
    } else if (diff.paused && Object.keys(diff).length === 1) {
      changeDesc = diff.paused.to ? 'Pausar suscripción' : 'Reactivar suscripción';
    } else if (diff.startMonth && Object.keys(diff).length === 1) {
      changeDesc = `Renovar desde ${formatSubMonthLabel(diff.startMonth.to)}`;
    }

    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'sub-update',
        status: 'pending',
        summary: `Actualizar ${existing.name}: ${changeDesc}`,
        payload: {
          subId: existing.id,
          subName: existing.name,
          nextSub: normalized,
          patch
        },
        diff
      }
    };
  }

  function buildDeleteSubscriptionProposal(state, args = {}, options = {}) {
    const anonymizeNames = Boolean(options?.anonymizeNames);
    const matches = findMatchingSubscriptions(state, args.subId, args.nameMatch);
    if (matches.length === 0) {
      return { ok: false, error: 'No encontré ninguna suscripción para eliminar con ese nombre o ID.' };
    }
    if (matches.length > 1) {
      const namesHint = anonymizeNames
        ? ''
        : ` (${matches.slice(0, 4).map((m) => m.name).join(', ')})`;
      return {
        ok: false,
        error: `Hay ${matches.length} suscripciones coincidentes${namesHint}. Especifica cuál eliminar.`
      };
    }
    const target = matches[0];
    return {
      ok: true,
      proposal: {
        id: MP.utils.generateId('act'),
        type: 'sub-delete',
        status: 'pending',
        summary: `Eliminar ${target.name} (${formatSubIntervalText(target.intervalMonths, target.autoRenew)}) · ${MP.utils.formatCurrency(target.amount)}`,
        payload: {
          subId: target.id,
          subName: target.name,
          category: target.category,
          amount: target.amount,
          intervalMonths: target.intervalMonths,
          autoRenew: target.autoRenew !== false
        }
      }
    };
  }

  function rebuildActionFromEditedSubscription(state, action, editedSub) {
    if (!action || !editedSub) return action;
    const normalized = MP.storage.normalizeSubscription(editedSub);

    if (action.type === 'sub-create') {
      action.payload = { subscription: normalized };
      action.summary = `Añadir ${normalized.name} (${formatSubIntervalText(normalized.intervalMonths, normalized.autoRenew)}) · ${MP.utils.formatCurrency(normalized.amount)}`;
      return action;
    }

    if (action.type === 'sub-update') {
      const existing = (state.subscriptions || []).find((s) => s.id === action.payload?.subId);
      const prevNext = action.payload?.nextSub || existing || {};
      const userDelta = buildObjectPatch(prevNext, normalized, SUB_PATCH_KEYS);
      const prevPatch = (action.payload?.patch && typeof action.payload.patch === 'object')
        ? { ...action.payload.patch }
        : (existing ? buildObjectPatch(existing, prevNext, SUB_PATCH_KEYS) : {});
      const nextPatch = { ...prevPatch, ...userDelta };
      if (existing) {
        Object.keys(nextPatch).forEach((k) => {
          const targetVal = nextPatch[k] === null ? undefined : nextPatch[k];
          if (existing[k] === targetVal) delete nextPatch[k];
        });
      }
      const nextDiff = existing ? computeSubscriptionDiff(existing, normalized) : {};
      const diffKeys = Object.keys(nextDiff);
      let changeDesc;
      if (!existing) {
        changeDesc = 'suscripción original no encontrada';
      } else if (nextDiff.amount) {
        changeDesc = `${MP.utils.formatCurrency(nextDiff.amount.from)} → ${MP.utils.formatCurrency(nextDiff.amount.to)}`;
      } else if (nextDiff.paused && diffKeys.length === 1) {
        changeDesc = nextDiff.paused.to ? 'Pausar suscripción' : 'Reactivar suscripción';
      } else if (nextDiff.startMonth && diffKeys.length === 1) {
        changeDesc = `Renovar desde ${formatSubMonthLabel(nextDiff.startMonth.to)}`;
      } else if (diffKeys.length === 0) {
        changeDesc = 'sin cambios respecto al valor actual';
      } else {
        changeDesc = `${diffKeys.length} campo(s) actualizado(s)`;
      }
      action.payload = {
        ...action.payload,
        nextSub: normalized,
        patch: nextPatch
      };
      action.diff = nextDiff;
      action.summary = `Actualizar ${existing?.name || normalized.name}: ${changeDesc}`;
      return action;
    }

    return action;
  }

  function applyProposedAction(state, proposal) {
    if (!proposal || typeof proposal !== 'object') {
      return { ok: false, error: 'Acción inválida.' };
    }

    if (proposal.type === 'create') {
      const item = proposal.payload?.item;
      if (!item || !item.name) return { ok: false, error: 'Datos del nuevo activo incompletos.' };
      const freshItem = MP.storage.normalizeItem({
        ...item,
        id: MP.utils.generateId('item'),
        createdAt: Date.now()
      });
      state.items = [...(state.items || []), freshItem];
      if (freshItem.tag) {
        const builtIns = new Set((MP.utils.TAG_PRESETS[freshItem.category] || []).map((t) => MP.utils.normalizeText(t).trim()));
        const normTag = MP.utils.normalizeText(freshItem.tag).trim();
        if (!builtIns.has(normTag)) {
          if (!state.customTags) state.customTags = {};
          const list = Array.isArray(state.customTags[freshItem.category]) ? state.customTags[freshItem.category] : [];
          if (!list.some((t) => MP.utils.normalizeText(t).trim() === normTag)) {
            state.customTags[freshItem.category] = [...list, freshItem.tag];
          }
        }
      }
      return { ok: true, toast: `Añadido: ${freshItem.name}` };
    }

    if (proposal.type === 'update') {
      const itemId = proposal.payload?.itemId;
      const nextItem = proposal.payload?.nextItem;
      const patch = proposal.payload?.patch;
      const idx = (state.items || []).findIndex((it) => it.id === itemId);
      if (idx === -1 || (!nextItem && !patch)) {
        return { ok: false, error: 'El activo ya no existe en tu patrimonio.' };
      }
      const liveItem = state.items[idx];
      let merged;
      if (patch && typeof patch === 'object') {
        merged = applyObjectPatch(liveItem, patch);
        if (merged.category === 'inversiones') {
          const hasSharesPatch = Object.prototype.hasOwnProperty.call(patch, 'shares');
          const hasUnitPatch = Object.prototype.hasOwnProperty.call(patch, 'unitPrice');
          const hasValuePatch = Object.prototype.hasOwnProperty.call(patch, 'value');
          if ((hasSharesPatch || hasUnitPatch) && !hasValuePatch && merged.shares > 0 && merged.unitPrice > 0) {
            merged.value = MP.utils.roundMoney(merged.shares * merged.unitPrice);
          } else if (hasValuePatch && !hasUnitPatch && merged.shares > 0) {
            if (merged.value > 0) {
              const rawUnit = merged.value / merged.shares;
              const decimals = rawUnit >= 1 ? 4 : 8;
              const roundedUnit = Number(rawUnit.toFixed(decimals));
              merged.unitPrice = roundedUnit > 0 ? roundedUnit : undefined;
            } else {
              delete merged.unitPrice;
            }
          }
        }
      } else {
        merged = { ...nextItem };
      }
      const normalized = MP.storage.normalizeItem({
        ...merged,
        id: liveItem.id,
        createdAt: liveItem.createdAt
      });
      const copy = state.items.slice();
      copy[idx] = normalized;
      state.items = copy;
      if (normalized.tag) {
        const builtIns = new Set((MP.utils.TAG_PRESETS[normalized.category] || []).map((t) => MP.utils.normalizeText(t).trim()));
        const normTag = MP.utils.normalizeText(normalized.tag).trim();
        if (!builtIns.has(normTag)) {
          if (!state.customTags) state.customTags = MP.storage.createEmptyCustomTags();
          const list = Array.isArray(state.customTags[normalized.category]) ? state.customTags[normalized.category] : [];
          if (!list.some((t) => MP.utils.normalizeText(t).trim() === normTag)) {
            state.customTags[normalized.category] = [...list, normalized.tag];
          }
        }
      }
      return { ok: true, toast: `Actualizado: ${normalized.name}` };
    }

    if (proposal.type === 'delete') {
      const itemId = proposal.payload?.itemId;
      const exists = (state.items || []).some((it) => it.id === itemId);
      if (!exists) {
        return { ok: false, error: 'El activo ya había sido eliminado.' };
      }
      state.items = state.items.filter((it) => it.id !== itemId);
      return { ok: true, toast: `Eliminado: ${proposal.payload?.itemName || 'activo'}` };
    }

    if (proposal.type === 'snapshot') {
      const date = proposal.payload?.date || MP.utils.getTodayISO();
      if (!MP.utils.isValidISODate(date) || date > MP.utils.getTodayISO()) {
        return { ok: false, error: 'Fecha de snapshot no válida.' };
      }
      const clonedItems = JSON.parse(JSON.stringify(state.items || []));
      const totals = MP.storage.computeTotalsFromItems(clonedItems);
      const snap = {
        id: MP.utils.generateId('snap'),
        date,
        totalNet: totals.totalNet,
        totalAssets: totals.totalAssets,
        totalLiabilities: totals.totalLiabilities,
        details: {
          cuentas: totals.cuentas,
          inversiones: totals.inversiones,
          otros: totals.otros,
          vivienda: totals.vivienda,
          pasivos: totals.pasivosPagar,
          pasivosPagar: totals.pasivosPagar,
          pasivosCobrar: totals.pasivosCobrar
        },
        groupOverrides: JSON.parse(JSON.stringify(state.groupOverrides || {})),
        items: clonedItems
      };
      const filtered = (state.snapshots || []).filter((s) => s.date !== date);
      state.snapshots = MP.storage.sortSnapshotsDesc([snap, ...filtered]);
      return { ok: true, toast: `Snapshot del ${MP.utils.formatDateES(date)} guardado.` };
    }

    if (proposal.type === 'bulk-dates') {
      const targetDate = proposal.payload?.date;
      const idSet = new Set(Array.isArray(proposal.payload?.itemIds) ? proposal.payload.itemIds : []);
      if (!MP.utils.isValidISODate(targetDate) || targetDate > MP.utils.getTodayISO() || idSet.size === 0) {
        return { ok: false, error: 'Datos de actualización de fechas no válidos.' };
      }
      let updatedCount = 0;
      state.items = (state.items || []).map((it) => {
        if (!it || !idSet.has(it.id)) return it;
        updatedCount += 1;
        return MP.storage.normalizeItem({ ...it, date: targetDate });
      });
      if (updatedCount === 0) {
        return { ok: false, error: 'Ninguno de los activos seleccionados sigue existiendo.' };
      }
      return { ok: true, toast: `Fecha actualizada a ${MP.utils.formatDateES(targetDate)} en ${updatedCount} activo${updatedCount === 1 ? '' : 's'}.` };
    }

    if (proposal.type === 'goal') {
      const title = typeof proposal.payload?.title === 'string' && proposal.payload.title.trim()
        ? proposal.payload.title.trim().slice(0, 60)
        : (state.goal?.title || 'Objetivo de Patrimonio');
      const target = Number(proposal.payload?.target);
      if (!Number.isFinite(target) || target <= 0 || target > 1e12) {
        return { ok: false, error: 'Importe objetivo no válido.' };
      }
      state.goal = { title, target: MP.utils.roundMoney(target) };
      return { ok: true, toast: `Objetivo actualizado: ${MP.utils.formatCurrency(state.goal.target)}.` };
    }

    if (proposal.type === 'bulk-update') {
      const entries = Array.isArray(proposal.payload?.entries) ? proposal.payload.entries : [];
      if (entries.length === 0) return { ok: false, error: 'Lote de cambios vacío.' };
      const byId = new Map(entries.map((e) => [e.itemId, e.nextItem]));
      let updatedCount = 0;
      state.items = (state.items || []).map((it) => {
        if (!it || !byId.has(it.id)) return it;
        updatedCount += 1;
        return MP.storage.normalizeItem({ ...it, ...byId.get(it.id), id: it.id, createdAt: it.createdAt });
      });
      if (updatedCount === 0) return { ok: false, error: 'No se encontraron los activos del lote.' };
      return { ok: true, toast: `${updatedCount} activo${updatedCount === 1 ? '' : 's'} actualizado${updatedCount === 1 ? '' : 's'}.` };
    }

    if (proposal.type === 'folder') {
      const { groupKey, name, logoQuery, reset } = proposal.payload || {};
      if (!groupKey) return { ok: false, error: 'Carpeta inválida.' };
      if (!state.groupOverrides) state.groupOverrides = {};
      if (reset) {
        delete state.groupOverrides[groupKey];
        return { ok: true, toast: 'Carpeta restablecida a valores automáticos.' };
      }
      const prev = state.groupOverrides[groupKey] || {};
      const next = {};
      const finalName = name || prev.name || '';
      const finalLogo = logoQuery || prev.logoQuery || '';
      if (finalName) next.name = finalName;
      if (finalLogo) next.logoQuery = finalLogo;
      state.groupOverrides[groupKey] = next;
      return { ok: true, toast: 'Carpeta personalizada.' };
    }

    if (proposal.type === 'tag') {
      const { accion, category, tag } = proposal.payload || {};
      if (!VALID_CATEGORIES.includes(category) || !tag) return { ok: false, error: 'Etiqueta inválida.' };
      if (!state.customTags) state.customTags = MP.storage.createEmptyCustomTags();
      const norm = MP.utils.normalizeText(tag).trim();
      const list = Array.isArray(state.customTags[category]) ? state.customTags[category] : [];
      if (accion === 'crear') {
        if (!list.some((t) => MP.utils.normalizeText(t).trim() === norm)) {
          state.customTags[category] = [...list, tag];
        }
        return { ok: true, toast: `Etiqueta «${tag}» creada.` };
      }
      const linkedCount = countLinkedCustomTagItems(state, category, norm);
      if (linkedCount > 0) {
        return {
          ok: false,
          error: `No puedes eliminar «${tag}»: tiene ${linkedCount} ${linkedCount === 1 ? 'elemento vinculado' : 'elementos vinculados'}.`
        };
      }
      state.customTags[category] = list.filter((t) => MP.utils.normalizeText(t).trim() !== norm);
      if (state.groupOverrides && typeof state.groupOverrides === 'object') {
        if (category === 'pasivos') {
          delete state.groupOverrides[`pasivos::${norm}::pagar`];
          delete state.groupOverrides[`pasivos::${norm}::cobrar`];
        } else {
          delete state.groupOverrides[`${category}::${norm}`];
        }
      }
      return { ok: true, toast: `Etiqueta «${tag}» eliminada.` };
    }

    if (proposal.type === 'sub-create') {
      const sub = proposal.payload?.subscription;
      if (!sub || !sub.name) return { ok: false, error: 'Datos de la nueva suscripción incompletos.' };
      const freshSub = MP.storage.normalizeSubscription({
        ...sub,
        id: MP.utils.generateId('sub'),
        createdAt: Date.now()
      });
      state.subscriptions = [...(state.subscriptions || []), freshSub];
      return { ok: true, toast: `Suscripción añadida: ${freshSub.name}` };
    }

    if (proposal.type === 'sub-update') {
      const subId = proposal.payload?.subId;
      const nextSub = proposal.payload?.nextSub;
      const patch = proposal.payload?.patch;
      const list = Array.isArray(state.subscriptions) ? state.subscriptions : [];
      const idx = list.findIndex((s) => s.id === subId);
      if (idx === -1 || (!nextSub && !patch)) {
        return { ok: false, error: 'La suscripción ya no existe.' };
      }
      const liveSub = list[idx];
      const merged = (patch && typeof patch === 'object')
        ? applyObjectPatch(liveSub, patch)
        : { ...nextSub };

      let nextPastCycles = liveSub.pastCycles;
      const S = MP.subscriptions;
      if (
        S?.toMonthIndex &&
        !liveSub.paused &&
        liveSub.autoRenew === false &&
        MP.storage.isValidYearMonth(liveSub.startMonth) &&
        MP.storage.isValidYearMonth(merged.startMonth)
      ) {
        const nowYm = S.getCurrentYearMonth ? S.getCurrentYearMonth() : '';
        const nowIdx = S.toMonthIndex(nowYm);
        const existingStartIdx = S.toMonthIndex(liveSub.startMonth);
        const existingInterval = Math.max(1, Math.min(24, Math.round(Number(liveSub.intervalMonths) || 1)));
        const existingEndIdx = existingStartIdx + existingInterval - 1;
        const nextStartIdx = S.toMonthIndex(merged.startMonth);
        if (
          Number.isFinite(existingStartIdx) &&
          Number.isFinite(nextStartIdx) &&
          (!Number.isFinite(nowIdx) || existingStartIdx <= nowIdx) &&
          existingEndIdx < nextStartIdx
        ) {
          const prevCycles = Array.isArray(liveSub.pastCycles) ? liveSub.pastCycles.slice() : [];
          if (!prevCycles.some((c) => c && c.startMonth === liveSub.startMonth)) {
            prevCycles.push({
              startMonth: liveSub.startMonth,
              intervalMonths: existingInterval,
              amount: liveSub.amount
            });
          }
          nextPastCycles = prevCycles;
        }
      }

      const normalized = MP.storage.normalizeSubscription({
        ...merged,
        id: liveSub.id,
        createdAt: liveSub.createdAt,
        pastCycles: nextPastCycles
      });
      const copy = list.slice();
      copy[idx] = normalized;
      state.subscriptions = copy;
      return { ok: true, toast: `Suscripción actualizada: ${normalized.name}` };
    }

    if (proposal.type === 'sub-delete') {
      const subId = proposal.payload?.subId;
      const list = Array.isArray(state.subscriptions) ? state.subscriptions : [];
      if (!list.some((s) => s.id === subId)) {
        return { ok: false, error: 'La suscripción ya había sido eliminada.' };
      }
      state.subscriptions = list.filter((s) => s.id !== subId);
      return { ok: true, toast: `Suscripción eliminada: ${proposal.payload?.subName || 'suscripción'}` };
    }

    return { ok: false, error: 'Tipo de acción no soportado.' };
  }

  // =========================================================================
  // Declaraciones de herramientas para Gemini Function Calling (bajo demanda)
  // =========================================================================
  function getToolDeclarations({ allowReadPortfolio = true, allowActions = true } = {}) {
    const declarations = [
      {
        name: 'calcular_expresion',
        description: 'Evalúa de forma exacta cualquier expresión matemática (+, -, *, /, ^, paréntesis, sqrt, pow, log, ln, log10, abs, round, min, max). Úsala siempre para porcentajes, interés compuesto, CAGR, rebalanceos o cuotas.',
        parameters: {
          type: 'OBJECT',
          properties: {
            expresion: {
              type: 'STRING',
              description: 'Expresión matemática usando punto decimal, ej: "(2^(1/3) - 1) * 100" o "(0.07 * 100000 - 2000) / (1 - 0.07)"'
            },
            descripcion: {
              type: 'STRING',
              description: 'Breve descripción de qué calcula esta fórmula'
            }
          },
          required: ['expresion']
        }
      }
    ];

    if (allowReadPortfolio) {
      declarations.push(
        {
          name: 'consultar_resumen_totales',
          description: 'Lee únicamente los totales globales, porcentajes por categoría, lista de etiquetas usadas y objetivo de patrimonio (sin nombres de activos). Úsala solo cuando el usuario pregunte por su patrimonio o necesites el total para un cálculo.',
          parameters: {
            type: 'OBJECT',
            properties: {}
          }
        },
        {
          name: 'buscar_activos',
          description: 'Lee únicamente los activos que coincidan con una categoría, etiqueta o búsqueda concreta (sin notas privadas ni referencias catastrales). IMPORTANTE: cuando busques por nombre, banco o marca/gestora (ej. "vanguard", "ishares", "apple", "bbva"), usa SOLO "consulta" SIN rellenar "etiqueta" para encontrar todas las posiciones de esa marca aunque estén en etiquetas o carpetas distintas (ej. ETF y Fondo indexado). Filtra siempre al mínimo imprescindible para respetar la privacidad.',
          parameters: {
            type: 'OBJECT',
            properties: {
              categoria: {
                type: 'STRING',
                enum: VALID_CATEGORIES,
                description: 'Categoría opcional para limitar la búsqueda'
              },
              etiqueta: {
                type: 'STRING',
                description: 'Etiqueta opcional (ej: "Oro", "ETF", "Criptomoneda", "Hipoteca"). NO la rellenes al buscar por marca o nombre.'
              },
              consulta: {
                type: 'STRING',
                description: 'Texto corto de búsqueda por nombre, marca o ticker (ej: "vanguard", "ishares", "BBVA", "Rolex")'
              },
              actualizadoAntesDe: {
                type: 'STRING',
                description: 'Fecha ISO YYYY-MM-DD opcional para filtrar solo activos cuya última fecha de actualización sea anterior a esa fecha'
              }
            }
          }
        },
        {
          name: 'consultar_historico',
          description: 'Lee los últimos snapshots históricos (fecha, balance neto y totales por categoría) para analizar evolución temporal.',
          parameters: {
            type: 'OBJECT',
            properties: {
              limite: {
                type: 'INTEGER',
                description: 'Número de snapshots recientes a leer (1 a 12, por defecto 6)'
              }
            }
          }
        },
        {
          name: 'consultar_suscripciones',
          description: 'Lee las suscripciones y gastos fijos recurrentes o bonos (1 a 24 meses): coste mensual prorrateado, coste anual estimado, estado de vigencia y cobros/cubiertos de un mes concreto (sin notas privadas). Úsala cuando el usuario pregunte cuánto gasta en suscripciones o qué le toca pagar en un mes.',
          parameters: {
            type: 'OBJECT',
            properties: {
              categoria: {
                type: 'STRING',
                enum: VALID_SUB_CATEGORIES,
                description: 'Categoría opcional de suscripción (streaming, software, salud, hogar, seguros, otros)'
              },
              consulta: {
                type: 'STRING',
                description: 'Texto corto de búsqueda por nombre (ej: "netflix", "gimnasio", "seguro")'
              },
              mes: {
                type: 'STRING',
                description: 'Mes concreto YYYY-MM (ej: "2026-01") para obtener cobros reales y pagos cubiertos en ese mes'
              },
              incluirPausadas: {
                type: 'BOOLEAN',
                description: 'Si incluir suscripciones pausadas (por defecto true)'
              }
            }
          }
        }
      );
    }

    if (allowActions) {
      const ITEM_UPDATE_PROPS = {
        name: { type: 'STRING', description: 'Nuevo nombre' },
        category: { type: 'STRING', enum: VALID_CATEGORIES, description: 'Cambiar de categoría' },
        value: { type: 'NUMBER', description: 'Nuevo importe actual en euros' },
        tag: { type: 'STRING', description: 'Nueva etiqueta ("" para volver a Auto)' },
        notes: { type: 'STRING', description: 'Nota del activo hasta 300 caracteres ("" para borrar)' },
        date: { type: 'STRING', description: 'Nueva fecha YYYY-MM-DD (<= hoy)' },
        originalCost: { type: 'NUMBER', description: 'Coste / importe original invertido (no en cuentas/pasivos)' },
        ticker: { type: 'STRING', description: 'Ticker bursátil (solo inversiones)' },
        shares: { type: 'NUMBER', description: 'Acciones / unidades (solo inversiones)' },
        unitPrice: { type: 'NUMBER', description: 'Precio unitario en euros (solo inversiones)' },
        direction: { type: 'STRING', enum: ['pagar', 'cobrar'], description: 'Dirección deuda (solo pasivos)' },
        paymentFrequency: { type: 'STRING', enum: ['semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual', 'unico'], description: 'Periodicidad cuota (solo pasivos)' },
        installmentAmount: { type: 'NUMBER', description: 'Importe cuota periódica (solo pasivos)' },
        interestRate: { type: 'NUMBER', description: 'Interés TAE % (solo pasivos)' },
        originalDebt: { type: 'NUMBER', description: 'Importe original de la deuda (solo pasivos)' },
        dueDate: { type: 'STRING', description: 'Fecha vencimiento YYYY-MM-DD (solo pasivos)' },
        location: { type: 'STRING', description: 'Ubicación / ciudad (solo vivienda)' },
        cadastralRef: { type: 'STRING', description: 'Referencia catastral (solo vivienda)' },
        areaSqm: { type: 'NUMBER', description: 'Superficie en m² (solo vivienda)' },
        ownershipPct: { type: 'NUMBER', description: 'Porcentaje de propiedad 1-100 (solo vivienda)' },
        monthlyRent: { type: 'NUMBER', description: 'Alquiler mensual en euros (solo vivienda)' },
        annualExpenses: { type: 'NUMBER', description: 'Gastos anuales IBI/comunidad en euros (solo vivienda)' },
        purchaseYear: { type: 'INTEGER', description: 'Año de compra 1900-2100 (solo vivienda)' },
        groupByTag: { type: 'BOOLEAN', description: 'Agrupar por etiqueta en carpeta' },
        includeInPortfolio: { type: 'BOOLEAN', description: 'Incluir en el peso de cartera' }
      };

      declarations.push(
        {
          name: 'proponer_crear_activo',
          description: 'Propone añadir un nuevo activo o deuda con todos sus campos opcionales (notas, vivienda, inversión o pasivos). El usuario verá una tarjeta editable para confirmarlo antes de guardarlo. Si ya te dio los datos, llama directamente SIN leer su patrimonio.',
          parameters: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING', description: 'Nombre del activo o cuenta (ej: "Sabadell Cuenta")' },
              category: { type: 'STRING', enum: VALID_CATEGORIES, description: 'Categoría del activo' },
              value: { type: 'NUMBER', description: 'Importe actual en euros (>= 0; en inversiones puede calcularse de shares * unitPrice)' },
              tag: { type: 'STRING', description: 'Etiqueta opcional (ej: "Cuenta corriente", "ETF", "Oro", o nueva personalizada)' },
              notes: { type: 'STRING', description: 'Nota opcional del activo (ej: "Cuenta Ultra 5% interés", máx. 300 caracteres)' },
              date: { type: 'STRING', description: 'Fecha YYYY-MM-DD opcional (<= hoy, por defecto hoy)' },
              direction: { type: 'STRING', enum: ['pagar', 'cobrar'], description: 'Solo para pasivos: pagar o cobrar' },
              originalCost: { type: 'NUMBER', description: 'Importe invertido original (opcional, no en cuentas/pasivos)' },
              ticker: { type: 'STRING', description: 'Ticker bursátil opcional (solo inversiones)' },
              shares: { type: 'NUMBER', description: 'Número de participaciones/acciones (solo inversiones)' },
              unitPrice: { type: 'NUMBER', description: 'Precio unitario en euros (solo inversiones)' },
              installmentAmount: { type: 'NUMBER', description: 'Cuota periódica en euros (solo pasivos)' },
              paymentFrequency: { type: 'STRING', enum: ['semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual', 'unico'] },
              interestRate: { type: 'NUMBER', description: 'Interés TAE % (solo pasivos)' },
              originalDebt: { type: 'NUMBER', description: 'Deuda original total (solo pasivos)' },
              dueDate: { type: 'STRING', description: 'Fecha fin YYYY-MM-DD (solo pasivos)' },
              location: { type: 'STRING', description: 'Ubicación / ciudad (solo vivienda)' },
              cadastralRef: { type: 'STRING', description: 'Referencia catastral (solo vivienda)' },
              areaSqm: { type: 'NUMBER', description: 'Superficie en m² (solo vivienda)' },
              ownershipPct: { type: 'NUMBER', description: 'Porcentaje de propiedad 1-100 (solo vivienda)' },
              monthlyRent: { type: 'NUMBER', description: 'Alquiler mensual en euros (solo vivienda)' },
              annualExpenses: { type: 'NUMBER', description: 'Gastos anuales IBI/comunidad en euros (solo vivienda)' },
              purchaseYear: { type: 'INTEGER', description: 'Año de compra 1900-2100 (solo vivienda)' },
              groupByTag: { type: 'BOOLEAN', description: 'Si agrupar por etiqueta (por defecto true)' },
              includeInPortfolio: { type: 'BOOLEAN', description: 'Si cuenta en el peso de cartera (inversiones/otros/vivienda)' }
            },
            required: ['name', 'category', 'value']
          }
        },
        {
          name: 'proponer_actualizar_activo',
          description: 'Propone actualizar cualquier campo de un activo existente (incluyendo notas, categoría, vivienda, inversión o pasivos). Muestra tarjeta editable de confirmación antes de guardar.',
          parameters: {
            type: 'OBJECT',
            properties: {
              itemId: { type: 'STRING', description: 'ID exacto del activo si ya se consultó con buscar_activos' },
              nameMatch: { type: 'STRING', description: 'Nombre del activo a actualizar si no tienes itemId' },
              updates: {
                type: 'OBJECT',
                properties: ITEM_UPDATE_PROPS
              }
            },
            required: ['updates']
          }
        },
        {
          name: 'proponer_actualizar_fechas',
          description: 'Actualiza en bloque la fecha de última actualización de varios o todos los activos desactualizados (sin crear snapshot). Úsala SIEMPRE que el usuario pida poner los elementos/activos a fecha de hoy o actualizar fechas antiguas.',
          parameters: {
            type: 'OBJECT',
            properties: {
              fecha: { type: 'STRING', description: 'Fecha destino YYYY-MM-DD (por defecto hoy)' },
              soloAnterioresA: { type: 'STRING', description: 'Fecha YYYY-MM-DD límite (por defecto igual a fecha: solo actualiza los que tengan fecha anterior)' },
              categoria: { type: 'STRING', enum: VALID_CATEGORIES, description: 'Categoría opcional si solo quiere una categoría' },
              itemIds: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Lista opcional de IDs concretos' }
            }
          }
        },
        {
          name: 'proponer_actualizar_objetivo',
          description: 'Propone cambiar la meta/objetivo de patrimonio (título y/o importe objetivo en euros).',
          parameters: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING', description: 'Nuevo título del objetivo (opcional)' },
              target: { type: 'NUMBER', description: 'Nuevo importe objetivo en euros (> 0)' }
            }
          }
        },
        {
          name: 'proponer_actualizar_lote',
          description: 'Propone actualizar varios activos existentes a la vez (máx. 20), desplegando una tarjeta editable individual por cada activo y un botón de aprobar todas.',
          parameters: {
            type: 'OBJECT',
            properties: {
              cambios: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    itemId: { type: 'STRING' },
                    nameMatch: { type: 'STRING' },
                    updates: {
                      type: 'OBJECT',
                      properties: ITEM_UPDATE_PROPS
                    }
                  },
                  required: ['updates']
                }
              }
            },
            required: ['cambios']
          }
        },
        {
          name: 'proponer_personalizar_carpeta',
          description: 'Propone renombrar una carpeta de agrupación, cambiarle el logo (ej: "Trade Republic", "MyInvestor", "Oro") o restablecerla.',
          parameters: {
            type: 'OBJECT',
            properties: {
              categoria: { type: 'STRING', enum: VALID_CATEGORIES },
              etiqueta: { type: 'STRING', description: 'Etiqueta original de la carpeta (ej: "ETF", "Fondo indexado", "Hipoteca")' },
              direccion: { type: 'STRING', enum: ['pagar', 'cobrar'], description: 'Solo para pasivos: dirección de la carpeta (pagar o cobrar)' },
              nombre: { type: 'STRING', description: 'Nombre visible nuevo (opcional)' },
              logoQuery: { type: 'STRING', description: 'Marca o palabra clave para el logo (opcional)' },
              restablecer: { type: 'BOOLEAN', description: 'true para volver a nombre y logo automáticos' }
            },
            required: ['categoria', 'etiqueta']
          }
        },
        {
          name: 'proponer_gestionar_etiqueta',
          description: 'Propone crear o eliminar una etiqueta personalizada en una categoría.',
          parameters: {
            type: 'OBJECT',
            properties: {
              accion: { type: 'STRING', enum: ['crear', 'eliminar'] },
              categoria: { type: 'STRING', enum: VALID_CATEGORIES },
              etiqueta: { type: 'STRING' }
            },
            required: ['accion', 'categoria', 'etiqueta']
          }
        },
        {
          name: 'proponer_eliminar_activo',
          description: 'Propone eliminar un activo o deuda existente (muestra tarjeta roja de confirmación antes de borrar).',
          parameters: {
            type: 'OBJECT',
            properties: {
              itemId: { type: 'STRING', description: 'ID exacto del activo si se conoce' },
              nameMatch: { type: 'STRING', description: 'Nombre del activo a eliminar' }
            }
          }
        },
        {
          name: 'proponer_guardar_snapshot',
          description: 'Propone guardar una foto (snapshot) del patrimonio en el histórico. Úsala SOLO cuando el usuario pida explícitamente guardar un snapshot, foto o registro histórico (NUNCA para actualizar fechas de activos).',
          parameters: {
            type: 'OBJECT',
            properties: {
              date: { type: 'STRING', description: 'Fecha YYYY-MM-DD (por defecto hoy)' }
            }
          }
        },
        {
          name: 'proponer_crear_suscripcion',
          description: 'Propone añadir una nueva suscripción, gasto fijo recurrente o bono periódico de 1 a 24 meses (ej: Netflix mensual, gimnasio 200 € cada 6 meses, seguro anual). Muestra tarjeta editable de confirmación antes de guardar. Si el usuario ya te dio los datos, llama directamente SIN consultar datos previos.',
          parameters: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING', description: 'Nombre del servicio o gasto fijo (ej: "Netflix", "Gimnasio Basic-Fit", "Seguro Coche")' },
              amount: { type: 'NUMBER', description: 'Importe del pago en euros (>= 0)' },
              intervalMonths: { type: 'INTEGER', description: 'Periodicidad o duración en meses (1 a 24; 1=mensual, 3=trimestral, 6=semestral, 12=anual)' },
              startMonth: { type: 'STRING', description: 'Mes de pago o inicio en formato YYYY-MM (por defecto el mes actual)' },
              autoRenew: { type: 'BOOLEAN', description: 'true si se renueva automáticamente cada N meses; false si es un bono o pago manual con vigencia limitada' },
              category: { type: 'STRING', enum: VALID_SUB_CATEGORIES, description: 'Categoría (streaming, software, salud, hogar, seguros, otros)' },
              notes: { type: 'STRING', description: 'Nota opcional hasta 200 caracteres (ej: "Compartido", "Cuenta BBVA")' }
            },
            required: ['name', 'amount']
          }
        },
        {
          name: 'proponer_actualizar_suscripcion',
          description: 'Propone modificar una suscripción o gasto fijo existente: cambiar importe, periodicidad (1-24 meses), mes de inicio/renovación, categoría, pasar a bono manual o pausar/reactivar (paused: true/false). Muestra tarjeta editable antes de guardar.',
          parameters: {
            type: 'OBJECT',
            properties: {
              subId: { type: 'STRING', description: 'ID exacto de la suscripción si se consultó previamente' },
              nameMatch: { type: 'STRING', description: 'Nombre de la suscripción a actualizar si no tienes subId' },
              updates: {
                type: 'OBJECT',
                properties: {
                  name: { type: 'STRING', description: 'Nuevo nombre' },
                  amount: { type: 'NUMBER', description: 'Nuevo importe en euros' },
                  intervalMonths: { type: 'INTEGER', description: 'Nueva periodicidad en meses (1-24)' },
                  startMonth: { type: 'STRING', description: 'Nuevo mes de pago/inicio YYYY-MM (útil también para renovar un bono)' },
                  autoRenew: { type: 'BOOLEAN', description: 'true para renovación automática; false para bono/pago manual' },
                  category: { type: 'STRING', enum: VALID_SUB_CATEGORIES, description: 'Nueva categoría' },
                  paused: { type: 'BOOLEAN', description: 'true para pausar la suscripción; false para reactivarla' },
                  notes: { type: 'STRING', description: 'Nueva nota ("" para borrarla)' }
                }
              }
            },
            required: ['updates']
          }
        },
        {
          name: 'proponer_eliminar_suscripcion',
          description: 'Propone eliminar una suscripción o gasto fijo existente (muestra tarjeta roja de confirmación antes de borrar).',
          parameters: {
            type: 'OBJECT',
            properties: {
              subId: { type: 'STRING', description: 'ID exacto de la suscripción si se conoce' },
              nameMatch: { type: 'STRING', description: 'Nombre de la suscripción a eliminar' }
            }
          }
        }
      );
    }

    return declarations;
  }

  function buildSystemInstruction({ allowReadPortfolio = true, allowActions = true, anonymizeNames = false } = {}) {
    const rules = [
      `Eres el asistente financiero personal de MiPatrimonio. Fecha de hoy: ${MP.utils.getTodayISO()}.`,
      'Responde siempre en español de España, de forma clara, concisa y práctica. Formatea importes en euros como 1.234,56 €.',
      'PRIVACIDAD MÍNIMA (REGLA CRÍTICA): por defecto NO conoces el patrimonio del usuario. NO llames a herramientas de lectura si no las necesitas.',
      '- Si el usuario pide crear una cuenta o activo nuevo con datos que ya te da (ej. "añade cuenta Sabadell con 1200 €"), llama directamente a proponer_crear_activo SIN leer su patrimonio.',
      '- Si el usuario pide una fórmula pura (ej. "rentabilidad para duplicar en 3 años"), usa solo calcular_expresion SIN leer su patrimonio.',
      '- Si el usuario pregunta por su cartera o un activo concreto, consulta SOLO lo estrictamente necesario (totales y/o el filtro exacto en buscar_activos).',
      'Usa siempre calcular_expresion para cálculos matemáticos (porcentajes, rebalanceos donde al aportar dinero nuevo también crece el total, CAGR, interés compuesto, cuotas).',
      'REGLAS DE HERRAMIENTAS DE CAMBIO:',
      '- MÚLTIPLES ELEMENTOS EN UN SOLO TURNO: si el usuario pide crear, actualizar o modificar varios elementos a la vez (ej. "crea 3 cuentas..."), emite TODAS las llamadas proponer_* juntas en el MISMO turno. NUNCA vayas de 1 en 1 ni digas "confirma esta y te creo las siguientes".',
      '- DESAMBIGUACIÓN OBLIGATORIA: si el usuario hace una petición ambigua (ej. "sube mi cuenta 500 €", "actualiza vanguard a 60k", "actualiza ishares a 100k", "añade 500 € de dividendo") y existen 2 o más cuentas/activos coincidentes, NO elijas uno al azar ni emitas ninguna tarjeta todavía. Lista brevemente las opciones coincidentes con su importe actual y pregunta al usuario cuál quiere modificar.',
      '- CONTEXTO FINANCIERO Y CIFRAS: si el usuario pregunta "¿cuánto sería al año?" o "teniendo en cuenta mis saldos" tras hablar de un bloque concreto (por ejemplo, Inversiones), mantén el foco en ESE mismo bloque sin saltar al patrimonio total ni a la meta, mostrando tanto el porcentaje (%) como el importe aproximado en euros al año.',
      '- BORRADOS MASIVOS PROHIBIDOS: nunca propongas eliminar todo el patrimonio ni una categoría entera de golpe (ni emitas tarjetas parciales para borrar una categoría entera). Indica al usuario que puede usar Ajustes → Restablecer datos o especificar qué activos concretos desea borrar.',
      '- Si el usuario pide actualizar la fecha de activos/elementos a hoy, usa SIEMPRE proponer_actualizar_fechas (NUNCA proponer_guardar_snapshot).',
      '- Usa proponer_guardar_snapshot SOLO si pide explícitamente guardar un snapshot, foto o histórico.',
      '- Si pide cambiar su meta/objetivo de patrimonio, usa proponer_actualizar_objetivo.',
      '- SUSCRIPCIONES Y GASTOS FIJOS: los servicios periódicos (Netflix, Spotify, IA, fibra, seguros anuales, bonos de gimnasio cada N meses) se gestionan SIEMPRE con consultar_suscripciones y proponer_*_suscripcion (NUNCA como activos ni pasivos). No alteran el balance neto ni los snapshots. Para pausar, reactivar o renovar una suscripción usa proponer_actualizar_suscripcion.',
      '- Si el usuario pide crear o cambiar varias suscripciones a la vez, emite todas las llamadas proponer_*_suscripcion juntas en el MISMO turno.',
      '- Si en el historial previo aparece [Estado de propuestas: ...], ten en cuenta qué tarjetas ya fueron confirmadas o descartadas por el usuario.',
      '- NUNCA digas al usuario que pulse «Confirmar» en una tarjeta si NO has invocado realmente una herramienta proponer_* en este mismo turno.'
    ];
    if (!allowReadPortfolio) {
      rules.push('El usuario ha desactivado el permiso de lectura de su patrimonio: no puedes consultar sus datos actuales, indícaselo amablemente si te los pide.');
    }
    if (!allowActions) {
      rules.push('El usuario ha desactivado el permiso de proponer cambios (modo solo consulta): indícaselo si te pide añadir, editar o borrar activos.');
    }
    if (anonymizeNames) {
      rules.push('El modo de nombres anonimizados está activo: verás etiquetas genéricas en lugar de nombres de bancos o ubicaciones.');
    }
    return rules.join('\n');
  }

  function executeToolCall(name, args, state, options = {}) {
    const allowReadPortfolio = options.allowReadPortfolio !== false;
    const allowActions = options.allowActions !== false;
    const anonymizeNames = Boolean(options.anonymizeNames);

    if (name === 'calcular_expresion') {
      const res = evaluateMathExpression(args?.expresion);
      return {
        response: res,
        accessedScope: null,
        proposal: null
      };
    }

    if (name === 'consultar_resumen_totales') {
      if (!allowReadPortfolio) {
        return { response: { ok: false, error: 'Permiso de lectura del patrimonio desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      return {
        response: readSummaryTotals(state, { anonymizeNames }),
        accessedScope: 'Totales',
        proposal: null
      };
    }

    if (name === 'buscar_activos') {
      if (!allowReadPortfolio) {
        return { response: { ok: false, error: 'Permiso de lectura del patrimonio desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = searchPortfolioItems(state, args, { anonymizeNames });
      const scopeParts = [];
      if (args?.etiqueta) scopeParts.push(String(args.etiqueta).trim());
      else if (args?.categoria) scopeParts.push(getCategoryLabel(String(args.categoria).trim().toLowerCase()));
      else if (args?.consulta) scopeParts.push(`"${String(args.consulta).trim().slice(0, 24)}"`);
      else scopeParts.push(`${res.matchedCount} activos`);
      return {
        response: res,
        accessedScope: scopeParts.join(' · '),
        proposal: null
      };
    }

    if (name === 'consultar_historico') {
      if (!allowReadPortfolio) {
        return { response: { ok: false, error: 'Permiso de lectura del patrimonio desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = readHistorySnapshots(state, args);
      return {
        response: res,
        accessedScope: `Histórico (${res.snapshots.length})`,
        proposal: null
      };
    }

    if (name === 'proponer_crear_activo') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildCreateProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
          : { ok: false, error: res.error },
        accessedScope: null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_actualizar_activo') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildUpdateProposal(state, args, { anonymizeNames });
      return {
        response: res.ok
          ? {
            ok: true,
            pendingConfirmation: true,
            summary: anonymizeNames ? 'Actualización propuesta (pendiente de confirmación del usuario).' : res.proposal.summary
          }
          : { ok: false, error: res.error },
        accessedScope: res.ok ? `1 activo (${res.proposal.payload.itemName})` : null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_eliminar_activo') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildDeleteProposal(state, args, { anonymizeNames });
      return {
        response: res.ok
          ? {
            ok: true,
            pendingConfirmation: true,
            summary: anonymizeNames ? 'Eliminación propuesta (pendiente de confirmación del usuario).' : res.proposal.summary
          }
          : { ok: false, error: res.error },
        accessedScope: res.ok ? `1 activo (${res.proposal.payload.itemName})` : null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_guardar_snapshot') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildSnapshotProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
          : { ok: false, error: res.error },
        accessedScope: 'Totales',
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_actualizar_fechas') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildBulkDatesProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary, count: res.proposal.payload.count }
          : { ok: false, error: res.error },
        accessedScope: res.ok ? `${res.proposal.payload.count} activos (fechas)` : null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_actualizar_objetivo') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildGoalProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
          : { ok: false, error: res.error },
        accessedScope: 'Objetivo',
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_actualizar_lote') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildBulkUpdateProposal(state, args, { anonymizeNames });
      return {
        response: res.ok
          ? {
            ok: true,
            pendingConfirmation: true,
            count: res.proposals.length,
            summaries: anonymizeNames
              ? res.proposals.map((_, idx) => `Actualización #${idx + 1} propuesta`)
              : res.proposals.map((p) => p.summary)
          }
          : { ok: false, error: res.error },
        accessedScope: res.ok ? `${res.proposals.length} activos` : null,
        proposal: null,
        proposals: res.ok ? res.proposals : null
      };
    }

    if (name === 'proponer_personalizar_carpeta') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildFolderProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
          : { ok: false, error: res.error },
        accessedScope: null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_gestionar_etiqueta') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildTagProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
          : { ok: false, error: res.error },
        accessedScope: null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'consultar_suscripciones') {
      if (!allowReadPortfolio) {
        return { response: { ok: false, error: 'Permiso de lectura desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = readSubscriptionsData(state, args, { anonymizeNames });
      const parts = ['Suscripciones'];
      if (args?.mes && MP.storage.isValidYearMonth(String(args.mes).trim())) {
        parts.push(formatSubMonthLabel(String(args.mes).trim()));
      } else if (args?.categoria && VALID_SUB_CATEGORIES.includes(String(args.categoria).trim().toLowerCase())) {
        parts.push(getSubCategoryLabel(String(args.categoria).trim().toLowerCase()));
      } else if (args?.consulta) {
        parts.push(`"${String(args.consulta).trim().slice(0, 20)}"`);
      }
      return {
        response: res,
        accessedScope: parts.join(' · '),
        proposal: null
      };
    }

    if (name === 'proponer_crear_suscripcion') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildCreateSubscriptionProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
          : { ok: false, error: res.error },
        accessedScope: null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_actualizar_suscripcion') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildUpdateSubscriptionProposal(state, args, { anonymizeNames });
      return {
        response: res.ok
          ? {
            ok: true,
            pendingConfirmation: true,
            summary: anonymizeNames ? 'Actualización de suscripción propuesta (pendiente de confirmación).' : res.proposal.summary
          }
          : { ok: false, error: res.error },
        accessedScope: res.ok ? `1 suscripción (${res.proposal.payload.subName})` : null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_eliminar_suscripcion') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildDeleteSubscriptionProposal(state, args, { anonymizeNames });
      return {
        response: res.ok
          ? {
            ok: true,
            pendingConfirmation: true,
            summary: anonymizeNames ? 'Eliminación de suscripción propuesta (pendiente de confirmación).' : res.proposal.summary
          }
          : { ok: false, error: res.error },
        accessedScope: res.ok ? `1 suscripción (${res.proposal.payload.subName})` : null,
        proposal: res.ok ? res.proposal : null
      };
    }

    return {
      response: { ok: false, error: `Herramienta desconocida: ${name}` },
      accessedScope: null,
      proposal: null
    };
  }

  // Conversor de esquemas Gemini (UPPERCASE) -> JSON Schema estándar (Anthropic / OpenAI)
  function toStandardJsonSchema(schema) {
    if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} };
    const out = {};
    if (typeof schema.type === 'string') {
      out.type = schema.type.toLowerCase();
    }
    if (typeof schema.description === 'string') {
      out.description = schema.description;
    }
    if (Array.isArray(schema.enum)) {
      out.enum = schema.enum.slice();
    }
    if (schema.properties && typeof schema.properties === 'object') {
      out.properties = {};
      Object.keys(schema.properties).forEach((k) => {
        out.properties[k] = toStandardJsonSchema(schema.properties[k]);
      });
    }
    if (Array.isArray(schema.required)) {
      out.required = schema.required.slice();
    }
    if (schema.items && typeof schema.items === 'object') {
      out.items = toStandardJsonSchema(schema.items);
    }
    return out;
  }

  function getAnthropicTools(opts = {}) {
    return getToolDeclarations(opts).map((decl) => ({
      name: decl.name,
      description: decl.description,
      input_schema: toStandardJsonSchema(decl.parameters)
    }));
  }

  function getOpenAiTools(opts = {}) {
    return getToolDeclarations(opts).map((decl) => ({
      type: 'function',
      function: {
        name: decl.name,
        description: decl.description,
        parameters: toStandardJsonSchema(decl.parameters)
      }
    }));
  }

  MP.aiTools = {
    VALID_CATEGORIES,
    VALID_SUB_CATEGORIES,
    evaluateMathExpression,
    readSummaryTotals,
    searchPortfolioItems,
    readHistorySnapshots,
    readSubscriptionsData,
    getToolDeclarations,
    toStandardJsonSchema,
    getAnthropicTools,
    getOpenAiTools,
    buildSystemInstruction,
    executeToolCall,
    applyProposedAction,
    rebuildActionFromEditedItem,
    rebuildActionFromEditedSubscription
  };
})();
