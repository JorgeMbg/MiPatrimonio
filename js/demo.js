(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { utils, storage } = MP;

  function formatDateLocalISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function isoDaysAgo(daysAgo) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return formatDateLocalISO(d);
  }

  function isoMonthsOffset(monthOffset, dayCap = 25) {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    const chosenDay = Math.min(dayCap, lastDay);
    target.setDate(chosenDay);
    const todayIso = utils.getTodayISO();
    const out = formatDateLocalISO(target);
    if (monthOffset < 0 && out >= todayIso) {
      return isoDaysAgo(Math.max(1, Math.abs(monthOffset) * 28));
    }
    return out;
  }

  function buildDemoItems() {
    const today = utils.getTodayISO();
    const d3 = isoDaysAgo(3);
    const d7 = isoDaysAgo(7);
    const d14 = isoDaysAgo(14);
    const dueTravel = isoMonthsOffset(8, 15);
    const baseCreated = Date.now() - 1000 * 60 * 60 * 24 * 180;
    let seq = 1;
    const nextCreated = () => baseCreated + (seq++) * 60000;

    const rawItems = [
      // ==================== CUENTAS BANCARIAS (170.000 € · 5 bancos + depósito) ====================
      {
        id: 'demo_cta_bbva',
        name: 'BBVA Cuenta Nómina',
        category: 'cuentas',
        tag: 'Cuenta corriente',
        value: 14200,
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_cta_santander',
        name: 'Santander Cuenta Principal',
        category: 'cuentas',
        tag: 'Cuenta corriente',
        value: 8600,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_cta_tr',
        name: 'Trade Republic Efectivo',
        category: 'cuentas',
        tag: 'Cuenta remunerada',
        value: 100000,
        notes: 'Remuneración 3,00% TAE con abono mensual de intereses',
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_cta_revolut',
        name: 'Revolut Ahorro Flexible',
        category: 'cuentas',
        tag: 'Cuenta remunerada',
        value: 15200,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_cta_myinvestor',
        name: 'MyInvestor Cuenta Remunerada',
        category: 'cuentas',
        tag: 'Cuenta remunerada',
        value: 12000,
        date: d7,
        createdAt: nextCreated()
      },
      {
        id: 'demo_cta_ing_dep',
        name: 'ING Depósito 12 Meses',
        category: 'cuentas',
        tag: 'Depósito',
        value: 20000,
        notes: 'Depósito a plazo fijo al 2,75% TAE',
        date: d14,
        createdAt: nextCreated()
      },

      // ==================== INVERSIONES Y BOLSA (440.200 € · ETFs, Fondos, Acciones, Oro) ====================
      {
        id: 'demo_inv_msci',
        name: 'iShares Core MSCI World',
        category: 'inversiones',
        tag: 'ETF',
        value: 84500,
        originalCost: 66000,
        shares: 845,
        unitPrice: 100,
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_sp500',
        name: 'Vanguard S&P 500 UCITS',
        category: 'inversiones',
        tag: 'ETF',
        value: 68200,
        originalCost: 54500,
        shares: 620,
        unitPrice: 110,
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_nasdaq',
        name: 'Invesco Nasdaq 100',
        category: 'inversiones',
        tag: 'ETF',
        value: 34800,
        originalCost: 27200,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_em',
        name: 'iShares MSCI Emerging Markets',
        category: 'inversiones',
        tag: 'ETF',
        value: 18500,
        originalCost: 16400,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_f_vanguard',
        name: 'Vanguard Global Stock Index',
        category: 'inversiones',
        tag: 'Fondo indexado',
        value: 52400,
        originalCost: 42800,
        notes: 'Aportación periódica mensual automática en MyInvestor',
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_f_fidelity',
        name: 'Fidelity S&P 500 Index Fund',
        category: 'inversiones',
        tag: 'Fondo indexado',
        value: 31600,
        originalCost: 26500,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_f_perm',
        name: 'MyInvestor Cartera Permanente',
        category: 'inversiones',
        tag: 'Fondo indexado',
        value: 22500,
        originalCost: 20900,
        date: d7,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_aapl',
        name: 'Apple Inc.',
        category: 'inversiones',
        tag: 'Acciones',
        ticker: 'AAPL',
        value: 24600,
        originalCost: 18900,
        shares: 120,
        unitPrice: 205,
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_msft',
        name: 'Microsoft Corp.',
        category: 'inversiones',
        tag: 'Acciones',
        ticker: 'MSFT',
        value: 22100,
        originalCost: 17400,
        shares: 55,
        unitPrice: 401.82,
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_nvda',
        name: 'NVIDIA Corp.',
        category: 'inversiones',
        tag: 'Acciones',
        ticker: 'NVDA',
        value: 19800,
        originalCost: 11500,
        notes: 'Posición de largo plazo en semiconductores e IA',
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_googl',
        name: 'Alphabet (Google)',
        category: 'inversiones',
        tag: 'Acciones',
        ticker: 'GOOGL',
        value: 14200,
        originalCost: 11800,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_itx',
        name: 'Inditex',
        category: 'inversiones',
        tag: 'Acciones',
        ticker: 'ITX',
        value: 11400,
        originalCost: 9100,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_asml',
        name: 'ASML Holding',
        category: 'inversiones',
        tag: 'Acciones',
        ticker: 'ASML',
        value: 7900,
        originalCost: 8650,
        date: d7,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_gold_etc',
        name: 'Invesco Physical Gold ETC',
        category: 'inversiones',
        tag: 'Oro',
        value: 18500,
        originalCost: 14200,
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_inv_gold_bar',
        name: 'Lingotes Oro Físico (100g)',
        category: 'inversiones',
        tag: 'Oro',
        value: 9200,
        originalCost: 7400,
        notes: 'Custodiados en caja fuerte bancaria',
        date: d14,
        createdAt: nextCreated()
      },

      // ==================== OTROS ACTIVOS (71.500 € · Cripto, Relojes, Crowdfunding) ====================
      {
        id: 'demo_oth_btc',
        name: 'Bitcoin (Ledger Cold Wallet)',
        category: 'otros',
        tag: 'Criptomoneda',
        value: 32400,
        originalCost: 21000,
        notes: 'Autocustodia en hardware wallet',
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_oth_eth',
        name: 'Ethereum (Staking)',
        category: 'otros',
        tag: 'Criptomoneda',
        value: 9800,
        originalCost: 10600,
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_oth_sol',
        name: 'Solana',
        category: 'otros',
        tag: 'Criptomoneda',
        value: 4300,
        originalCost: 2900,
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_oth_rolex',
        name: 'Rolex Submariner Date',
        category: 'otros',
        tag: 'Relojes y joyas',
        groupByTag: false,
        value: 13800,
        originalCost: 10500,
        notes: 'Full set con caja, garantía y papeles (2022)',
        date: d14,
        createdAt: nextCreated()
      },
      {
        id: 'demo_oth_omega',
        name: 'Omega Speedmaster Moonwatch',
        category: 'otros',
        tag: 'Relojes y joyas',
        groupByTag: false,
        value: 6400,
        originalCost: 5900,
        date: d14,
        createdAt: nextCreated()
      },
      {
        id: 'demo_oth_urbanitae',
        name: 'Urbanitae Proyecto Residencial',
        category: 'otros',
        tag: 'Crowdfunding',
        value: 3000,
        originalCost: 3000,
        notes: 'Plazo estimado 18 meses · 14% TIR prevista',
        date: d7,
        createdAt: nextCreated()
      },
      {
        id: 'demo_oth_wecity',
        name: 'Wecity Promoción Valencia',
        category: 'otros',
        tag: 'Crowdfunding',
        value: 1800,
        originalCost: 1800,
        date: d7,
        createdAt: nextCreated()
      },

      // ==================== VIVIENDA (845.000 € · Casa principal, Segunda residencia, Garaje) ====================
      {
        id: 'demo_viv_principal',
        name: 'Vivienda Habitual',
        category: 'vivienda',
        tag: 'Vivienda habitual',
        value: 520000,
        originalCost: 440000,
        location: 'Madrid',
        cadastralRef: '28900A018001240001KL',
        areaSqm: 128,
        ownershipPct: 100,
        annualExpenses: 2650,
        purchaseYear: 2019,
        notes: 'Valoración orientativa actualizada por zona',
        date: d14,
        createdAt: nextCreated()
      },
      {
        id: 'demo_viv_segunda',
        name: 'Apartamento Costa Brava',
        category: 'vivienda',
        tag: 'Segunda residencia',
        value: 285000,
        originalCost: 245000,
        location: 'Begur, Cataluña',
        cadastralRef: '17013A004000890002RT',
        areaSqm: 84,
        ownershipPct: 100,
        monthlyRent: 1350,
        annualExpenses: 1900,
        purchaseYear: 2022,
        notes: 'Alquilado en temporada media y verano',
        date: d14,
        createdAt: nextCreated()
      },
      {
        id: 'demo_viv_garaje',
        name: 'Plaza de Garaje Centro',
        category: 'vivienda',
        tag: 'Garaje / Trastero',
        value: 40000,
        originalCost: 33000,
        location: 'Madrid Centro',
        cadastralRef: '28900A012000450001AB',
        areaSqm: 16,
        ownershipPct: 100,
        monthlyRent: 165,
        annualExpenses: 320,
        purchaseYear: 2021,
        date: d14,
        createdAt: nextCreated()
      },

      // ==================== DEUDAS Y PRÉSTAMOS (-262.400 € pagar / +6.500 € cobrar) ====================
      {
        id: 'demo_deu_hip1',
        name: 'Hipoteca Vivienda Habitual (BBVA)',
        category: 'pasivos',
        direction: 'pagar',
        tag: 'Hipoteca',
        value: 168000,
        paymentFrequency: 'mensual',
        installmentAmount: 985,
        interestRate: 1.95,
        originalDebt: 310000,
        dueDate: '2044-06-01',
        notes: 'Tipo fijo bonificado con nómina y seguro de hogar',
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_deu_hip2',
        name: 'Hipoteca Segunda Residencia (Santander)',
        category: 'pasivos',
        direction: 'pagar',
        tag: 'Hipoteca',
        value: 92000,
        paymentFrequency: 'mensual',
        installmentAmount: 640,
        interestRate: 2.6,
        originalDebt: 150000,
        dueDate: '2042-09-01',
        date: today,
        createdAt: nextCreated()
      },
      {
        id: 'demo_deu_viaje',
        name: 'Financiación Viaje Japón',
        category: 'pasivos',
        direction: 'pagar',
        tag: 'Compra a plazos',
        value: 2400,
        paymentFrequency: 'mensual',
        installmentAmount: 300,
        interestRate: 0,
        originalDebt: 3600,
        dueDate: dueTravel,
        notes: 'Fraccionado en 12 cuotas sin intereses',
        date: d3,
        createdAt: nextCreated()
      },
      {
        id: 'demo_deu_familia',
        name: 'Préstamo Familiar (Hermano)',
        category: 'pasivos',
        direction: 'cobrar',
        tag: 'Amigo / Familiar',
        value: 6500,
        paymentFrequency: 'mensual',
        installmentAmount: 250,
        interestRate: 0,
        originalDebt: 10000,
        notes: 'Devolución mensual acordada sin intereses',
        date: today,
        createdAt: nextCreated()
      }
    ];

    return rawItems.map((it, idx) => storage.normalizeItem(it, idx));
  }

  function buildDemoSnapshots(currentItems, groupOverrides) {
    // 5 fotos mensuales coherentes (con una leve corrección en el mes -3 para dar realismo)
    const profiles = [
      { monthsAgo: 5, cashF: 0.84, invF: 0.87, goldF: 0.90, cryptoF: 0.78, vivF: 0.985, hip1Delta: 3600, hip2Delta: 2200, travelDelta: 1200, famDelta: 1250 },
      { monthsAgo: 4, cashF: 0.89, invF: 0.91, goldF: 0.93, cryptoF: 0.86, vivF: 0.990, hip1Delta: 2880, hip2Delta: 1760, travelDelta: 1200, famDelta: 1000 },
      { monthsAgo: 3, cashF: 0.92, invF: 0.89, goldF: 0.96, cryptoF: 0.82, vivF: 0.994, hip1Delta: 2160, hip2Delta: 1320, travelDelta: 900, famDelta: 750 },
      { monthsAgo: 2, cashF: 0.95, invF: 0.94, goldF: 0.97, cryptoF: 0.93, vivF: 0.997, hip1Delta: 1440, hip2Delta: 880, travelDelta: 600, famDelta: 500 },
      { monthsAgo: 1, cashF: 0.98, invF: 0.97, goldF: 0.99, cryptoF: 0.96, vivF: 1.000, hip1Delta: 720, hip2Delta: 440, travelDelta: 300, famDelta: 250 }
    ];

    const snaps = profiles.map((p, idx) => {
      const snapDate = isoMonthsOffset(-p.monthsAgo, 25);
      const snapItems = currentItems.map((it) => {
        const clone = { ...it, date: snapDate };
        if (it.category === 'cuentas') {
          clone.value = it.id === 'demo_cta_ing_dep' ? it.value : utils.roundMoney(it.value * p.cashF);
        } else if (it.category === 'inversiones') {
          const factor = it.tag === 'Oro' ? p.goldF : p.invF;
          clone.value = utils.roundMoney(it.value * factor);
          if (clone.shares > 0) {
            clone.unitPrice = Number((clone.value / clone.shares).toFixed(2));
          }
        } else if (it.category === 'otros') {
          if (it.tag === 'Criptomoneda') {
            clone.value = utils.roundMoney(it.value * p.cryptoF);
          }
        } else if (it.category === 'vivienda') {
          clone.value = Math.round((it.value * p.vivF) / 500) * 500;
        } else if (it.category === 'pasivos') {
          if (it.id === 'demo_deu_hip1') clone.value = utils.roundMoney(it.value + p.hip1Delta);
          else if (it.id === 'demo_deu_hip2') clone.value = utils.roundMoney(it.value + p.hip2Delta);
          else if (it.id === 'demo_deu_viaje') clone.value = utils.roundMoney(it.value + p.travelDelta);
          else if (it.id === 'demo_deu_familia') clone.value = utils.roundMoney(it.value + p.famDelta);
        }
        return storage.normalizeItem(clone, idx);
      });

      return storage.normalizeSnapshot(
        {
          id: `demo_snap_m${p.monthsAgo}`,
          date: snapDate,
          items: snapItems,
          groupOverrides: JSON.parse(JSON.stringify(groupOverrides))
        },
        idx
      );
    });

    return storage.sortSnapshotsDesc(snaps);
  }

  function yearMonthOffset(monthOffset) {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
  }

  function buildDemoSubscriptions() {
    const baseCreated = Date.now() - 1000 * 60 * 60 * 24 * 120;
    let seq = 1;
    const nextCreated = () => baseCreated + (seq++) * 60000;

    const rawSubs = [
      {
        id: 'demo_sub_netflix',
        name: 'Netflix Estándar',
        amount: 13.99,
        intervalMonths: 1,
        startMonth: yearMonthOffset(-6),
        autoRenew: true,
        category: 'streaming',
        paused: false,
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_spotify',
        name: 'Spotify Duo',
        amount: 14.99,
        intervalMonths: 1,
        startMonth: yearMonthOffset(-6),
        autoRenew: true,
        category: 'streaming',
        paused: false,
        notes: 'Plan compartido',
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_chatgpt',
        name: 'ChatGPT Plus',
        amount: 22.00,
        intervalMonths: 1,
        startMonth: yearMonthOffset(-5),
        autoRenew: true,
        category: 'software',
        paused: false,
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_icloud',
        name: 'iCloud+ 200 GB',
        amount: 2.99,
        intervalMonths: 1,
        startMonth: yearMonthOffset(-6),
        autoRenew: true,
        category: 'software',
        paused: false,
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_digi',
        name: 'Digi Fibra + Móvil',
        amount: 30.00,
        intervalMonths: 1,
        startMonth: yearMonthOffset(-6),
        autoRenew: true,
        category: 'hogar',
        paused: false,
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_gym',
        name: 'Gimnasio Basic-Fit',
        amount: 200.00,
        intervalMonths: 6,
        startMonth: yearMonthOffset(-2),
        autoRenew: false,
        category: 'salud',
        paused: false,
        notes: 'Pago semestral · renovación manual',
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_prime',
        name: 'Amazon Prime',
        amount: 49.90,
        intervalMonths: 12,
        startMonth: yearMonthOffset(-4),
        autoRenew: true,
        category: 'streaming',
        paused: false,
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_seguro',
        name: 'Seguro Coche Mapfre',
        amount: 480.00,
        intervalMonths: 12,
        startMonth: yearMonthOffset(-1),
        autoRenew: true,
        category: 'seguros',
        paused: false,
        notes: 'Todo riesgo con franquicia',
        createdAt: nextCreated()
      },
      {
        id: 'demo_sub_dazn',
        name: 'DAZN',
        amount: 29.99,
        intervalMonths: 1,
        startMonth: yearMonthOffset(-4),
        autoRenew: true,
        category: 'streaming',
        paused: true,
        notes: 'Pausado fuera de temporada',
        createdAt: nextCreated()
      }
    ];

    return rawSubs.map((sub, idx) => storage.normalizeSubscription(sub, idx));
  }

  function createDemoState(baseSettings = {}) {
    const state = storage.createDefaultState();
    const groupOverrides = {
      'inversiones::etf': { name: 'ETFs Indexados', logoQuery: 'Trade Republic' },
      'inversiones::fondo indexado': { name: 'Fondos Indexados', logoQuery: 'MyInvestor' }
    };
    const items = buildDemoItems();

    state.items = items;
    state.groupOverrides = groupOverrides;
    state.snapshots = buildDemoSnapshots(items, groupOverrides);
    state.subscriptions = buildDemoSubscriptions();
    state.goal = {
      title: 'Independencia Financiera · 1,5M',
      target: 1500000
    };
    state.settings = {
      ...state.settings,
      theme: baseSettings?.theme === 'light' ? 'light' : 'dark',
      discreetMode: false,
      autoLogos: baseSettings?.autoLogos !== false,
      hideOnBackground: false,
      userName: 'Demo',
      categorySorts: storage.createDefaultCategorySorts(),
      ai: storage.normalizeAiSettings(baseSettings?.ai)
    };

    return state;
  }

  MP.demo = {
    createDemoState
  };
})();
