(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  // Caché en memoria durante la sesión: url -> 'ok' | 'fail'
  const urlStatusCache = new Map();
  // Deduplicación de sondas concurrentes: url -> Set<() => void>
  const inFlightProbes = new Map();

  // Interruptor maestro: por defecto bloqueado hasta que app.js sincronice el ajuste del usuario
  let externalLogosAllowed = false;
  let externalEpoch = 0;

  function clearCache() {
    externalEpoch += 1;
    urlStatusCache.clear();
    inFlightProbes.clear();
  }

  function setExternalEnabled(enabled) {
    const next = Boolean(enabled);
    if (!next) {
      externalEpoch += 1;
      urlStatusCache.clear();
      inFlightProbes.clear();
    }
    externalLogosAllowed = next;
  }

  function isExternalEnabled() {
    return externalLogosAllowed;
  }

  function canUseExternalLogos(optionValue = true) {
    return Boolean(
      externalLogosAllowed &&
      optionValue !== false &&
      navigator.onLine &&
      !document.documentElement.classList.contains('is-app-locked')
    );
  }

  // Catálogo curado (~65 marcas habituales en España/Europa, brokers, ETFs, criptos, tech y gaming)
  const BRAND_CATALOG = [
    // Bancos España y Europa
    { keys: ['bbva'], domain: 'bbva.es', label: 'BBVA', bg: '#004481', fg: '#ffffff' },
    { keys: ['santander'], domain: 'bancosantander.es', label: 'SAN', bg: '#ec0000', fg: '#ffffff' },
    { keys: ['caixabank', 'la caixa', 'caixa'], domain: 'caixabank.es', label: 'CXB', bg: '#007eae', fg: '#ffffff' },
    { keys: ['imagin', 'imaginbank'], domain: 'imagin.com', label: 'IMG', bg: '#00c48c', fg: '#0b0d12' },
    { keys: ['ing', 'ing direct'], domain: 'ing.es', label: 'ING', bg: '#ff6200', fg: '#ffffff' },
    { keys: ['sabadell'], domain: 'bancsabadell.com', label: 'SAB', bg: '#006ec1', fg: '#ffffff' },
    { keys: ['openbank'], domain: 'openbank.es', label: 'OPN', bg: '#e30613', fg: '#ffffff' },
    { keys: ['bankinter'], domain: 'bankinter.com', label: 'BKT', bg: '#ff7900', fg: '#ffffff' },
    { keys: ['unicaja'], domain: 'unicajabanco.es', label: 'UNI', bg: '#008752', fg: '#ffffff' },
    { keys: ['abanca'], domain: 'abanca.com', label: 'ABA', bg: '#0066cc', fg: '#ffffff' },
    { keys: ['kutxabank'], domain: 'kutxabank.es', label: 'KTX', bg: '#111827', fg: '#ffffff' },
    { keys: ['ibercaja'], domain: 'ibercaja.es', label: 'IBC', bg: '#004b93', fg: '#ffffff' },
    { keys: ['evo', 'evo banco'], domain: 'evobanco.com', label: 'EVO', bg: '#111111', fg: '#ffffff' },
    { keys: ['b100'], domain: 'b100.es', label: 'B100', bg: '#00b4d8', fg: '#0b0d12' },
    { keys: ['revolut'], domain: 'revolut.com', label: 'REV', bg: '#191c1f', fg: '#ffffff' },
    { keys: ['n26'], domain: 'n26.com', label: 'N26', bg: '#36a18b', fg: '#ffffff' },
    { keys: ['wise', 'transferwise'], domain: 'wise.com', label: 'WISE', bg: '#9fe870', fg: '#163300' },
    { keys: ['paypal'], domain: 'paypal.com', label: 'PP', bg: '#003087', fg: '#ffffff' },
    { keys: ['bank of america', 'bofa'], domain: 'bankofamerica.com', label: 'BofA', bg: '#012169', fg: '#ffffff' },
    { keys: ['chase', 'jpmorgan'], domain: 'chase.com', label: 'CHS', bg: '#117aca', fg: '#ffffff' },
    { keys: ['hsbc'], domain: 'hsbc.com', label: 'HSBC', bg: '#db0011', fg: '#ffffff' },
    { keys: ['barclays'], domain: 'barclays.co.uk', label: 'BAR', bg: '#00aeef', fg: '#ffffff' },
    { keys: ['deutsche bank'], domain: 'db.com', label: 'DB', bg: '#0018a8', fg: '#ffffff' },

    // Brokers & Robo-advisors
    { keys: ['trade republic', 'traderepublic'], domain: 'traderepublic.com', label: 'TR', bg: '#111111', fg: '#ffffff' },
    { keys: ['myinvestor'], domain: 'myinvestor.es', label: 'MYI', bg: '#1e3a8a', fg: '#ffffff' },
    { keys: ['indexa', 'indexa capital'], domain: 'indexacapital.com', label: 'IDX', bg: '#1d4ed8', fg: '#ffffff' },
    { keys: ['finizens'], domain: 'finizens.com', label: 'FNZ', bg: '#0ea5e9', fg: '#ffffff' },
    { keys: ['degiro'], domain: 'degiro.es', label: 'DEG', bg: '#009fdf', fg: '#ffffff' },
    { keys: ['interactive brokers', 'ibkr'], domain: 'interactivebrokers.com', label: 'IBKR', bg: '#d61f26', fg: '#ffffff' },
    { keys: ['etoro'], domain: 'etoro.com', label: 'eT', bg: '#69c53e', fg: '#ffffff' },
    { keys: ['xtb'], domain: 'xtb.com', label: 'XTB', bg: '#d91f26', fg: '#ffffff' },
    { keys: ['scalable', 'scalable capital'], domain: 'scalable.capital', label: 'SC', bg: '#0f172a', fg: '#ffffff' },
    { keys: ['freedom24'], domain: 'freedom24.com', label: 'F24', bg: '#22c55e', fg: '#0b0d12' },

    // ETFs, Índices y Gestoras
    { keys: ['vanguard', 'vwce', 'vuaa'], domain: 'vanguard.com', label: 'VNG', bg: '#96151d', fg: '#ffffff' },
    { keys: ['ishares', 'blackrock', 'iwda', 'cspx'], domain: 'ishares.com', label: 'iSh', bg: '#111827', fg: '#ffffff' },
    { keys: ['amundi'], domain: 'amundi.com', label: 'AMU', bg: '#009ee0', fg: '#ffffff' },
    { keys: ['fidelity'], domain: 'fidelity.com', label: 'FID', bg: '#2b8000', fg: '#ffffff' },
    { keys: ['spdr'], domain: 'ssga.com', label: 'SPDR', bg: '#1b365d', fg: '#ffffff' },
    { keys: ['xtrackers'], domain: 'etf.dws.com', label: 'XTR', bg: '#0095a8', fg: '#ffffff' },
    { keys: ['invesco', 'qqq', 'eqqq'], domain: 'invesco.com', label: 'INV', bg: '#000a8b', fg: '#ffffff' },
    { keys: ['nasdaq'], domain: 'nasdaq.com', label: 'NDX', bg: '#0090ba', fg: '#ffffff' },
    { keys: ['sp500', 's&p', 'sp 500'], domain: 'spglobal.com', label: 'S&P', bg: '#cc0000', fg: '#ffffff' },
    { keys: ['msci', 'world'], domain: 'msci.com', label: 'MSCI', bg: '#1d4ed8', fg: '#ffffff' },

    // Criptomonedas & Exchanges
    { keys: ['bitcoin', 'btc'], cryptoSymbol: 'btc', label: '₿', bg: '#f7931a', fg: '#ffffff' },
    { keys: ['ethereum', 'eth'], cryptoSymbol: 'eth', label: 'Ξ', bg: '#627eea', fg: '#ffffff' },
    { keys: ['solana', 'sol'], cryptoSymbol: 'sol', label: 'SOL', bg: '#9945ff', fg: '#ffffff' },
    { keys: ['cardano', 'ada'], cryptoSymbol: 'ada', label: 'ADA', bg: '#0033ad', fg: '#ffffff' },
    { keys: ['ripple', 'xrp'], cryptoSymbol: 'xrp', label: 'XRP', bg: '#23292f', fg: '#ffffff' },
    { keys: ['usdt', 'tether'], cryptoSymbol: 'usdt', label: 'USDT', bg: '#26a17b', fg: '#ffffff' },
    { keys: ['usdc'], cryptoSymbol: 'usdc', label: 'USDC', bg: '#2775ca', fg: '#ffffff' },
    { keys: ['bnb'], cryptoSymbol: 'bnb', label: 'BNB', bg: '#f3ba2f', fg: '#0b0d12' },
    { keys: ['dogecoin', 'doge'], cryptoSymbol: 'doge', label: 'DOGE', bg: '#c2a633', fg: '#0b0d12' },
    { keys: ['chainlink', 'link'], cryptoSymbol: 'link', label: 'LINK', bg: '#2a5ada', fg: '#ffffff' },
    { keys: ['polkadot', 'dot'], cryptoSymbol: 'dot', label: 'DOT', bg: '#e6007a', fg: '#ffffff' },
    { keys: ['avalanche', 'avax'], cryptoSymbol: 'avax', label: 'AVAX', bg: '#e84142', fg: '#ffffff' },
    { keys: ['binance'], domain: 'binance.com', label: 'BNB', bg: '#f3ba2f', fg: '#0b0d12' },
    { keys: ['coinbase'], domain: 'coinbase.com', label: 'CB', bg: '#0052ff', fg: '#ffffff' },
    { keys: ['kraken'], domain: 'kraken.com', label: 'KRK', bg: '#5741d9', fg: '#ffffff' },

    // Big Tech, Empresas, Acciones y Tarjetas
    { keys: ['apple', 'aapl'], domain: 'apple.com', label: 'AAPL', bg: '#111827', fg: '#ffffff' },
    { keys: ['nvidia', 'nvda'], domain: 'nvidia.com', label: 'NVDA', bg: '#76b900', fg: '#0b0d12' },
    { keys: ['microsoft', 'msft'], domain: 'microsoft.com', label: 'MSFT', bg: '#00a4ef', fg: '#ffffff' },
    { keys: ['amazon', 'amazon prime', 'prime video', 'amzn'], domain: 'amazon.com', label: 'AMZN', bg: '#ff9900', fg: '#0b0d12' },
    { keys: ['google', 'alphabet', 'googl', 'goog'], domain: 'google.com', label: 'GOOG', bg: '#4285f4', fg: '#ffffff' },
    { keys: ['meta', 'facebook'], domain: 'meta.com', label: 'META', bg: '#0668e1', fg: '#ffffff' },
    { keys: ['tesla', 'tsla'], domain: 'tesla.com', label: 'TSLA', bg: '#cc0000', fg: '#ffffff' },
    { keys: ['netflix', 'nflx'], domain: 'netflix.com', label: 'NFLX', bg: '#e50914', fg: '#ffffff' },
    { keys: ['spotify', 'spot'], domain: 'spotify.com', label: 'SPOT', bg: '#1db954', fg: '#0b0d12' },
    { keys: ['amd'], domain: 'amd.com', label: 'AMD', bg: '#111827', fg: '#ffffff' },
    { keys: ['intel', 'intc'], domain: 'intel.com', label: 'INTC', bg: '#0071c5', fg: '#ffffff' },
    { keys: ['asml'], domain: 'asml.com', label: 'ASML', bg: '#0f238c', fg: '#ffffff' },
    { keys: ['tsmc', 'tsm'], domain: 'tsmc.com', label: 'TSM', bg: '#c8102e', fg: '#ffffff' },
    { keys: ['broadcom', 'avgo'], domain: 'broadcom.com', label: 'AVGO', bg: '#cc092f', fg: '#ffffff' },
    { keys: ['palantir', 'pltr'], domain: 'palantir.com', label: 'PLTR', bg: '#111827', fg: '#ffffff' },
    { keys: ['oracle', 'orcl'], domain: 'oracle.com', label: 'ORCL', bg: '#c74634', fg: '#ffffff' },
    { keys: ['adobe', 'adbe'], domain: 'adobe.com', label: 'ADBE', bg: '#ff0000', fg: '#ffffff' },
    { keys: ['salesforce', 'crm'], domain: 'salesforce.com', label: 'CRM', bg: '#00a1e0', fg: '#ffffff' },
    { keys: ['sap'], domain: 'sap.com', label: 'SAP', bg: '#008fd3', fg: '#ffffff' },
    { keys: ['uber'], domain: 'uber.com', label: 'UBER', bg: '#000000', fg: '#ffffff' },
    { keys: ['airbnb', 'abnb'], domain: 'airbnb.com', label: 'ABNB', bg: '#ff385c', fg: '#ffffff' },
    { keys: ['coca cola', 'cocacola', 'coca-cola'], domain: 'coca-colacompany.com', label: 'KO', bg: '#f40009', fg: '#ffffff' },
    { keys: ['pepsi', 'pepsico', 'pep'], domain: 'pepsico.com', label: 'PEP', bg: '#004b93', fg: '#ffffff' },
    { keys: ['mcdonalds', 'mcdonald', 'mcd'], domain: 'mcdonalds.com', label: 'MCD', bg: '#da291c', fg: '#ffc72c' },
    { keys: ['disney', 'dis'], domain: 'thewaltdisneycompany.com', label: 'DIS', bg: '#113ccf', fg: '#ffffff' },
    { keys: ['alibaba', 'baba'], domain: 'alibaba.com', label: 'BABA', bg: '#ff6a00', fg: '#ffffff' },
    { keys: ['novo nordisk', 'nvo'], domain: 'novonordisk.com', label: 'NVO', bg: '#001965', fg: '#ffffff' },
    { keys: ['lvmh'], domain: 'lvmh.com', label: 'LVMH', bg: '#111827', fg: '#ffffff' },
    { keys: ['berkshire', 'brk.b', 'brk-b'], domain: 'berkshirehathaway.com', label: 'BRK', bg: '#1e3a8a', fg: '#ffffff' },
    { keys: ['costco', 'cost'], domain: 'costco.com', label: 'COST', bg: '#005daa', fg: '#ffffff' },
    { keys: ['walmart', 'wmt'], domain: 'walmart.com', label: 'WMT', bg: '#0071ce', fg: '#ffc220' },
    { keys: ['microstrategy', 'strategy', 'mstr'], domain: 'strategy.com', label: 'MSTR', bg: '#d9232e', fg: '#ffffff' },
    { keys: ['inditex', 'zara', 'itx'], domain: 'inditex.com', label: 'ITX', bg: '#111827', fg: '#ffffff' },
    { keys: ['iberdrola', 'ibe'], domain: 'iberdrola.es', label: 'IBE', bg: '#5c8a00', fg: '#ffffff' },
    { keys: ['telefonica', 'movistar', 'tef'], domain: 'telefonica.com', label: 'TEF', bg: '#0066ff', fg: '#ffffff' },
    { keys: ['repsol', 'rep'], domain: 'repsol.es', label: 'REP', bg: '#ff6900', fg: '#ffffff' },
    { keys: ['nike', 'nke'], domain: 'nike.com', label: 'NKE', bg: '#111111', fg: '#ffffff' },
    { keys: ['visa'], domain: 'visa.com', label: 'VISA', bg: '#1a1f71', fg: '#ffffff' },
    { keys: ['mastercard'], domain: 'mastercard.com', label: 'MC', bg: '#eb001b', fg: '#ffffff' },
    { keys: ['amex', 'american express', 'axp'], domain: 'americanexpress.com', label: 'AMEX', bg: '#2e77bc', fg: '#ffffff' },

    // Gaming, Crowdfunding y Coleccionismo
    { keys: ['cs2', 'csgo', 'counter strike', 'counter-strike'], domain: 'counter-strike.net', label: 'CS2', bg: '#eab308', fg: '#0f172a' },
    { keys: ['steam'], domain: 'steampowered.com', label: 'STM', bg: '#1b2838', fg: '#ffffff' },
    { keys: ['urbanitae'], domain: 'urbanitae.com', label: 'URB', bg: '#0f2d52', fg: '#ffffff' },
    { keys: ['wecity'], domain: 'wecity.com', label: 'WCT', bg: '#111827', fg: '#ffffff' },
    { keys: ['civislend'], domain: 'civislend.com', label: 'CIV', bg: '#0b4f6c', fg: '#ffffff' },
    { keys: ['mintos'], domain: 'mintos.com', label: 'MNT', bg: '#16a34a', fg: '#ffffff' },
    { keys: ['housers'], domain: 'housers.com', label: 'HSR', bg: '#1d4ed8', fg: '#ffffff' },
    { keys: ['valorant'], domain: 'playvalorant.com', label: 'VAL', bg: '#ff4655', fg: '#ffffff' },
    { keys: ['league of legends', 'lol'], domain: 'leagueoflegends.com', label: 'LoL', bg: '#0a323c', fg: '#c89b3c' },
    { keys: ['fortnite'], domain: 'fortnite.com', label: 'FN', bg: '#2563eb', fg: '#ffffff' },
    { keys: ['playstation', 'ps5'], domain: 'playstation.com', label: 'PS', bg: '#003791', fg: '#ffffff' },
    { keys: ['xbox'], domain: 'xbox.com', label: 'XBX', bg: '#107c10', fg: '#ffffff' },
    { keys: ['nintendo'], domain: 'nintendo.com', label: 'NTN', bg: '#e60012', fg: '#ffffff' },
    { keys: ['lego'], domain: 'lego.com', label: 'LEGO', bg: '#d01012', fg: '#ffcf00' },
    { keys: ['rolex'], domain: 'rolex.com', label: 'RLX', bg: '#006039', fg: '#ffffff' },
    { keys: ['omega'], domain: 'omegawatches.com', label: 'Ω', bg: '#111111', fg: '#ffffff' },
    { keys: ['tudor'], domain: 'tudorwatch.com', label: 'TDR', bg: '#111111', fg: '#ffffff' },
    { keys: ['cartier'], domain: 'cartier.com', label: 'CTR', bg: '#7f1d1d', fg: '#ffffff' },
    { keys: ['tag heuer', 'tagheuer'], domain: 'tagheuer.com', label: 'TAG', bg: '#111111', fg: '#ffffff' },
    { keys: ['seiko', 'grand seiko'], domain: 'seikowatches.com', label: 'SKO', bg: '#0f172a', fg: '#ffffff' },
    { keys: ['patek philippe', 'patek'], domain: 'patek.com', label: 'PP', bg: '#1e293b', fg: '#e2c275' },
    { keys: ['audemars piguet', 'audemars'], domain: 'audemarspiguet.com', label: 'AP', bg: '#111827', fg: '#ffffff' },
    { keys: ['breitling'], domain: 'breitling.com', label: 'BRT', bg: '#facc15', fg: '#111827' },
    { keys: ['longines'], domain: 'longines.com', label: 'LNG', bg: '#0b2545', fg: '#ffffff' },
    { keys: ['tissot'], domain: 'tissotwatches.com', label: 'TIS', bg: '#dc2626', fg: '#ffffff' },
    { keys: ['casio', 'g-shock', 'gshock'], domain: 'casio.com', label: 'CSO', bg: '#1d4ed8', fg: '#ffffff' },
    { keys: ['pokemon'], domain: 'pokemon.com', label: 'PKM', bg: '#facc15', fg: '#1e3a8a' },

    // Suscripciones: Streaming, IA, Software, Telco, Gym y Seguros
    { keys: ['hbo', 'hbo max', 'hbomax'], domain: 'max.com', label: 'MAX', bg: '#002be7', fg: '#ffffff' },
    { keys: ['youtube', 'youtube premium', 'youtube music'], domain: 'youtube.com', label: 'YT', bg: '#ff0000', fg: '#ffffff' },
    { keys: ['icloud', 'icloud+'], domain: 'icloud.com', label: 'iC+', bg: '#3b82f6', fg: '#ffffff' },
    { keys: ['google one', 'google workspace'], domain: 'one.google.com', label: 'G1', bg: '#4285f4', fg: '#ffffff' },
    { keys: ['chatgpt', 'openai'], domain: 'openai.com', label: 'GPT', bg: '#10a37f', fg: '#ffffff' },
    { keys: ['claude', 'anthropic'], domain: 'claude.ai', label: 'CLD', bg: '#d97757', fg: '#ffffff' },
    { keys: ['dazn'], domain: 'dazn.com', label: 'DAZN', bg: '#0c161c', fg: '#f8f8f5' },
    { keys: ['filmin'], domain: 'filmin.es', label: 'FLM', bg: '#02ffa1', fg: '#0b0d12' },
    { keys: ['crunchyroll'], domain: 'crunchyroll.com', label: 'CR', bg: '#f47521', fg: '#ffffff' },
    { keys: ['skyshowtime'], domain: 'skyshowtime.com', label: 'SKY', bg: '#0b1026', fg: '#ffffff' },
    { keys: ['twitch'], domain: 'twitch.tv', label: 'TW', bg: '#9146ff', fg: '#ffffff' },
    { keys: ['audible'], domain: 'audible.com', label: 'AUD', bg: '#f8991d', fg: '#0b0d12' },
    { keys: ['canva'], domain: 'canva.com', label: 'CNV', bg: '#00c4cc', fg: '#ffffff' },
    { keys: ['notion'], domain: 'notion.so', label: 'NTN', bg: '#111111', fg: '#ffffff' },
    { keys: ['dropbox'], domain: 'dropbox.com', label: 'DBX', bg: '#0061ff', fg: '#ffffff' },
    { keys: ['github', 'copilot'], domain: 'github.com', label: 'GH', bg: '#181717', fg: '#ffffff' },
    { keys: ['cursor'], domain: 'cursor.com', label: 'CUR', bg: '#111827', fg: '#ffffff' },
    { keys: ['figma'], domain: 'figma.com', label: 'FIG', bg: '#a259ff', fg: '#ffffff' },
    { keys: ['1password'], domain: '1password.com', label: '1P', bg: '#0094f5', fg: '#ffffff' },
    { keys: ['bitwarden'], domain: 'bitwarden.com', label: 'BW', bg: '#175ddc', fg: '#ffffff' },
    { keys: ['proton', 'protonmail', 'protonvpn'], domain: 'proton.me', label: 'PRT', bg: '#6d4aff', fg: '#ffffff' },
    { keys: ['nordvpn'], domain: 'nordvpn.com', label: 'VPN', bg: '#4687ff', fg: '#ffffff' },
    { keys: ['duolingo'], domain: 'duolingo.com', label: 'DUO', bg: '#58cc02', fg: '#ffffff' },
    { keys: ['strava'], domain: 'strava.com', label: 'STR', bg: '#fc4c02', fg: '#ffffff' },
    { keys: ['digi', 'digi movil'], domain: 'digimobil.es', label: 'DIGI', bg: '#0056b3', fg: '#ffffff' },
    { keys: ['orange'], domain: 'orange.es', label: 'ORG', bg: '#ff7900', fg: '#ffffff' },
    { keys: ['vodafone'], domain: 'vodafone.es', label: 'VDF', bg: '#e60000', fg: '#ffffff' },
    { keys: ['o2'], domain: 'o2online.es', label: 'O2', bg: '#0019a5', fg: '#ffffff' },
    { keys: ['pepephone'], domain: 'pepephone.com', label: 'PEPE', bg: '#e60026', fg: '#ffffff' },
    { keys: ['lowi'], domain: 'lowi.es', label: 'LOWI', bg: '#7c3aed', fg: '#ffffff' },
    { keys: ['basic-fit', 'basicfit', 'basic fit'], domain: 'basic-fit.com', label: 'BF', bg: '#ff7000', fg: '#ffffff' },
    { keys: ['mcfit'], domain: 'mcfit.com', label: 'MCF', bg: '#111827', fg: '#facc15' },
    { keys: ['vivagym'], domain: 'vivagym.es', label: 'VG', bg: '#f97316', fg: '#ffffff' },
    { keys: ['altafit'], domain: 'altafitgymclub.com', label: 'ALTA', bg: '#dc2626', fg: '#ffffff' },
    { keys: ['mapfre'], domain: 'mapfre.es', label: 'MAP', bg: '#d81e05', fg: '#ffffff' },
    { keys: ['mutua', 'mutua madrilena'], domain: 'mutua.es', label: 'MM', bg: '#0055a5', fg: '#ffffff' },
    { keys: ['linea directa'], domain: 'lineadirecta.com', label: 'LD', bg: '#dc2626', fg: '#ffffff' },
    { keys: ['sanitas'], domain: 'sanitas.es', label: 'SAN', bg: '#0079c8', fg: '#ffffff' },
    { keys: ['adeslas'], domain: 'segurcaixaadeslas.es', label: 'ADE', bg: '#009ee0', fg: '#ffffff' },
    { keys: ['dkv'], domain: 'dkv.es', label: 'DKV', bg: '#84bd00', fg: '#0b0d12' }
  ];

  // Palabras personales o genéricas donde NO tiene sentido adivinar un dominio .com
  const PERSONAL_OR_GENERIC = new Set([
    'efectivo', 'cartera', 'metalico', 'cash', 'hucha', 'emergencia', 'ahorro', 'nomina', 'conjunta', 'compartida', 'comun',
    'piso', 'casa', 'vivienda', 'chalet', 'garaje', 'trastero', 'terreno', 'parcela', 'local', 'inmueble',
    'coche', 'moto', 'furgoneta', 'vehiculo', 'bici', 'bicicleta', 'oro', 'plata', 'cobre', 'petroleo', 'crudo', 'platino', 'paladio', 'lingote', 'materias',
    'reloj', 'relojes', 'joya', 'joyas', 'anillo', 'pulsera', 'diamante', 'bienes', 'digitales', 'dominio', 'licencia', 'coleccion',
    'hipoteca', 'prestamo', 'financiacion', 'deuda', 'fianza', 'hacienda', 'impuesto', 'irpf', 'iva', 'plazos', 'fraccionado', 'cuotas',
    'amigo', 'familiar', 'hermano', 'hermana', 'padre', 'madre', 'padres', 'pareja', 'dinero', 'devolucion',
    'gimnasio', 'gym', 'seguro', 'seguros', 'fibra', 'movil', 'telefono', 'internet', 'luz', 'electricidad', 'agua', 'gas', 'alquiler', 'comunidad', 'suscripcion', 'bono', 'cuota', 'parking', 'academia', 'clases',
    'otros', 'otro', 'varios', 'general', 'personal', 'principal', 'secundaria', 'segunda'
  ]);

  // Prefijos descriptivos que limpiamos antes de deducir un dominio en Capa 2
  const FILLER_WORDS = new Set([
    'cuenta', 'cuentas', 'corriente', 'remunerada', 'ahorro', 'deposito', 'conjunta', 'compartida', 'banco',
    'acciones', 'accion', 'etf', 'fondo', 'fondos', 'indexado', 'monetario', 'plan', 'inversion', 'bolsa',
    'cripto', 'crypto', 'criptomoneda', 'crowdfunding', 'crowdlending', 'tarjeta', 'credito', 'debito', 'skins', 'skin',
    'de', 'del', 'la', 'el', 'los', 'las', 'mi', 'mis', 'en', 'con', 'para', 'a'
  ]);

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // Precompilar expresiones regulares del catálogo una sola vez para acelerar el renderizado
  const COMPILED_CATALOG = BRAND_CATALOG.map((brand) => ({
    brand,
    patterns: brand.keys
      .map((k) => MP.utils.normalizeText(k).trim())
      .filter(Boolean)
      .map((normKey) => new RegExp(`(^|[^a-z0-9])${escapeRegex(normKey)}($|[^a-z0-9])`))
  }));

  // Marcas cuyas palabras clave coinciden con palabras comunes en español fuera de Inversiones/Otros
  const INVESTMENT_OR_OTHER_ONLY_DOMAINS = new Set(['meta.com', 'msci.com', 'strategy.com']);

  function findCatalogBrand(rawText, { allowCrypto = true, allowInvestmentOnly = true } = {}) {
    const normText = MP.utils.normalizeText(rawText).trim();
    if (!normText) return null;
    for (const entry of COMPILED_CATALOG) {
      if (!allowCrypto && entry.brand.cryptoSymbol) continue;
      if (!allowInvestmentOnly && entry.brand.domain && INVESTMENT_OR_OTHER_ONLY_DOMAINS.has(entry.brand.domain)) {
        continue;
      }
      for (const re of entry.patterns) {
        if (re.test(normText)) {
          return entry.brand;
        }
      }
    }
    return null;
  }

  function buildFaviconUrl(domain) {
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
  }

  function buildCryptoIconUrl(symbol) {
    return `https://assets.coincap.io/assets/icons/${encodeURIComponent(symbol.toLowerCase())}@2x.png`;
  }

  function inferSmartUrl(rawText, { category, effectiveTag, isFromCustomTag }) {
    const norm = MP.utils.normalizeText(rawText).trim();
    if (!norm || norm.length < 2) return null;

    // Nunca adivinar dominio en Vivienda o Pasivos salvo que venga de un tag personalizado
    if (!isFromCustomTag && (category === 'vivienda' || category === 'pasivos')) {
      return null;
    }

    // Si es claramente personal/genérico y no es un tag personalizado, saltar Capa 2
    if (!isFromCustomTag) {
      const words = norm.split(/[^a-z0-9]+/).filter(Boolean);
      if (words.some((w) => PERSONAL_OR_GENERIC.has(w))) {
        return null;
      }
    }

    // Limpiar palabras de relleno
    const tokens = norm
      .split(/[^a-z0-9]+/)
      .filter((t) => t && !FILLER_WORDS.has(t) && !/^\d+$/.test(t));

    if (tokens.length === 0) return null;

    // Si es una cripto con ticker corto (2-5 letras), intentar icono cripto primero
    const normTag = MP.utils.normalizeText(effectiveTag || '');
    if (normTag.includes('cripto') && tokens.length === 1 && /^[a-z]{2,5}$/.test(tokens[0])) {
      return buildCryptoIconUrl(tokens[0]);
    }

    // Construir dominio limpio (máximo 3 palabras unidas: ej. "bank of america" -> "bankofamerica.com")
    const slug = tokens.slice(0, 3).join('');
    if (slug.length < 3 || slug.length > 28) return null;
    return buildFaviconUrl(`${slug}.com`);
  }

  // Precomputar etiquetas integradas normalizadas por categoría una sola vez
  const BUILT_IN_TAGS_BY_CATEGORY = new Map(
    Object.entries(MP.utils.TAG_PRESETS || {}).map(([cat, tags]) => [
      cat,
      new Set(tags.map((t) => MP.utils.normalizeText(t).trim()))
    ])
  );

  function isCustomUserTag(tag, category) {
    if (!tag || !String(tag).trim()) return false;
    const normTag = MP.utils.normalizeText(tag).trim();
    const builtIns = BUILT_IN_TAGS_BY_CATEGORY.get(category);
    return !(builtIns && builtIns.has(normTag));
  }

  // Tickers muy cortos (1-2 letras) o específicos que solo evaluamos sobre el campo Ticker para evitar falsos positivos
  const TICKER_EXACT_MAP = {
    V: { domain: 'visa.com', label: 'V', bg: '#1a1f71', fg: '#ffffff' },
    MA: { domain: 'mastercard.com', label: 'MA', bg: '#eb001b', fg: '#ffffff' },
    KO: { domain: 'coca-colacompany.com', label: 'KO', bg: '#f40009', fg: '#ffffff' },
    PG: { domain: 'pg.com', label: 'PG', bg: '#003da5', fg: '#ffffff' },
    MC: { domain: 'lvmh.com', label: 'LVMH', bg: '#111827', fg: '#ffffff' },
    SAN: { domain: 'bancosantander.es', label: 'SAN', bg: '#ec0000', fg: '#ffffff' },
    JNJ: { domain: 'jnj.com', label: 'JNJ', bg: '#d51900', fg: '#ffffff' },
    COIN: { domain: 'coinbase.com', label: 'COIN', bg: '#0052ff', fg: '#ffffff' },
    VOO: { domain: 'vanguard.com', label: 'VOO', bg: '#96151d', fg: '#ffffff' },
    SPY: { domain: 'ssga.com', label: 'SPY', bg: '#1b365d', fg: '#ffffff' }
  };

  function findBrandByTicker(rawTicker) {
    const clean = MP.utils.normalizeTicker(rawTicker);
    if (!clean) return null;
    // Permitir tanto el ticker completo (ej. BRK.B) como la raíz sin mercado (ej. ITX.MC -> ITX, BTC-EUR -> BTC)
    const base = clean.split(/[.-]/)[0];
    if (TICKER_EXACT_MAP[clean]) return TICKER_EXACT_MAP[clean];
    if (TICKER_EXACT_MAP[base]) return TICKER_EXACT_MAP[base];
    return findCatalogBrand(clean) || (base !== clean ? findCatalogBrand(base) : null);
  }

  function buildBrandSpec(brand, source, allowExternal) {
    let imgUrl = null;
    if (allowExternal) {
      imgUrl = brand.cryptoSymbol ? buildCryptoIconUrl(brand.cryptoSymbol) : buildFaviconUrl(brand.domain);
    }
    return {
      source,
      imgUrl,
      fallbackBadge: {
        label: brand.label,
        bg: brand.bg,
        fg: brand.fg
      }
    };
  }

  function resolveLogoSpec(item, options = {}) {
    const { customTags = [], autoLogos = true } = options;
    const allowExternal = canUseExternalLogos(autoLogos);
    const category = item.category || 'otros';
    const cleanTicker = MP.utils.normalizeTicker(item.ticker);
    const effectiveTag = (item.tag && String(item.tag).trim())
      ? String(item.tag).trim()
      : MP.utils.detectItemTag(item.name || '', category, customTags, item.direction || 'pagar', cleanTicker);

    // Regla doble: si el tag es personalizado (ej. CS2), priorizar el TAG; si no, usar TICKER / NOMBRE
    const useCustomTag = isCustomUserTag(effectiveTag, category);
    const sourceText = useCustomTag ? effectiveTag : (item.name || '');

    // Capa 1A: Si tiene Ticker y no manda una etiqueta personalizada, probar el Ticker en el catálogo
    if (!useCustomTag && cleanTicker) {
      const tickerBrand = findBrandByTicker(cleanTicker);
      if (tickerBrand) {
        return buildBrandSpec(tickerBrand, 'ticker', allowExternal);
      }
    }

    // Capa 1B: Diccionario curado por nombre o etiqueta
    // En Vivienda (sin tag personalizado) no se deducen marcas de catálogo para evitar falsos positivos (ej. "Costa del Sol" -> Solana)
    const allowCatalogByName = useCustomTag || category !== 'vivienda';
    const isInvestOrOther = category === 'inversiones' || category === 'otros';
    const brand = allowCatalogByName
      ? findCatalogBrand(sourceText, {
          allowCrypto: useCustomTag || isInvestOrOther,
          allowInvestmentOnly: useCustomTag || isInvestOrOther
        })
      : null;
    if (brand) {
      return buildBrandSpec(brand, useCustomTag ? 'tag' : 'name', allowExternal);
    }

    // Si tiene Ticker pero no está en el catálogo curado, usar directamente el monograma limpio del ticker
    // (evita que Google Favicons devuelva un globo terráqueo genérico para empresas menos conocidas)
    const tickerFallbackBadge = (!useCustomTag && cleanTicker)
      ? { label: cleanTicker.split('.')[0].slice(0, 5), bg: '#1e293b', fg: '#e2e8f0' }
      : null;

    if (tickerFallbackBadge) {
      return {
        source: 'ticker',
        imgUrl: null,
        fallbackBadge: tickerFallbackBadge
      };
    }

    // Capa 2: Deducción inteligente de dominio / cripto para marcas nuevas sin ticker
    if (allowExternal) {
      const guessedUrl = inferSmartUrl(sourceText, {
        category,
        effectiveTag,
        isFromCustomTag: useCustomTag
      });
      if (guessedUrl) {
        return {
          source: useCustomTag ? 'tag' : 'name',
          imgUrl: guessedUrl,
          fallbackBadge: null
        };
      }
    }

    // Capa 3: Icono limpio de categoría
    return {
      source: 'category',
      imgUrl: null,
      fallbackBadge: null
    };
  }

  // Icono temático dedicado para Criptomoneda (₿ grande sin círculo, en el naranja de Otros Activos)
  const CRYPTO_B_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 5.5h5.8a3.1 3.1 0 0 1 0 6.2H7.5"/><path d="M7.5 11.7h6.6a3.3 3.3 0 0 1 0 6.6H7.5"/><line x1="7.5" y1="5.5" x2="7.5" y2="18.3"/><line x1="10" y1="2.8" x2="10" y2="5.5"/><line x1="13" y1="2.8" x2="13" y2="5.5"/><line x1="10" y1="18.3" x2="10" y2="21.2"/><line x1="13" y1="18.3" x2="13" y2="21.2"/></svg>`;

  // Icono temático dedicado para Oro (3 lingotes en pirámide sobre fondo dorado #d69601)
  const GOLD_BAR_PATH = '<path d="M-4.6-6.5H4.6Q6.8-6.5 7.5-4.4L9.6 3.5Q10.3 6.5 7.3 6.5H-7.3Q-10.3 6.5-9.6 3.5L-7.5-4.4Q-6.8-6.5-4.6-6.5Z" fill="#ffffff"/><path d="M-5.6 3.8L4.9-3.3L6.7 3.8Z" fill="#d69601" stroke="#d69601" stroke-width="0.6" stroke-linejoin="round"/>';
  const GOLD_BARS_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(32 23.5)">${GOLD_BAR_PATH}</g><g transform="translate(19.5 40.5)">${GOLD_BAR_PATH}</g><g transform="translate(44.5 40.5)">${GOLD_BAR_PATH}</g></svg>`;

  function isCryptoTagLabel(label) {
    const norm = MP.utils.normalizeText(label || '').trim();
    return norm.includes('cripto') || norm.includes('crypto');
  }

  function isGoldTagLabel(label) {
    const norm = MP.utils.normalizeText(label || '').trim();
    return /(^|[^a-z0-9])(oro|gold)($|[^a-z0-9])/.test(norm);
  }

  function applyFallbackContent(el, catMeta, iconClass, fallbackBadge, customSvg = null, customIconClass = '') {
    el.className = customIconClass ? `cat-icon ${customIconClass}` : `cat-icon ${iconClass}`;
    el.style.background = '';
    el.style.color = '';

    if (fallbackBadge) {
      el.classList.add('is-brand-badge');
      el.style.background = fallbackBadge.bg;
      el.style.color = fallbackBadge.fg;
      const span = document.createElement('span');
      span.className = 'brand-monogram';
      if (fallbackBadge.label.length >= 4) span.classList.add('is-compact');
      span.textContent = fallbackBadge.label;
      el.innerHTML = '';
      el.appendChild(span);
    } else if (customSvg) {
      el.innerHTML = customSvg;
    } else {
      el.innerHTML = catMeta.iconSvg;
    }
  }

  function renderSpecElement(spec, catMeta, iconClass) {
    const el = document.createElement('div');

    const mountImage = () => {
      const img = document.createElement('img');
      img.className = 'brand-logo-img';
      img.src = spec.imgUrl;
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      el.className = 'cat-icon has-logo';
      el.style.background = '';
      el.style.color = '';
      el.innerHTML = '';
      el.appendChild(img);
    };

    const allowExternal = canUseExternalLogos(true);
    const cached = (allowExternal && spec.imgUrl) ? urlStatusCache.get(spec.imgUrl) : null;
    if (cached === 'ok') {
      mountImage();
      return el;
    }

    // Pintar respaldo limpio mientras carga o si no hay imagen
    applyFallbackContent(el, catMeta, iconClass, spec.fallbackBadge, spec.customSvg || null, spec.customIconClass || '');

    if (!allowExternal || !spec.imgUrl || cached === 'fail') return el;

    // Precargar en memoria deduplicando URLs en vuelo (> 16px descarta el globo genérico de Google)
    const onReady = () => {
      if (el.isConnected !== false) {
        mountImage();
      }
    };

    const existingWaiters = inFlightProbes.get(spec.imgUrl);
    if (existingWaiters) {
      existingWaiters.add(onReady);
      return el;
    }

    const waiters = new Set([onReady]);
    inFlightProbes.set(spec.imgUrl, waiters);
    const myEpoch = externalEpoch;
    const probe = new Image();
    probe.referrerPolicy = 'no-referrer';
    probe.onload = () => {
      if (myEpoch !== externalEpoch) return;
      if (inFlightProbes.get(spec.imgUrl) === waiters) {
        inFlightProbes.delete(spec.imgUrl);
      }
      if (!canUseExternalLogos(true)) return;
      if (probe.naturalWidth > 16 && probe.naturalHeight > 16) {
        urlStatusCache.set(spec.imgUrl, 'ok');
        waiters.forEach((cb) => cb());
      } else {
        urlStatusCache.set(spec.imgUrl, 'fail');
      }
    };
    probe.onerror = () => {
      if (myEpoch !== externalEpoch) return;
      if (inFlightProbes.get(spec.imgUrl) === waiters) {
        inFlightProbes.delete(spec.imgUrl);
      }
      if (!externalLogosAllowed) return;
      urlStatusCache.set(spec.imgUrl, 'fail');
    };
    probe.src = spec.imgUrl;

    return el;
  }

  function renderIconElement(item, catMeta, iconClass, options = {}) {
    const spec = resolveLogoSpec(item, options);
    if (!spec.imgUrl && !spec.fallbackBadge) {
      const effectiveTag = (item.tag && String(item.tag).trim())
        ? String(item.tag).trim()
        : MP.utils.detectItemTag(item.name || '', item.category || 'otros', options.customTags || [], item.direction || 'pagar', item.ticker || '');
      if (isCryptoTagLabel(effectiveTag)) {
        spec.customSvg = CRYPTO_B_SVG;
        spec.customIconClass = 'is-crypto-tag';
      } else if (isGoldTagLabel(effectiveTag)) {
        spec.customSvg = GOLD_BARS_SVG;
        spec.customIconClass = 'is-gold-tag';
      }
    }
    return renderSpecElement(spec, catMeta, iconClass);
  }

  function resolveGroupLogoSpec(tagLabel, items, category, options = {}) {
    const { autoLogos = true, logoOverride = '' } = options;
    const allowExternal = canUseExternalLogos(autoLogos);

    // 0. Si el usuario personalizó un logo explícito para la carpeta
    const overrideClean = String(logoOverride || '').trim();
    if (overrideClean) {
      const overrideBrand = findCatalogBrand(overrideClean) || findBrandByTicker(overrideClean);
      if (overrideBrand) {
        return buildBrandSpec(overrideBrand, 'group-override', allowExternal);
      }
      if (isCryptoTagLabel(overrideClean)) {
        return {
          source: 'group-override',
          imgUrl: null,
          fallbackBadge: null,
          customSvg: CRYPTO_B_SVG,
          customIconClass: 'is-crypto-tag'
        };
      }
      if (isGoldTagLabel(overrideClean)) {
        return {
          source: 'group-override',
          imgUrl: null,
          fallbackBadge: null,
          customSvg: GOLD_BARS_SVG,
          customIconClass: 'is-gold-tag'
        };
      }
      if (allowExternal) {
        const guessedUrl = inferSmartUrl(overrideClean, {
          category,
          effectiveTag: overrideClean,
          isFromCustomTag: true
        });
        if (guessedUrl) {
          return {
            source: 'group-override',
            imgUrl: guessedUrl,
            fallbackBadge: null
          };
        }
      }
    }

    // 1. Si el nombre del tag corresponde directamente a una marca (ej. CS2, ETF TradeRepublic)
    const tagBrand = findCatalogBrand(tagLabel || '');
    if (tagBrand) {
      return buildBrandSpec(tagBrand, 'group-tag', allowExternal);
    }

    // 2. Si todos los elementos del grupo resuelven al mismo logo/marca (ej. varias cuentas del mismo banco)
    if (Array.isArray(items) && items.length > 0) {
      const specs = items.map((it) => resolveLogoSpec(it, options));
      const signatures = specs.map((s) => {
        if (s.imgUrl) return `img:${s.imgUrl}`;
        if (s.fallbackBadge) return `badge:${s.fallbackBadge.label}:${s.fallbackBadge.bg}`;
        return 'none';
      });
      const firstSig = signatures[0];
      if (firstSig !== 'none' && signatures.every((sig) => sig === firstSig)) {
        return specs[0];
      }
    }

    // 3. Iconos temáticos dedicados (Criptomoneda y Oro)
    if (isCryptoTagLabel(tagLabel)) {
      return {
        source: 'group-crypto',
        imgUrl: null,
        fallbackBadge: null,
        customSvg: CRYPTO_B_SVG,
        customIconClass: 'is-crypto-tag'
      };
    }
    if (isGoldTagLabel(tagLabel)) {
      return {
        source: 'group-gold',
        imgUrl: null,
        fallbackBadge: null,
        customSvg: GOLD_BARS_SVG,
        customIconClass: 'is-gold-tag'
      };
    }

    // 4. Marcas/bancos distintos -> icono genérico limpio de la categoría
    return {
      source: 'category',
      imgUrl: null,
      fallbackBadge: null
    };
  }

  function resolveSubscriptionLogoSpec(sub, options = {}) {
    const { autoLogos = true } = options;
    const allowExternal = canUseExternalLogos(autoLogos);
    const name = String(sub?.name || '').trim();

    const brand = findCatalogBrand(name, {
      allowCrypto: false,
      allowInvestmentOnly: true
    });
    if (brand) {
      return buildBrandSpec(brand, 'name', allowExternal);
    }

    if (allowExternal && name) {
      const guessedUrl = inferSmartUrl(name, {
        category: 'otros',
        effectiveTag: '',
        isFromCustomTag: false
      });
      if (guessedUrl) {
        return {
          source: 'name',
          imgUrl: guessedUrl,
          fallbackBadge: null
        };
      }
    }

    return {
      source: 'category',
      imgUrl: null,
      fallbackBadge: null
    };
  }

  function renderSubscriptionIconElement(sub, catMeta, options = {}) {
    const spec = resolveSubscriptionLogoSpec(sub, options);
    const iconClass = catMeta?.iconClass || 'sub-cat-otros';
    return renderSpecElement(spec, catMeta, iconClass);
  }

  function renderGroupIconElement(tagLabel, items, catMeta, iconClass, options = {}) {
    const spec = resolveGroupLogoSpec(tagLabel, items, catMeta?.key || 'otros', options);
    return renderSpecElement(spec, catMeta, iconClass);
  }

  MP.logos = {
    BRAND_CATALOG,
    setExternalEnabled,
    isExternalEnabled,
    clearCache,
    resolveLogoSpec,
    resolveGroupLogoSpec,
    resolveSubscriptionLogoSpec,
    renderIconElement,
    renderGroupIconElement,
    renderSubscriptionIconElement
  };
})();
