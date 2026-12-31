/**
 * Camada de dados dual-mode da Alle Closet:
 * - Modo Local: IndexedDB + fallback localStorage (funciona offline e via file:///)
 * - Modo Nuvem: Supabase (Auth + Postgres + Storage + Edge Function IA)
 */
(function (global) {
  const DB_NAME = 'alle_closet_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'app_state';
  const STATE_KEY = 'main';
  const FALLBACK_KEY = 'alle_closet_fallback_state';
  const CLOUD_CFG_KEY = 'alle_closet_cloud_cfg';

  let sbClient = null;
  let cachedCfgKey = '';

  function todayDDMM() {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${d}/${m}`;
  }

  function getNewArrivalsProducts() {
    const now = new Date().toISOString();
    return [
      {
        id: 'prod_nov_1a',
        name: 'Vestido Longo Gola Alta Cavado — Rosé',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Cintura assimétrica franzida.',
        photo: './fotos/vestido-gola-alta-rose.jpeg',
        variants: [
          { id: 'v_nov_1a', color: 'Rosé', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_1b',
        name: 'Vestido Longo Gola Alta Cavado — Verde Musgo',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Cintura assimétrica franzida.',
        photo: './fotos/vestido-gola-alta-verde.jpeg',
        variants: [
          { id: 'v_nov_1b', color: 'Verde Musgo', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_2a',
        name: 'Vestido Longo Manga Japonesa Drapeado — Vermelho',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Cintura drapeada com saia fluida.',
        photo: './fotos/vestido-drapeado-vermelho.jpeg',
        variants: [
          { id: 'v_nov_2a', color: 'Vermelho', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_2b',
        name: 'Vestido Longo Manga Japonesa Drapeado — Amarelo Manteiga',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Cintura drapeada com saia fluida.',
        photo: './fotos/vestido-drapeado-amarelo.jpeg',
        variants: [
          { id: 'v_nov_2b', color: 'Amarelo Manteiga', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_3a',
        name: 'Vestido Longo Cintura Marcada — Verde Menta',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Blusê leve com faixa estruturada na cintura.',
        photo: './fotos/vestido-cintura-marcada-menta.jpeg',
        variants: [
          { id: 'v_nov_3a', color: 'Verde Menta', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_4a',
        name: 'Vestido Longo Ombro a Ombro Manga Longa — Vinho',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Decote canoa/ombro a ombro com cintura assimétrica.',
        photo: './fotos/vestido-ombro-a-ombro-vinho.jpeg',
        variants: [
          { id: 'v_nov_4a', color: 'Vinho / Marsala', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_5a',
        name: 'Vestido Longo Decote Quadrado Alça Larga — Cereja',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Corpete estruturado com cintura em V.',
        photo: './fotos/vestido-decote-quadrado-cereja.jpeg',
        variants: [
          { id: 'v_nov_5a', color: 'Cereja', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_5b',
        name: 'Vestido Longo Decote Quadrado Alça Larga — Cinza Chumbo',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Corpete estruturado com cintura em V.',
        photo: './fotos/vestido-decote-quadrado-cinza.jpeg',
        variants: [
          { id: 'v_nov_5b', color: 'Cinza Chumbo', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
      {
        id: 'prod_nov_5c',
        name: 'Vestido Longo Decote Quadrado Alça Larga — Amarelo Manteiga',
        category: 'Vestidos',
        price: 145,
        cost: 0,
        notes: 'Corpete estruturado com cintura em V.',
        photo: './fotos/vestido-decote-quadrado-amarelo.jpeg',
        variants: [
          { id: 'v_nov_5c', color: 'Amarelo Manteiga', size: 'ÚNICO', qty: 1, photo: '' },
        ],
        createdAt: now,
      },
    ];
  }

  function createInitialState() {
    const today = todayDDMM();
    return {
      version: 1,
      catalogSeedVersion: 3,
      isDemoData: true,
      settings: {
        storeName: 'Alle Closet',
        birthdayMessage:
          'Olá {nome}! Tudo bem? 💕 Hoje é um dia muito especial e a Alle Closet passa para te desejar um feliz aniversário cheio de saúde, alegrias e muito estilo! 🎂✨',
        raffleTitle: 'Sorteio Alle Closet • 20/12/2026 às 16h',
        mpFeePercent: '',
      },
      products: getNewArrivalsProducts(),
      clients: [
        {
          id: 'cli_demo_1',
          name: 'Ana Paula Silva (Exemplo)',
          phone: '(11) 99999-1111',
          birthDate: `${today}/1994`,
          instagram: '@anapaula',
          notes: 'Gosta de vestidos midi tamanho M.',
          inRaffle: true,
          createdAt: new Date().toISOString(),
        },
        {
          id: 'cli_demo_2',
          name: 'Mariana Costa (Exemplo)',
          phone: '(11) 98888-2222',
          birthDate: '20/12/1991',
          instagram: '',
          notes: 'Prefere alfaiataria em tons neutros.',
          inRaffle: true,
          createdAt: new Date().toISOString(),
        },
      ],
      sales: [],
      expenses: [],
      raffleEntries: [
        {
          id: 'raf_demo_1',
          ticketNumber: 1,
          clientId: 'cli_demo_1',
          name: 'Ana Paula Silva (Exemplo)',
          phone: '(11) 99999-1111',
          birthDate: `${today}/1994`,
          createdAt: new Date().toISOString(),
        },
        {
          id: 'raf_demo_2',
          ticketNumber: 2,
          clientId: 'cli_demo_2',
          name: 'Mariana Costa (Exemplo)',
          phone: '(11) 98888-2222',
          birthDate: '20/12/1991',
          createdAt: new Date().toISOString(),
        },
      ],
      raffleWinner: null,
    };
  }

  function createEmptyState() {
    return {
      version: 1,
      catalogSeedVersion: 3,
      isDemoData: false,
      settings: {
        storeName: 'Alle Closet',
        birthdayMessage:
          'Olá {nome}! Tudo bem? 💕 Hoje é um dia muito especial e a Alle Closet passa para te desejar um feliz aniversário cheio de saúde, alegrias e muito estilo! 🎂✨',
        raffleTitle: 'Sorteio Alle Closet • 20/12/2026 às 16h',
        mpFeePercent: '',
      },
      products: [],
      clients: [],
      sales: [],
      expenses: [],
      raffleEntries: [],
      raffleWinner: null,
    };
  }

  // ---------- Config Nuvem (Supabase) ----------
  function getCloudConfig() {
    const fileCfg = global.ALLE_CONFIG || {};
    let savedCfg = {};
    try {
      const raw = localStorage.getItem(CLOUD_CFG_KEY);
      if (raw) savedCfg = JSON.parse(raw);
    } catch {
      savedCfg = {};
    }
    return {
      supabaseUrl: (fileCfg.supabaseUrl || savedCfg.supabaseUrl || '').trim(),
      supabaseAnonKey: (fileCfg.supabaseAnonKey || savedCfg.supabaseAnonKey || '').trim(),
      publicSiteUrl: (fileCfg.publicSiteUrl || savedCfg.publicSiteUrl || '').trim(),
    };
  }

  function saveCloudConfig(cfg) {
    localStorage.setItem(
      CLOUD_CFG_KEY,
      JSON.stringify({
        supabaseUrl: (cfg.supabaseUrl || '').trim(),
        supabaseAnonKey: (cfg.supabaseAnonKey || '').trim(),
        publicSiteUrl: (cfg.publicSiteUrl || '').trim(),
      })
    );
    sbClient = null;
    cachedCfgKey = '';
  }

  function getSupabaseClient() {
    const cfg = getCloudConfig();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !global.supabase?.createClient) {
      return null;
    }
    const key = `${cfg.supabaseUrl}|${cfg.supabaseAnonKey}`;
    if (!sbClient || cachedCfgKey !== key) {
      sbClient = global.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
      cachedCfgKey = key;
    }
    return sbClient;
  }

  function isCloudConfigured() {
    const cfg = getCloudConfig();
    return Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);
  }

  function isCloudReady() {
    return Boolean(getSupabaseClient());
  }

  async function getSession() {
    const sb = getSupabaseClient();
    if (!sb) return null;
    const { data, error } = await sb.auth.getSession();
    if (error) return null;
    return data?.session || null;
  }

  async function signIn(email, password) {
    const sb = getSupabaseClient();
    if (!sb) throw new Error('Supabase não configurado.');
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data.session;
  }

  async function signOut() {
    const sb = getSupabaseClient();
    if (!sb) return;
    await sb.auth.signOut();
  }

  // ---------- IndexedDB Local ----------
  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        reject(new Error('IndexedDB indisponível'));
        return;
      }
      const timer = setTimeout(() => {
        reject(new Error('Tempo esgotado ao abrir IndexedDB'));
      }, 450);

      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => {
          clearTimeout(timer);
          resolve(req.result);
        };
        req.onerror = () => {
          clearTimeout(timer);
          reject(req.error || new Error('Erro ao abrir IndexedDB'));
        };
        req.onblocked = () => {
          clearTimeout(timer);
          reject(new Error('IndexedDB bloqueado'));
        };
      } catch (err) {
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  function readFallback() {
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function writeFallback(state) {
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(state));
    } catch {
      // Ignora caso exceda limite do localStorage
    }
  }

  function migrateState(loaded) {
    if (!loaded) return createInitialState();
    if (!Array.isArray(loaded.expenses)) loaded.expenses = [];
    if (!loaded.settings) loaded.settings = createEmptyState().settings;
    if (loaded.settings.mpFeePercent === undefined) loaded.settings.mpFeePercent = '';
    const seedVer = loaded.catalogSeedVersion || 0;
    const arrivals = getNewArrivalsProducts();
    const arrivalMap = new Map(arrivals.map((p) => [p.id, p]));

    if (seedVer < 2) {
      if (loaded.isDemoData) {
        loaded.products = arrivals;
      } else {
        const existingIds = new Set((loaded.products || []).map((p) => p.id));
        const missing = arrivals.filter((p) => !existingIds.has(p.id));
        loaded.products = [...missing, ...(loaded.products || [])];
      }
    }

    if (seedVer < 3) {
      loaded.products = (loaded.products || []).map((p) => {
        const fresh = arrivalMap.get(p.id);
        if (fresh && !(Number(p.price) > 0)) {
          return { ...p, price: fresh.price, notes: fresh.notes };
        }
        return p;
      });
      loaded.catalogSeedVersion = 3;
    }
    return loaded;
  }

  async function loadLocalState() {
    try {
      const db = await openDatabase();
      const result = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(STATE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      if (result) return migrateState(result);
      return migrateState(readFallback());
    } catch {
      return migrateState(readFallback());
    }
  }

  async function saveLocalState(state) {
    writeFallback(state);
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(state, STATE_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Fallback já salvo
    }
  }

  // ---------- Mapeamento Postgres <-> App ----------
  function mapProductFromRow(r) {
    return {
      id: r.id,
      name: r.name,
      category: r.category,
      price: Number(r.price || 0),
      cost: Number(r.cost || 0),
      notes: r.notes || '',
      photo: r.photo || '',
      variants: Array.isArray(r.variants) ? r.variants : [],
      createdAt: r.created_at,
    };
  }

  function mapProductToRow(p) {
    return {
      id: p.id,
      name: p.name,
      category: p.category || 'Vestidos',
      price: Number(p.price || 0),
      cost: Number(p.cost || 0),
      notes: p.notes || '',
      photo: p.photo || '',
      variants: p.variants || [],
      created_at: p.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  function mapClientFromRow(r) {
    return {
      id: r.id,
      name: r.name,
      phone: r.phone,
      birthDate: r.birth_date || '',
      instagram: r.instagram || '',
      notes: r.notes || '',
      inRaffle: Boolean(r.in_raffle),
      createdAt: r.created_at,
    };
  }

  function mapClientToRow(c) {
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      birth_date: c.birthDate || '',
      instagram: c.instagram || '',
      notes: c.notes || '',
      in_raffle: Boolean(c.inRaffle),
      created_at: c.createdAt || new Date().toISOString(),
    };
  }

  function mapSaleFromRow(r) {
    return {
      id: r.id,
      productId: r.product_id,
      variantId: r.variant_id,
      productName: r.product_name,
      variantLabel: r.variant_label,
      qty: Number(r.qty || 1),
      unitPrice: Number(r.unit_price || 0),
      total: Number(r.total || 0),
      clientId: r.client_id || '',
      clientName: r.client_name || '',
      payment: r.payment || 'Pix',
      downPayment: Number(r.down_payment || 0),
      downPaymentMethod: r.down_payment_method || '',
      installments: Array.isArray(r.installments) ? r.installments : [],
      saleNotes: r.sale_notes || '',
      // Embalagem/entrega/envio (vendas antigas: extras vazio = zeros)
      giftWrap: Boolean(r.extras?.giftWrap),
      giftWrapFee: 0,
      giftType: r.extras?.giftType || '',
      giftCost: Number(r.extras?.giftCost || 0),
      deliveryFee: Number(r.extras?.deliveryFee || 0),
      deliveryNote: r.extras?.deliveryNote || '',
      shippingMethod: r.extras?.shippingMethod || 'retirada',
      shippingCost: Number(r.extras?.shippingCost || 0),
      shippingPayer: r.extras?.shippingPayer || 'cliente',
      shippingAdvanced: Boolean(r.extras?.shippingAdvanced),
      // Venda avulsa (sem peça): detalhes no JSON extras, sem coluna nova.
      avulsa: r.extras?.avulsa && typeof r.extras.avulsa === 'object' ? r.extras.avulsa : undefined,
      // Pagamento dividido/misto: lista dentro do JSON extras (sem coluna nova).
      splitPayments: Array.isArray(r.extras?.splitPayments) ? r.extras.splitPayments : undefined,
      createdAt: r.created_at,
    };
  }

  function mapSaleToRow(s) {
    return {
      id: s.id,
      // Avulsa não tem peça: null (não inventa produto). Se a coluna
      // product_id for NOT NULL/FK na nuvem, ver MIGRACAO-VENDA-AVULSA.md.
      product_id: s.avulsa ? null : s.productId,
      variant_id: s.avulsa ? null : s.variantId,
      product_name: s.productName,
      variant_label: s.variantLabel,
      qty: Number(s.qty || 1),
      unit_price: Number(s.unitPrice || 0),
      total: Number(s.total || 0),
      client_id: s.clientId || '',
      client_name: s.clientName || '',
      payment: s.payment || 'Pix',
      down_payment: Number(s.downPayment || 0),
      down_payment_method: s.downPaymentMethod || '',
      installments: Array.isArray(s.installments) ? s.installments : [],
      sale_notes: s.saleNotes || '',
      extras: {
        giftWrap: Boolean(s.giftWrap),
        giftWrapFee: 0,
        giftType: s.giftType || '',
        giftCost: Number(s.giftCost || 0),
        deliveryFee: Number(s.deliveryFee || 0),
        deliveryNote: s.deliveryNote || '',
        shippingMethod: s.shippingMethod || 'retirada',
        shippingCost: Number(s.shippingCost || 0),
        shippingPayer: s.shippingPayer || 'cliente',
        shippingAdvanced: Boolean(s.shippingAdvanced),
        ...(s.avulsa ? { avulsa: s.avulsa } : {}),
        ...(Array.isArray(s.splitPayments) && s.splitPayments.length > 1 ? { splitPayments: s.splitPayments } : {}),
      },
      created_at: s.createdAt || new Date().toISOString(),
    };
  }

  function mapRaffleFromRow(r) {
    return {
      id: r.id,
      ticketNumber: Number(r.ticket_number),
      clientId: r.client_id || '',
      name: r.name,
      phone: r.phone,
      birthDate: r.birth_date || '',
      createdAt: r.created_at,
    };
  }

  function mapRaffleToRow(r) {
    return {
      id: r.id,
      ticket_number: Number(r.ticketNumber),
      client_id: r.clientId || '',
      name: r.name,
      phone: r.phone,
      birth_date: r.birthDate || '',
      created_at: r.createdAt || new Date().toISOString(),
    };
  }

  // Caixa: lançamentos manuais (despesas e taxa de prova). TODO NUVEM:
  // criar tabela `expenses` (id text pk, kind text default 'out',
  // amount numeric, category text, date date, notes text,
  // payment_method text, recurring boolean, created_at/updated_at
  // timestamptz) com RLS igual às outras tabelas da loja, E adicionar
  // em `sales` a coluna `extras jsonb default '{}'::jsonb`
  // (embalagem/entrega/envio). Enquanto a
  // tabela não existe, as despesas ficam salvas LOCALMENTE neste aparelho
  // (IndexedDB/localStorage) e o app não quebra; quando a tabela existir,
  // load/save abaixo passam a sincronizar sem mudar o app.
  function mapExpenseFromRow(r) {
    return {
      id: r.id,
      kind: r.kind === 'in' ? 'in' : 'out',
      amount: Number(r.amount || 0),
      category: r.category || 'Outras',
      date: String(r.date || '').slice(0, 10),
      notes: r.notes || '',
      paymentMethod: r.payment_method || '',
      recurring: Boolean(r.recurring),
      createdAt: r.created_at,
      updatedAt: r.updated_at || r.created_at,
    };
  }

  function mapExpenseToRow(exp) {
    return {
      id: exp.id,
      kind: exp.kind === 'in' ? 'in' : 'out',
      amount: Number(exp.amount || 0),
      category: exp.category || 'Outras',
      date: String(exp.date || '').slice(0, 10),
      notes: exp.notes || '',
      payment_method: exp.paymentMethod || '',
      recurring: Boolean(exp.recurring),
      created_at: exp.createdAt || new Date().toISOString(),
      updated_at: exp.updatedAt || new Date().toISOString(),
    };
  }

  // ---------- Operações Unificadas (Local + Nuvem) ----------
  async function loadState() {
    const sb = getSupabaseClient();
    if (!sb) return loadLocalState();

    const session = await getSession();
    if (!session) return createEmptyState();

    const [setRes, prodRes, cliRes, saleRes, rafRes] = await Promise.all([
      sb.from('store_settings').select('*').eq('id', 'main').maybeSingle(),
      sb.from('products').select('*').order('created_at', { ascending: false }),
      sb.from('clients').select('*').order('created_at', { ascending: false }),
      sb.from('sales').select('*').order('created_at', { ascending: true }),
      sb.from('raffle_entries').select('*').order('ticket_number', { ascending: true }),
    ]);

    if (prodRes.error) throw prodRes.error;
    if (cliRes.error) throw cliRes.error;
    if (saleRes.error) throw saleRes.error;
    if (rafRes.error) throw rafRes.error;

    const settingsRow = setRes.data;

    // Caixa: tenta a tabela `expenses`; se ainda não existir na nuvem,
    // usa as despesas locais deste aparelho (sem quebrar o app).
    let expenses = [];
    let mpFeePercent = '';
    try {
      const expRes = await sb.from('expenses').select('*').order('date', { ascending: false });
      if (!expRes.error && Array.isArray(expRes.data)) {
        expenses = expRes.data.map(mapExpenseFromRow);
        try {
          const local = await loadLocalState();
          mpFeePercent = local?.settings?.mpFeePercent || '';
        } catch {}
      } else {
        throw expRes.error || new Error('expenses indisponível');
      }
    } catch {
      try {
        const local = await loadLocalState();
        expenses = Array.isArray(local?.expenses) ? local.expenses : [];
        mpFeePercent = local?.settings?.mpFeePercent || '';
      } catch {
        expenses = [];
      }
    }

    return {
      version: 1,
      catalogSeedVersion: 3,
      isDemoData: false,
      settings: {
        storeName: settingsRow?.store_name || 'Alle Closet',
        birthdayMessage:
          settingsRow?.birthday_message || createEmptyState().settings.birthdayMessage,
        raffleTitle: settingsRow?.raffle_title || 'Sorteio Alle Closet • 20/12/2026 às 16h',
        mpFeePercent,
      },
      products: (prodRes.data || []).map(mapProductFromRow),
      clients: (cliRes.data || []).map(mapClientFromRow),
      sales: (saleRes.data || []).map(mapSaleFromRow),
      expenses,
      raffleEntries: (rafRes.data || []).map(mapRaffleFromRow),
      raffleWinner: settingsRow?.raffle_winner || null,
    };
  }

  async function saveState(state) {
    // Sempre guarda local: é onde vivem as despesas do caixa enquanto a
    // tabela `expenses` não existe na nuvem (e serve de cópia offline).
    await saveLocalState(state);
  }

  async function saveExpense(state, expense) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return { cloud: false };
    try {
      const { error } = await sb.from('expenses').upsert(mapExpenseToRow(expense));
      if (error) throw error;
      return { cloud: true };
    } catch {
      // Sem tabela de caixa na nuvem ainda: fica só local, sem quebrar.
      return { cloud: false };
    }
  }

  async function deleteExpense(state, expenseId) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return { cloud: false };
    try {
      const { error } = await sb.from('expenses').delete().eq('id', expenseId);
      if (error) throw error;
      return { cloud: true };
    } catch {
      return { cloud: false };
    }
  }

  async function saveProduct(state, product) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('products').upsert(mapProductToRow(product));
    if (error) throw error;
  }

  async function deleteProduct(state, productId) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('products').delete().eq('id', productId);
    if (error) throw error;
  }

  async function saveClient(state, client) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('clients').upsert(mapClientToRow(client));
    if (error) throw error;
  }

  async function deleteClient(state, clientId) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('clients').delete().eq('id', clientId);
    if (error) throw error;
  }

  async function saveSale(state, sale, updatedProduct) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    let saleRes = await sb.from('sales').upsert(mapSaleToRow(sale));
    if (saleRes.error && /extras/.test(String(saleRes.error.message || ''))) {
      // Coluna extras ainda não criada na nuvem: salva a venda sem os
      // campos novos (ficam guardados localmente) em vez de quebrar.
      const row = mapSaleToRow(sale);
      delete row.extras;
      saleRes = await sb.from('sales').upsert(row);
    }
    if (saleRes.error) throw saleRes.error;
    if (updatedProduct) {
      const prodRes = await sb.from('products').upsert(mapProductToRow(updatedProduct));
      if (prodRes.error) throw prodRes.error;
    }
  }

  async function deleteSale(state, saleId, updatedProduct) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('sales').delete().eq('id', saleId);
    if (error) throw error;
    if (updatedProduct) {
      const prodRes = await sb.from('products').upsert(mapProductToRow(updatedProduct));
      if (prodRes.error) throw prodRes.error;
    }
  }

  async function saveRaffleEntry(state, entry) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('raffle_entries').upsert(mapRaffleToRow(entry));
    if (error) throw error;
  }

  async function deleteRaffleEntry(state, entryId) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('raffle_entries').delete().eq('id', entryId);
    if (error) throw error;
  }

  async function saveSettings(state) {
    await saveLocalState(state);
    const sb = getSupabaseClient();
    if (!sb) return;
    const { error } = await sb.from('store_settings').upsert({
      id: 'main',
      store_name: state.settings.storeName || 'Alle Closet',
      birthday_message: state.settings.birthdayMessage || '',
      raffle_title: state.settings.raffleTitle || '',
      raffle_winner: state.raffleWinner || null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }

  async function uploadPhotoDataUrl(dataUrl, fileNamePrefix = 'peca') {
    const sb = getSupabaseClient();
    if (!sb || !dataUrl || !dataUrl.startsWith('data:image')) {
      return dataUrl;
    }
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const fileName = `${fileNamePrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.jpg`;
    const { error } = await sb.storage
      .from('product-photos')
      .upload(fileName, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
    const { data } = sb.storage.from('product-photos').getPublicUrl(fileName);
    return data.publicUrl;
  }

  async function pushLocalStateToCloud() {
    const sb = getSupabaseClient();
    if (!sb) throw new Error('Conecte ao Supabase primeiro.');
    const local = await loadLocalState();
    const realProducts = (local.products || []).filter((p) => !p.id.startsWith('prod_demo_'));
    const realClients = (local.clients || []).filter((c) => !c.id.startsWith('cli_demo_'));
    const realSales = local.sales || [];
    const realRaffle = (local.raffleEntries || []).filter((r) => !r.id.startsWith('raf_demo_'));

    if (realProducts.length) {
      const { error } = await sb.from('products').upsert(realProducts.map(mapProductToRow));
      if (error) throw error;
    }
    if (realClients.length) {
      const { error } = await sb.from('clients').upsert(realClients.map(mapClientToRow));
      if (error) throw error;
    }
    if (realSales.length) {
      const { error } = await sb.from('sales').upsert(realSales.map(mapSaleToRow));
      if (error) throw error;
    }
    if (realRaffle.length) {
      const { error } = await sb.from('raffle_entries').upsert(realRaffle.map(mapRaffleToRow));
      if (error) throw error;
    }
    await saveSettings(local);
    return {
      products: realProducts.length,
      clients: realClients.length,
      sales: realSales.length,
      raffleEntries: realRaffle.length,
    };
  }

  async function scanRafflePhoto(imageBase64) {
    const sb = getSupabaseClient();
    if (!sb) {
      throw new Error('Conecte o sistema na nuvem (Supabase) para ativar a leitura por foto.');
    }
    const { data, error } = await sb.functions.invoke('scan-raffle-ticket', {
      body: { imageBase64 },
    });
    if (error) throw error;
    return data;
  }

  function exportBackupFile(state) {
    const payload = JSON.stringify(state, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dateStr = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alle-closet-backup-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function parseBackupFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.clients)) {
            reject(new Error('Arquivo de backup inválido.'));
            return;
          }
          // Backup inclui o caixa (expenses) quando presente; backup antigo
          // sem caixa continua válido.
          if (!Array.isArray(parsed.expenses)) parsed.expenses = [];
          if (!Array.isArray(parsed.sales)) parsed.sales = [];
          if (!parsed.settings) parsed.settings = createEmptyState().settings;
          if (parsed.settings.mpFeePercent === undefined) parsed.settings.mpFeePercent = '';
          resolve(parsed);
        } catch {
          reject(new Error('Não foi possível ler o arquivo JSON.'));
        }
      };
      reader.onerror = () => reject(new Error('Falha ao ler arquivo.'));
      reader.readAsText(file);
    });
  }

  global.AlleStorage = {
    createInitialState,
    createEmptyState,
    getCloudConfig,
    saveCloudConfig,
    isCloudConfigured,
    isCloudReady,
    getSupabaseClient,
    getSession,
    signIn,
    signOut,
    loadState,
    loadLocalState,
    saveState,
    saveProduct,
    deleteProduct,
    saveClient,
    deleteClient,
    saveSale,
    deleteSale,
    saveExpense,
    deleteExpense,
    saveRaffleEntry,
    deleteRaffleEntry,
    saveSettings,
    uploadPhotoDataUrl,
    pushLocalStateToCloud,
    scanRafflePhoto,
    exportBackupFile,
    parseBackupFile,
  };
})(window);
