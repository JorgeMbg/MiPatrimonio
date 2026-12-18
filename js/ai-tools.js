(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const MAX_MATH_LEN = 200;
  const MAX_MATH_DEPTH = 20;
  const VALID_CATEGORIES = ['cuentas', 'inversiones', 'otros', 'vivienda', 'pasivos'];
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
        let left = parseTerm(depth + 1);
        while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
          const op = consume().value;
          const right = parseTerm(depth + 1);
          left = op === '+' ? left + right : left - right;
        }
        return left;
      };

      const parseTerm = (depth) => {
        if (depth > MAX_MATH_DEPTH) throw new Error('Expresión demasiado anidada.');
        let left = parseUnary(depth + 1);
        while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
          const op = consume().value;
          const right = parseUnary(depth + 1);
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
        return parsePower(depth + 1);
      };

      const parsePower = (depth) => {
        if (depth > MAX_MATH_DEPTH) throw new Error('Expresión demasiado anidada.');
        const base = parsePrimary(depth + 1);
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
    return MP.utils.CATEGORIES?.[catKey]?.label || catKey;
  }

  function sanitizeItemForAi(item, customTagsForCat, { anonymizeNames = false, anonIndex = 1 } = {}) {
    const effectiveTag = MP.utils.getItemTagLabel(item, customTagsForCat);
    const out = {
      id: item.id,
      name: anonymizeNames ? `${getCategoryLabel(item.category)} #${anonIndex}` : item.name,
      category: item.category,
      tag: effectiveTag,
      value: item.value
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

  function readSummaryTotals(state) {
    const summary = MP.storage.computeSummary(state);
    const countsByCategory = { cuentas: 0, inversiones: 0, otros: 0, vivienda: 0, pasivos: 0 };
    const tagsByCategory = { cuentas: new Set(), inversiones: new Set(), otros: new Set(), vivienda: new Set(), pasivos: new Set() };

    (state.items || []).forEach((it) => {
      if (!it || !countsByCategory.hasOwnProperty(it.category)) return;
      countsByCategory[it.category] += 1;
      const customForCat = state.customTags?.[it.category] || [];
      const tag = MP.utils.getItemTagLabel(it, customForCat);
      if (tag) tagsByCategory[it.category].add(tag);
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
        title: state.goal?.title || 'Objetivo de Patrimonio',
        target: goalTarget,
        progressPct: goalProgressPct,
        remaining: Math.max(0, MP.utils.roundMoney(goalTarget - summary.totalNet))
      },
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

    const items = Array.isArray(state.items) ? state.items : [];
    const matched = [];

    items.forEach((it) => {
      if (!it) return;
      if (catFilter && it.category !== catFilter) return;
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

    const capped = matched.slice(0, 40);
    const sanitized = capped.map((entry, idx) =>
      sanitizeItemForAi(entry.item, entry.customForCat, { anonymizeNames, anonIndex: idx + 1 })
    );
    const matchedTotalCents = matched.reduce((acc, entry) => acc + MP.utils.toCents(entry.item.value), 0);

    return {
      matchedCount: matched.length,
      truncated: matched.length > capped.length,
      matchedTotal: MP.utils.fromCents(matchedTotalCents),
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

  function buildCreateProposal(state, args = {}) {
    const name = typeof args.name === 'string' ? args.name.trim().slice(0, 100) : '';
    const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const rawValue = Number(args.value);

    if (!name) return { ok: false, error: 'Falta el nombre del activo.' };
    if (!VALID_CATEGORIES.includes(category)) {
      return { ok: false, error: `Categoría inválida. Usa una de: ${VALID_CATEGORIES.join(', ')}.` };
    }
    if (!Number.isFinite(rawValue) || rawValue <= 0 || rawValue > 1e12) {
      return { ok: false, error: 'El importe debe ser un número mayor que 0.' };
    }

    const rawItem = {
      id: MP.utils.generateId('item'),
      name,
      category,
      value: rawValue,
      date: MP.utils.getTodayISO(),
      createdAt: Date.now()
    };

    if (typeof args.tag === 'string' && args.tag.trim()) rawItem.tag = args.tag.trim().slice(0, 30);
    if (typeof args.groupByTag === 'boolean') rawItem.groupByTag = args.groupByTag;
    if (typeof args.includeInPortfolio === 'boolean') rawItem.includeInPortfolio = args.includeInPortfolio;

    if (category === 'pasivos') {
      rawItem.direction = args.direction === 'cobrar' ? 'cobrar' : 'pagar';
      if (typeof args.paymentFrequency === 'string' && VALID_FREQS.has(args.paymentFrequency)) {
        rawItem.paymentFrequency = args.paymentFrequency;
      }
      if (Number.isFinite(Number(args.installmentAmount)) && Number(args.installmentAmount) > 0) {
        rawItem.installmentAmount = Number(args.installmentAmount);
      }
      if (args.interestRate !== undefined && args.interestRate !== null && Number.isFinite(Number(args.interestRate))) {
        rawItem.interestRate = Number(args.interestRate);
      }
      if (Number.isFinite(Number(args.originalDebt)) && Number(args.originalDebt) > 0) {
        rawItem.originalDebt = Number(args.originalDebt);
      }
      if (typeof args.dueDate === 'string' && MP.utils.isValidISODate(args.dueDate)) {
        rawItem.dueDate = args.dueDate.trim();
      }
    } else if (category !== 'cuentas') {
      if (Number.isFinite(Number(args.originalCost)) && Number(args.originalCost) > 0) {
        rawItem.originalCost = Number(args.originalCost);
      }
    }

    if (category === 'inversiones') {
      if (typeof args.ticker === 'string' && args.ticker.trim()) rawItem.ticker = args.ticker.trim();
      if (Number.isFinite(Number(args.shares)) && Number(args.shares) > 0) rawItem.shares = Number(args.shares);
      if (Number.isFinite(Number(args.unitPrice)) && Number(args.unitPrice) > 0) rawItem.unitPrice = Number(args.unitPrice);
    }

    if (category === 'vivienda') {
      if (typeof args.location === 'string' && args.location.trim()) rawItem.location = args.location.trim();
      if (Number.isFinite(Number(args.monthlyRent)) && Number(args.monthlyRent) > 0) rawItem.monthlyRent = Number(args.monthlyRent);
      if (Number.isFinite(Number(args.annualExpenses)) && Number(args.annualExpenses) >= 0) rawItem.annualExpenses = Number(args.annualExpenses);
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

  function buildUpdateProposal(state, args = {}) {
    const matches = findMatchingItems(state, args.itemId, args.nameMatch);
    if (matches.length === 0) {
      return { ok: false, error: 'No encontré ningún activo que coincida. Pide al usuario aclaración o usa buscar_activos.' };
    }
    if (matches.length > 1) {
      return {
        ok: false,
        error: `Hay ${matches.length} activos coincidentes (${matches.slice(0, 4).map((m) => m.name).join(', ')}). Especifica el itemId exacto o pregunta al usuario.`
      };
    }

    const existing = matches[0];
    const updates = args.updates && typeof args.updates === 'object' ? args.updates : {};
    const mergedRaw = { ...existing, date: MP.utils.getTodayISO() };
    const diff = {};

    if (typeof updates.name === 'string' && updates.name.trim()) {
      const nextName = updates.name.trim().slice(0, 100);
      if (nextName !== existing.name) {
        mergedRaw.name = nextName;
        diff.name = { from: existing.name, to: nextName };
      }
    }
    if (updates.value !== undefined && updates.value !== null) {
      const nextVal = Number(updates.value);
      if (!Number.isFinite(nextVal) || nextVal < 0 || nextVal > 1e12) {
        return { ok: false, error: 'El nuevo importe no es válido.' };
      }
      const rounded = MP.utils.roundMoney(nextVal);
      if (rounded !== existing.value) {
        mergedRaw.value = rounded;
        diff.value = { from: existing.value, to: rounded };
      }
    }
    if (typeof updates.tag === 'string') {
      const nextTag = updates.tag.trim().slice(0, 30);
      mergedRaw.tag = nextTag || undefined;
      if ((existing.tag || '') !== nextTag) {
        diff.tag = { from: existing.tag || 'Auto', to: nextTag || 'Auto' };
      }
    }
    if (updates.originalCost !== undefined && updates.originalCost !== null && existing.category !== 'cuentas' && existing.category !== 'pasivos') {
      const nextCost = Number(updates.originalCost);
      if (Number.isFinite(nextCost) && nextCost >= 0) {
        mergedRaw.originalCost = nextCost > 0 ? nextCost : undefined;
        diff.originalCost = { from: existing.originalCost || 0, to: MP.utils.roundMoney(nextCost) };
      }
    }
    if (typeof updates.groupByTag === 'boolean' && updates.groupByTag !== existing.groupByTag) {
      mergedRaw.groupByTag = updates.groupByTag;
      diff.groupByTag = { from: existing.groupByTag !== false, to: updates.groupByTag };
    }
    if (typeof updates.includeInPortfolio === 'boolean' && MP.storage.isPortfolioCategory(existing.category)) {
      mergedRaw.includeInPortfolio = updates.includeInPortfolio;
      diff.includeInPortfolio = { from: existing.includeInPortfolio !== false, to: updates.includeInPortfolio };
    }
    if (existing.category === 'inversiones') {
      if (typeof updates.ticker === 'string') {
        mergedRaw.ticker = updates.ticker.trim();
        diff.ticker = { from: existing.ticker || '—', to: MP.utils.normalizeTicker(updates.ticker) || '—' };
      }
      if (updates.shares !== undefined && Number.isFinite(Number(updates.shares)) && Number(updates.shares) > 0) {
        mergedRaw.shares = Number(updates.shares);
        diff.shares = { from: existing.shares || 0, to: Number(updates.shares) };
      }
      if (updates.unitPrice !== undefined && Number.isFinite(Number(updates.unitPrice)) && Number(updates.unitPrice) > 0) {
        mergedRaw.unitPrice = Number(updates.unitPrice);
        diff.unitPrice = { from: existing.unitPrice || 0, to: Number(updates.unitPrice) };
      }
    }
    if (existing.category === 'vivienda') {
      if (typeof updates.location === 'string') {
        mergedRaw.location = updates.location.trim();
        diff.location = { from: existing.location || '—', to: updates.location.trim() || '—' };
      }
      if (updates.monthlyRent !== undefined && Number.isFinite(Number(updates.monthlyRent)) && Number(updates.monthlyRent) >= 0) {
        mergedRaw.monthlyRent = Number(updates.monthlyRent);
        diff.monthlyRent = { from: existing.monthlyRent || 0, to: MP.utils.roundMoney(updates.monthlyRent) };
      }
    }
    if (existing.category === 'pasivos') {
      if (updates.installmentAmount !== undefined && Number.isFinite(Number(updates.installmentAmount)) && Number(updates.installmentAmount) >= 0) {
        mergedRaw.installmentAmount = Number(updates.installmentAmount);
        diff.installmentAmount = { from: existing.installmentAmount || 0, to: MP.utils.roundMoney(updates.installmentAmount) };
      }
      if (updates.interestRate !== undefined && Number.isFinite(Number(updates.interestRate)) && Number(updates.interestRate) >= 0) {
        mergedRaw.interestRate = Number(updates.interestRate);
        diff.interestRate = { from: existing.interestRate ?? '—', to: Number(updates.interestRate) };
      }
    }

    if (Object.keys(diff).length === 0) {
      return { ok: false, error: 'No hay cambios distintos respecto al valor actual del activo.' };
    }

    const normalized = MP.storage.normalizeItem(mergedRaw);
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
          category: existing.category,
          nextItem: normalized
        },
        diff
      }
    };
  }

  function buildDeleteProposal(state, args = {}) {
    const matches = findMatchingItems(state, args.itemId, args.nameMatch);
    if (matches.length === 0) {
      return { ok: false, error: 'No encontré ningún activo para eliminar con ese nombre o ID.' };
    }
    if (matches.length > 1) {
      return {
        ok: false,
        error: `Hay ${matches.length} activos coincidentes (${matches.slice(0, 4).map((m) => m.name).join(', ')}). Especifica cuál eliminar.`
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
      const idx = (state.items || []).findIndex((it) => it.id === itemId);
      if (idx === -1 || !nextItem) {
        return { ok: false, error: 'El activo ya no existe en tu patrimonio.' };
      }
      const normalized = MP.storage.normalizeItem({
        ...state.items[idx],
        ...nextItem,
        id: state.items[idx].id,
        createdAt: state.items[idx].createdAt
      });
      const copy = state.items.slice();
      copy[idx] = normalized;
      state.items = copy;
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
          description: 'Lee únicamente los activos que coincidan con una categoría, etiqueta o búsqueda concreta (sin notas privadas ni referencias catastrales). Filtra siempre al mínimo imprescindible para respetar la privacidad.',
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
                description: 'Etiqueta opcional (ej: "Oro", "ETF", "Criptomoneda", "Hipoteca")'
              },
              consulta: {
                type: 'STRING',
                description: 'Texto corto de búsqueda por nombre o ticker (ej: "Trade Republic", "BBVA", "Rolex")'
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
        }
      );
    }

    if (allowActions) {
      declarations.push(
        {
          name: 'proponer_crear_activo',
          description: 'Propone añadir un nuevo activo o deuda (el usuario verá una tarjeta para confirmarlo antes de guardarlo). Si el usuario ya te dio los datos para crear uno nuevo, llama directamente a esta función SIN consultar su patrimonio.',
          parameters: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING', description: 'Nombre del activo o cuenta (ej: "Sabadell Cuenta")' },
              category: { type: 'STRING', enum: VALID_CATEGORIES, description: 'Categoría del activo' },
              value: { type: 'NUMBER', description: 'Importe actual en euros (> 0)' },
              tag: { type: 'STRING', description: 'Etiqueta opcional (ej: "Cuenta corriente", "ETF", "Oro", "Hipoteca")' },
              direction: { type: 'STRING', enum: ['pagar', 'cobrar'], description: 'Solo para pasivos: pagar o cobrar' },
              originalCost: { type: 'NUMBER', description: 'Importe invertido original (opcional, no en cuentas/pasivos)' },
              ticker: { type: 'STRING', description: 'Ticker bursátil opcional (solo inversiones)' },
              shares: { type: 'NUMBER', description: 'Número de participaciones/acciones (opcional)' },
              unitPrice: { type: 'NUMBER', description: 'Precio unitario en euros (opcional)' },
              installmentAmount: { type: 'NUMBER', description: 'Cuota periódica en euros (solo pasivos)' },
              paymentFrequency: { type: 'STRING', enum: ['semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual', 'unico'] },
              interestRate: { type: 'NUMBER', description: 'Interés TAE % (solo pasivos)' },
              originalDebt: { type: 'NUMBER', description: 'Deuda original total (solo pasivos)' },
              dueDate: { type: 'STRING', description: 'Fecha fin YYYY-MM-DD (solo pasivos)' },
              location: { type: 'STRING', description: 'Ubicación (solo vivienda)' },
              monthlyRent: { type: 'NUMBER', description: 'Alquiler mensual en euros (solo vivienda)' },
              groupByTag: { type: 'BOOLEAN', description: 'Si agrupar por etiqueta (por defecto true)' }
            },
            required: ['name', 'category', 'value']
          }
        },
        {
          name: 'proponer_actualizar_activo',
          description: 'Propone actualizar campos de un activo existente (muestra tarjeta de confirmación con los cambios antes de guardar).',
          parameters: {
            type: 'OBJECT',
            properties: {
              itemId: { type: 'STRING', description: 'ID exacto del activo si ya se consultó con buscar_activos' },
              nameMatch: { type: 'STRING', description: 'Nombre del activo a actualizar si no tienes itemId' },
              updates: {
                type: 'OBJECT',
                properties: {
                  name: { type: 'STRING' },
                  value: { type: 'NUMBER' },
                  tag: { type: 'STRING' },
                  originalCost: { type: 'NUMBER' },
                  ticker: { type: 'STRING' },
                  shares: { type: 'NUMBER' },
                  unitPrice: { type: 'NUMBER' },
                  location: { type: 'STRING' },
                  monthlyRent: { type: 'NUMBER' },
                  installmentAmount: { type: 'NUMBER' },
                  interestRate: { type: 'NUMBER' },
                  groupByTag: { type: 'BOOLEAN' },
                  includeInPortfolio: { type: 'BOOLEAN' }
                }
              }
            },
            required: ['updates']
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
          description: 'Propone guardar una foto (snapshot) del patrimonio actual en el histórico.',
          parameters: {
            type: 'OBJECT',
            properties: {
              date: { type: 'STRING', description: 'Fecha YYYY-MM-DD (por defecto hoy)' }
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
      'Al proponer un cambio (crear, actualizar, eliminar o snapshot), recuerda brevemente al usuario que revise y pulse «Confirmar» en la tarjeta.'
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
        response: readSummaryTotals(state),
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
      const res = buildUpdateProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
          : { ok: false, error: res.error },
        accessedScope: res.ok ? `1 activo (${res.proposal.payload.itemName})` : null,
        proposal: res.ok ? res.proposal : null
      };
    }

    if (name === 'proponer_eliminar_activo') {
      if (!allowActions) {
        return { response: { ok: false, error: 'Permiso para proponer cambios desactivado en Ajustes.' }, accessedScope: null, proposal: null };
      }
      const res = buildDeleteProposal(state, args);
      return {
        response: res.ok
          ? { ok: true, pendingConfirmation: true, summary: res.proposal.summary }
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
    evaluateMathExpression,
    readSummaryTotals,
    searchPortfolioItems,
    readHistorySnapshots,
    getToolDeclarations,
    toStandardJsonSchema,
    getAnthropicTools,
    getOpenAiTools,
    buildSystemInstruction,
    executeToolCall,
    applyProposedAction
  };
})();
