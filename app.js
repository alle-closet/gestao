/**
 * Lógica principal do sistema de gestão da Alle Closet.
 */
(function () {
  let state = null;
  let activeView = 'stock';
  let activeClientTab = 'all';
  let clientsVisible = 10; // lista de clientes de 10 em 10 (pedido de Luiz, 29/12/2026)
  let activeSalesTab = 'all';
  let activeSalesPane = 'receber';
  let salesSearchTerm = '';
  let activeCashFilter = 'month';
  let cashSearchTerm = '';
  const expandedSales = new Set();
  let currentPhotoData = '';

  const $ = (id) => document.getElementById(id);

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(value) {
    return Number(value || 0).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    });
  }

  function formatPriceOrPending(price) {
    return Number(price) > 0
      ? `<span class="product-price">${formatMoney(price)}</span>`
      : '<span class="price-pending">Preço a definir</span>';
  }

  function formatDateShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function toLocalISODate(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addMonthsISO(isoDate, months) {
    const base = isoDate ? new Date(`${isoDate}T12:00:00`) : new Date();
    const origDay = base.getDate();
    base.setMonth(base.getMonth() + months);
    if (base.getDate() !== origDay) {
      base.setDate(0);
    }
    return toLocalISODate(base);
  }

  function formatISODateBR(isoDate) {
    if (!isoDate) return '';
    const parts = String(isoDate).slice(0, 10).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatISODateShortBR(isoDate) {
    if (!isoDate) return '';
    const parts = String(isoDate).slice(0, 10).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}`;
  }

  // Diferença em dias entre duas datas ISO (yyyy-mm-dd), sem erro de fuso:
  // compara só ano/mês/dia em UTC, ignorando hora e horário de verão.
  function daysUntilISO(isoDate, todayStr) {
    const toDayNumber = (iso) => {
      const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
      return Math.round(Date.UTC(y, m - 1, d) / 86400000);
    };
    return toDayNumber(isoDate) - toDayNumber(todayStr);
  }

  // Selo discreto de vencimento no cartão da cliente (A receber).
  // Só a data muda de cor; o nome nunca pisca. Atrasada ganha uma
  // bolinha pulsando ao lado da data.
  function dueBadgeHtml(nextDue, todayStr) {
    if (!nextDue) return '';
    const diff = daysUntilISO(nextDue, todayStr);
    const short = formatISODateShortBR(nextDue);
    if (diff < 0) {
      const days = Math.abs(diff);
      return `<span class="badge badge-due-overdue"><span class="due-dot" aria-hidden="true"></span>atrasada há ${days} ${days === 1 ? 'dia' : 'dias'} · ${short}</span>`;
    }
    if (diff === 0) {
      return `<span class="badge badge-due-today">vence hoje · ${short}</span>`;
    }
    if (diff === 1) {
      return `<span class="badge badge-due-soon">vence amanhã · ${short}</span>`;
    }
    if (diff <= 3) {
      return `<span class="badge badge-due-soon">vence ${short} · em ${diff} dias</span>`;
    }
    return `<span class="badge badge-due-far">vence ${short} · em ${diff} dias</span>`;
  }

  // Venda avulsa: compra fora do sistema, sem peça do estoque.
  // Detalhes vivem em sale.avulsa (nuvem: dentro do JSON sales.extras).
  function saleAvulsa(sale) {
    const a = sale?.avulsa;
    if (!a || typeof a !== 'object') return null;
    return {
      description: String(a.description || sale.productName || 'Venda avulsa'),
      saleDate: String(a.saleDate || '').slice(0, 10),
      downPaymentDate: String(a.downPaymentDate || '').slice(0, 10),
      settlementDiscount: Math.max(0, Math.round((Number(a.settlementDiscount) || 0) * 100) / 100),
      settlementNote: String(a.settlementNote || ''),
    };
  }
  function isAvulsaSale(sale) { return Boolean(saleAvulsa(sale)); }
  function saleDisplayName(sale) {
    const a = saleAvulsa(sale);
    return a ? `📝 ${a.description}` : `${sale.productName || 'Peça'}${sale.variantLabel ? ` (${sale.variantLabel})` : ''}`;
  }

  function getSaleFinancials(sale) {
    const total = Number(sale.total || 0);
    const list = Array.isArray(sale.installments) ? sale.installments : [];
    if (list.length === 0) {
      return {
        isInstallment: false,
        downPayment: 0,
        received: total,
        pendingAmount: 0,
        pendingCount: 0,
        overdueCount: 0,
        isSettled: true,
      };
    }
    const today = toLocalISODate();
    const downPayment = Number(sale.downPayment || 0);
    const paidSum = list.filter((i) => i.paid).reduce((s, i) => s + Number(i.paidAmount ?? i.amount ?? 0), 0);
    const discountSum = list.filter((i) => i.paid).reduce((s, i) => s + Number(i.discount || 0), 0);
    const open = list.filter((i) => !i.paid);
    const pendingAmount = open.reduce((s, i) => s + Number(i.amount || 0), 0);
    const overdueCount = open.filter((i) => i.dueDate && i.dueDate < today).length;
    return {
      isInstallment: true,
      downPayment,
      received: downPayment + paidSum,
      discountApplied: discountSum,
      pendingAmount,
      pendingCount: open.length,
      overdueCount,
      isSettled: open.length === 0,
    };
  }

  function buildInstallmentReminderUrl(sale, inst) {
    const client =
      (sale.clientId && state.clients.find((c) => c.id === sale.clientId)) ||
      (sale.clientName && state.clients.find((c) => c.name === sale.clientName));
    if (!client?.phone) return '';
    const firstName = String(client.name || '').trim().split(/\s+/)[0] || 'querida';
    const totalInst = (sale.installments || []).length;
    const dueStr = inst.dueDate ? ` com previsão para ${formatISODateBR(inst.dueDate)}` : '';
    const msg = `Olá ${firstName}! Tudo bem? 💕 Passando com carinho para lembrar da parcela ${inst.number}/${totalInst} (${formatMoney(inst.amount)}) da sua compra na Alle Closet (${sale.productName})${dueStr}. Qualquer dúvida estou à disposição! ✨`;
    return buildWhatsAppUrl(client.phone, msg);
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function persist() {
    await window.AlleStorage.saveState(state);
  }

  // ---------- Helpers de Data & WhatsApp ----------
  function parseBirthDayMonth(birthStr) {
    if (!birthStr) return null;
    const parts = birthStr.trim().split('/');
    if (parts.length < 2) return null;
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    if (!day || !month || day < 1 || day > 31 || month < 1 || month > 12) return null;
    return { day, month };
  }

  function isBirthdayToday(birthStr) {
    const parsed = parseBirthDayMonth(birthStr);
    if (!parsed) return false;
    const now = new Date();
    return parsed.day === now.getDate() && parsed.month === now.getMonth() + 1;
  }

  function isBirthdayThisMonth(birthStr) {
    const parsed = parseBirthDayMonth(birthStr);
    if (!parsed) return false;
    return parsed.month === new Date().getMonth() + 1;
  }

  // Telefone padrão da loja: "DD 9XXXX-XXXX" (sem parênteses, DDD de cada
  // cliente preservado). Celular antigo sem o 9 ganha o 9; fixo fica 8 dígitos.
  function phoneDigitsBR(phone) {
    let digits = String(phone || '').replace(/\D/g, '');
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
      digits = digits.slice(2);
    }
    return digits;
  }

  function canonicalPhoneBR(phone) {
    const digits = phoneDigitsBR(phone);
    if (digits.length === 10 && /[6-9]/.test(digits[2])) {
      return `${digits.slice(0, 2)}9${digits.slice(2)}`;
    }
    return digits.length === 10 || digits.length === 11 ? digits : '';
  }

  function isValidPhoneBR(phone) {
    const digits = canonicalPhoneBR(phone);
    if (!digits || digits[0] === '0') return false;
    return digits.length === 11 ? digits[2] === '9' : /[2-5]/.test(digits[2]);
  }

  function formatPhoneBR(phone) {
    if (!isValidPhoneBR(phone)) return '';
    const digits = canonicalPhoneBR(phone);
    const splitAt = digits.length === 11 ? 7 : 6;
    return `${digits.slice(0, 2)} ${digits.slice(2, splitAt)}-${digits.slice(splitAt)}`;
  }

  function displayPhoneBR(phone) {
    return formatPhoneBR(phone) || String(phone || '').trim();
  }

  function normalizePhoneBR(phone) {
    return isValidPhoneBR(phone) ? `55${canonicalPhoneBR(phone)}` : '';
  }

  function maskPhoneInput(input) {
    let digits = String(input.value || '').replace(/\D/g, '');
    if (String(input.value || '').trim().startsWith('+') && digits.startsWith('55')) {
      digits = digits.slice(2);
    }
    digits = phoneDigitsBR(digits).slice(0, 11);
    if (digits.length <= 2) input.value = digits;
    else if (digits.length <= 6) input.value = `${digits.slice(0, 2)} ${digits.slice(2)}`;
    else {
      const splitAt = digits.length === 11 ? 7 : 6;
      input.value = `${digits.slice(0, 2)} ${digits.slice(2, splitAt)}-${digits.slice(splitAt)}`;
    }
  }

  function buildWhatsAppUrl(phone, message) {
    const num = normalizePhoneBR(phone);
    if (!num) return '#';
    return `https://wa.me/${num}?text=${encodeURIComponent(message || '')}`;
  }

  function buildBirthdayMessage(clientName) {
    const firstName = String(clientName || '').trim().split(/\s+/)[0] || 'querida';
    const template =
      state.settings?.birthdayMessage ||
      'Olá {nome}! 💕 Feliz aniversário! A equipe da Alle Closet te deseja um dia maravilhoso! 🎂✨';
    return template.replace(/\{nome\}/gi, firstName);
  }

  function maskDateInput(input) {
    let v = input.value.replace(/\D/g, '').slice(0, 8);
    if (v.length >= 5) v = `${v.slice(0, 2)}/${v.slice(2, 4)}/${v.slice(4)}`;
    else if (v.length >= 3) v = `${v.slice(0, 2)}/${v.slice(2)}`;
    input.value = v;
  }

  // ---------- Compressão leve de imagem para fotos de peças ----------
  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 480;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // ---------- Navegação e Modais ----------
  function switchView(view) {
    activeView = view;
    document.querySelectorAll('.view').forEach((el) => {
      el.classList.toggle('active', el.id === `view-${view}`);
    });
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    renderAll();
  }

  function openModal(id) {
    $(id).classList.add('open');
  }

  function closeModal(id) {
    $(id).classList.remove('open');
  }

  // ---------- Estoque helpers ----------
  function getProductTotalQty(product) {
    return (product.variants || []).reduce((sum, v) => sum + Number(v.qty || 0), 0);
  }

  function getStockBadge(total) {
    if (total <= 0) return '<span class="badge badge-err">Esgotada</span>';
    if (total <= 2) return `<span class="badge badge-warn">Restam ${total}</span>`;
    return `<span class="badge badge-ok">${total} em estoque</span>`;
  }

  // ---------- Render: Início ----------

  function raffleConfig() {
    try { const c = JSON.parse(state.settings?.raffleTitle || ''); if (c && typeof c === 'object') return {active:!!c.active,start:c.start||'',end:c.end||'',draw:c.draw||''}; } catch {}
    return {active:false,start:'',end:'',draw:''};
  }
  function rafflePeriodLabel(c=raffleConfig()){ const f=d=>d?d.split('-').reverse().join('/') : ''; return c.active ? `Compras de ${f(c.start)} a ${f(c.end)}${c.draw?` • Sorteio ${f(c.draw)}`:''}` : 'Sem sorteio ativo'; }
  function inRafflePeriod(date=new Date(),c=raffleConfig()){ if(!c.active||!c.start||!c.end) return false; const d=toLocalISODate(date); return d>=c.start && d<=c.end; }
  function currentRaffleEntries(){ const c=raffleConfig(); if(!c.active) return []; return state.raffleEntries.filter(r=>{const d=toLocalISODate(new Date(r.createdAt)); return d>=c.start && d<=c.end;}); }
  function renderHome() {
    $('demo-banner').style.display = state.isDemoData ? 'flex' : 'none';

    const totalPieces = state.products.reduce((s, p) => s + getProductTotalQty(p), 0);
    const lowCount = state.products.filter((p) => getProductTotalQty(p) <= 2).length;
    const bdaysMonth = state.clients.filter((c) => isBirthdayThisMonth(c.birthDate));
    const bdaysToday = state.clients.filter((c) => isBirthdayToday(c.birthDate));

    const todayStr = toLocalISODate();
    const salesToday = state.sales
      .filter((s) => toLocalISODate(new Date(s.createdAt)) === todayStr)
      .reduce((sum, s) => sum + Number(s.total || 0), 0);

    // Hero + vendas recentes (29/12/2026)
    try {
      const monthStr = todayStr.slice(0, 7);
      const movs = cashMovements();
      const entered = movs.filter((m) => m.kind === 'in' && m.date.slice(0, 7) === monthStr).reduce((x, m) => x + m.amount, 0);
      const out = movs.filter((m) => m.kind === 'out' && m.date.slice(0, 7) === monthStr).reduce((x, m) => x + m.amount, 0);
      const salesCountToday = state.sales.filter((s) => toLocalISODate(new Date(s.createdAt)) === todayStr).length;
      const hideMoney = localStorage.getItem('alle-hide-money') === '1';
      const mv = (v) => hideMoney ? 'R$ ••••' : formatMoney(v);
      $('home-hero').innerHTML = `<div class="home-hero"><div><div class="hero-label">Vendas hoje</div><div class="hero-value">${mv(salesToday)}</div><div class="hero-sub">${salesCountToday} venda(s) hoje</div></div><div class="hero-phrase">Nunca foi sorte,<br>sempre foi Deus e oração 🙏</div><div><div class="hero-label">Sobrou no mês</div><div class="hero-value gold">${mv(entered - out)}</div><div class="hero-sub">${hideMoney ? 'valores escondidos' : 'entrou ' + formatMoney(entered) + ' no mês'}</div></div><button class="btn btn-soft btn-sm" id="btn-toggle-money" title="Mostrar/esconder valores" style="position:absolute;top:16px;right:16px;">${hideMoney ? '👁️ Mostrar' : '👁️ Esconder'}</button></div>`;
      const tgl = $('btn-toggle-money');
      if (tgl) tgl.onclick = () => { localStorage.setItem('alle-hide-money', hideMoney ? '0' : '1'); renderHome(); };
      const recent = [...state.sales].sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt)).slice(0, 3);
      $('home-recent-sales').innerHTML = recent.length ? '<div class="list-stack">' + recent.map((sale) => {
        const prod = state.products.find((pr) => pr.id === sale.productId) || state.products.find((pr) => pr.name === sale.productName);
        const photo = prod?.photo || '';
        const when = new Date(sale.createdAt);
        const whenLabel = toLocalISODate(when) === todayStr ? 'hoje ' + when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : formatISODateBR(toLocalISODate(when));
        return `<div class="row-card">${photo ? `<img class="recent-sale-photo" src="${escapeHtml(photo)}" alt="">` : ''}<div class="row-main"><strong>${escapeHtml(saleDisplayName(sale))}</strong><span class="row-meta">${whenLabel} • ${escapeHtml(salePaymentLabel(sale))}${sale.clientName ? ' • ' + escapeHtml(sale.clientName) : ''}</span></div><strong class="cash-pos">${formatMoney(sale.total)}</strong></div>`;
      }).join('') + '</div>' : '<div class="empty-state">Nenhuma venda ainda.</div>';
    } catch (e) { /* hero é enfeite: nunca quebra o Início */ }

    $('home-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Peças em Estoque</div>
        <div class="kpi-value">${totalPieces}</div>
        <div class="kpi-sub">${state.products.length} modelos cadastrados</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Clientes</div>
        <div class="kpi-value">${state.clients.length}</div>
        <div class="kpi-sub">${bdaysToday.length} aniversário(s) hoje</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Vendas Hoje</div>
        <div class="kpi-value">${formatMoney(salesToday)}</div>
        <div class="kpi-sub">${raffleConfig().active ? currentRaffleEntries().length + ' cupons no sorteio atual' : 'Sem sorteio ativo'}</div>
      </div>
    `;

    // Aniversariantes no Painel
    const bdayList = bdaysToday.length > 0 ? bdaysToday : bdaysMonth;
    if (bdayList.length === 0) {
      const bc = $('home-birthdays-card'); if (bc) bc.style.display = 'none';
      $('home-birthdays').innerHTML =
        '<div class="empty-state">Nenhuma cliente fazendo aniversário hoje ou neste mês ainda.</div>';
    } else {
      const bc = $('home-birthdays-card'); if (bc) bc.style.display = 'block';
      const heading =
        bdaysToday.length > 0
          ? `<div class="row-meta" style="margin-bottom:8px;color:var(--accent);font-weight:700;">🎉 Fazendo aniversário HOJE:</div>`
          : `<div class="row-meta" style="margin-bottom:8px;">📅 Aniversariantes deste mês:</div>`;

      $('home-birthdays').innerHTML =
        heading +
        '<div class="list-stack">' +
        bdayList
          .slice(0, 5)
          .map((c) => {
            const msg = buildBirthdayMessage(c.name);
            const url = buildWhatsAppUrl(c.phone, msg);
            return `
              <div class="row-card">
                <div class="row-main">
                  <strong>${escapeHtml(c.name)} ${isBirthdayToday(c.birthDate) ? '🎂' : ''}</strong>
                  <span class="row-meta">Nasc.: ${escapeHtml(c.birthDate)} • ${escapeHtml(displayPhoneBR(c.phone))}</span>
                </div>
                <a href="${url}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">💬 Parabéns WhatsApp</a>
              </div>
            `;
          })
          .join('') +
        '</div>';
    }

    // Parcelas a receber no Painel
    const todayIso = toLocalISODate();
    const openInstallments = [];
    state.sales.forEach((sale) => {
      (sale.installments || []).forEach((inst) => {
        if (!inst.paid) {
          openInstallments.push({ sale, inst });
        }
      });
    });
    openInstallments.sort((a, b) => String(a.inst.dueDate || '9999-99-99').localeCompare(String(b.inst.dueDate || '9999-99-99')));

    if (openInstallments.length === 0) {
      $('home-receivables-card').style.display = 'none';
      $('home-receivables').innerHTML = '';
    } else {
      $('home-receivables-card').style.display = 'none'; // Luiz: nome de cliente do crediário não aparece no Início
      const totalOpen = openInstallments.reduce((sum, x) => sum + Number(x.inst.amount || 0), 0);
      $('home-receivables').innerHTML =
        `<div class="row-meta" style="margin-bottom:8px;">Total em aberto: <strong style="color:var(--accent);">${formatMoney(totalOpen)}</strong> (${openInstallments.length} parcela(s))</div>` +
        '<div class="list-stack">' +
        openInstallments
          .slice(0, 5)
          .map(({ sale, inst }) => {
            const isOverdue = inst.dueDate && inst.dueDate < todayIso;
            const isToday = inst.dueDate && inst.dueDate === todayIso;
            const statusBadge = isOverdue
              ? '<span class="badge badge-err">Atrasada</span>'
              : isToday
              ? '<span class="badge badge-warn">Vence hoje</span>'
              : inst.dueDate ? `<span class="badge badge-soft">Prev.: ${formatISODateBR(inst.dueDate)}</span>` : '<span class="badge badge-soft">Sem vencimento</span>';
            const waUrl = buildInstallmentReminderUrl(sale, inst);
            return `
              <div class="row-card">
                <div class="row-main">
                  <strong>${escapeHtml(sale.clientName || 'Cliente avulsa')} — ${formatMoney(inst.amount)}</strong>
                  <span class="row-meta">${escapeHtml(sale.productName)} • Parcela ${inst.number}/${sale.installments.length} ${inst.dueDate ? `• Prev.: ${formatISODateBR(inst.dueDate)}` : ''}</span>
                </div>
                <div class="row-actions">
                  ${statusBadge}
                  ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">💬 Cobrar</a>` : ''}
                  <button class="btn btn-soft btn-sm" data-toggle-inst="${inst.number}" data-sale-id="${sale.id}">✅ Receber</button>
                </div>
              </div>
            `;
          })
          .join('') +
        '</div>';
    }

    // Atenção ao estoque
    const lowProducts = state.products.filter((p) => getProductTotalQty(p) <= 2);
    if (lowProducts.length === 0) {
      ($('home-low-stock')||{}).innerHTML = '<div class="row-meta">Tudo tranquilo no estoque! Nenhuma peça com saldo baixo.</div>';
    } else {
      ($('home-low-stock')||{}).innerHTML =
        '<div class="list-stack">' +
        lowProducts
          .slice(0, 6)
          .map((p) => {
            const total = getProductTotalQty(p);
            return `
              <div class="row-card">
                <div class="row-main">
                  <strong>${escapeHtml(p.name)}</strong>
                  <span class="row-meta">${escapeHtml(p.category)} • ${formatMoney(p.price)}</span>
                </div>
                <div class="row-actions">
                  ${getStockBadge(total)}
                  <button class="btn btn-soft btn-sm" data-edit-product="${p.id}">Ajustar</button>
                </div>
              </div>
            `;
          })
          .join('') +
        '</div>';
    }
  }

  // ---------- Render: Estoque ----------
  function populateStockFilterOptions() {
    const baseCats = ['Vestidos', 'Blusas', 'Bodys', 'Calças', 'Conjuntos', 'Saias', 'Shorts', 'Bermudas Jeans', 'Macacões', 'Macaquinhos', 'Acessórios'];
    const cats = [...new Set([...baseCats, ...state.products.map((p) => p.category).filter(Boolean)])].sort();
    const currentCat = $('stock-filter-cat').value;
    $('stock-filter-cat').innerHTML =
      '<option value="">Todas categorias</option>' +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    $('stock-filter-cat').value = cats.includes(currentCat) ? currentCat : '';

    const sizes = new Set();
    state.products.forEach((p) => (p.variants || []).forEach((v) => v.size && sizes.add(v.size.toUpperCase())));
    const sizeOrder = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'G1', 'G2', 'ÚNICO'];
    const sortedSizes = [...sizes].sort((a, b) => {
      const ia = sizeOrder.indexOf(a);
      const ib = sizeOrder.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
    const currentSize = $('stock-filter-size').value;
    $('stock-filter-size').innerHTML =
      '<option value="">Todos tamanhos</option>' +
      sortedSizes.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    $('stock-filter-size').value = sortedSizes.includes(currentSize) ? currentSize : '';
  }

  function renderStock() {
    populateStockFilterOptions();
    const query = $('stock-search').value.trim().toLowerCase();
    const cat = $('stock-filter-cat').value;
    const size = $('stock-filter-size').value;
    const avail = $('stock-filter-avail').value;

    const filtered = state.products.filter((p) => {
      if (cat && p.category !== cat) return false;
      if (size && !(p.variants || []).some((v) => String(v.size).toUpperCase() === size && Number(v.qty) > 0)) {
        return false;
      }
      const total = getProductTotalQty(p);
      if (avail === 'available' && total <= 0) return false;
      if (avail === 'noprice' && Number(p.price) > 0) return false;
      if (avail === 'low' && (total <= 0 || total > 2)) return false;
      if (avail === 'empty' && total > 0) return false;

      if (query) {
        const hay = [
          p.name,
          p.category,
          p.notes,
          ...(p.variants || []).map((v) => `${v.color} ${v.size}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      $('products-grid').innerHTML =
        '<div class="empty-state" style="grid-column:1/-1;">Nenhuma peça encontrada com esse filtro. Clique em <strong>+ Nova Peça</strong> para cadastrar.</div>';
      return;
    }

    $('products-grid').innerHTML = filtered
      .map((p) => {
        const total = getProductTotalQty(p);
        const thumb = p.photo
          ? `<img src="${p.photo}" alt="${escapeHtml(p.name)}" />`
          : '<span>👗</span>';

        const variantsHtml = (p.variants || [])
          .map(
            (v) => `
          <div class="variant-row">
            <div class="variant-label">
              ${
                v.photo
                  ? `<img src="${v.photo}" alt="${escapeHtml(v.color)}" class="var-mini-thumb" data-zoom-photo="${v.photo}" data-zoom-title="${escapeHtml(p.name)} — ${escapeHtml(v.color)}" data-zoom-caption="${Number(p.price) > 0 ? formatMoney(p.price) : 'Preço a definir'} • Tam. ${escapeHtml(v.size)} (${v.qty} disp.)" title="Ampliar foto ${escapeHtml(v.color)}" />`
                  : ''
              }
              <span class="size-pill">${escapeHtml(v.size)}</span>
              <span>${escapeHtml(v.color)}</span>
            </div>
            <div class="qty-controls">
              <button class="qty-btn" data-qty-delta="-1" data-prod-id="${p.id}" data-var-id="${v.id}" title="Diminuir">−</button>
              <strong style="min-width:18px;text-align:center;color:${Number(v.qty) <= 0 ? 'var(--err-text)' : 'var(--ink)'};">${v.qty}</strong>
              <button class="qty-btn" data-qty-delta="1" data-prod-id="${p.id}" data-var-id="${v.id}" title="Aumentar">+</button>
            </div>
          </div>
        `
          )
          .join('');

        return `
          <article class="product-card ${total <= 0 ? 'is-soldout' : total === 1 ? 'is-last' : ''}">
            ${total <= 0 ? '<div class="stock-ribbon ribbon-soldout">ESGOTADA</div>' : total === 1 ? '<div class="stock-ribbon ribbon-last">ÚLTIMA PEÇA</div>' : ''}
            <div class="product-top">
              <div class="product-thumb ${p.photo ? 'clickable' : ''}" ${
          p.photo
            ? `data-zoom-photo="${p.photo}" data-zoom-title="${escapeHtml(p.name)}" data-zoom-caption="${Number(p.price) > 0 ? formatMoney(p.price) : 'Preço a definir'} • ${escapeHtml(p.category)}"`
            : ''
        }>${thumb}</div>
              <div class="product-info">
                <div class="product-cat">${escapeHtml(p.category)}</div>
                <h3 class="product-name">${escapeHtml(p.name)}</h3>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                  <span class="${total <= 0 ? 'price-soldout' : ''}">${formatPriceOrPending(p.price)}</span>
                  ${getStockBadge(total)}
                </div>
                ${p.notes ? `<div class="row-meta" style="margin-top:4px;">${escapeHtml(p.notes)}</div>` : ''}
              </div>
            </div>
            <div class="variants-list">
              ${variantsHtml || '<div class="row-meta">Sem variações cadastradas.</div>'}
            </div>
            <div class="product-actions">
              <button class="btn btn-soft btn-sm" data-edit-product="${p.id}">✏️ Editar</button>
              <button class="btn btn-danger btn-sm" data-delete-product="${p.id}">Excluir</button>
              <button class="btn btn-primary btn-sm" data-sell-product="${p.id}" ${total <= 0 ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}>🛍️ Vender</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // ---------- Render: Clientes ----------
  function renderClients() {
    const query = $('client-search').value.trim().toLowerCase();
    const list = state.clients.filter((c) => {
      if (activeClientTab === 'today' && !isBirthdayToday(c.birthDate)) return false;
      if (activeClientTab === 'month' && !isBirthdayThisMonth(c.birthDate)) return false;
      if (query) {
        const hay = `${c.name} ${displayPhoneBR(c.phone)} ${c.instagram} ${c.notes}`.toLowerCase();
        const queryDigits = query.replace(/\D/g, '');
        const phoneDigits = canonicalPhoneBR(c.phone) || phoneDigitsBR(c.phone);
        const matchesPhone =
          queryDigits.length >= 4 &&
          (phoneDigits.includes(queryDigits) ||
            phoneDigits.slice(2).includes(queryDigits) ||
            normalizePhoneBR(c.phone).includes(queryDigits));
        if (!hay.includes(query) && !matchesPhone) return false;
      }
      return true;
    });

    if (list.length === 0) {
      $('clients-list').innerHTML =
        '<div class="empty-state">Nenhuma cliente encontrada neste filtro.</div>';
      return;
    }

    const visible = list.slice(0, clientsVisible);
    $('clients-list').innerHTML = visible
      .map((c) => {
        const todayBday = isBirthdayToday(c.birthDate);
        const msg = todayBday
          ? buildBirthdayMessage(c.name)
          : `Olá ${String(c.name).split(/\s+/)[0]}! Tudo bem? Aqui é da Alle Closet 💕`;
        const waUrl = buildWhatsAppUrl(c.phone, msg);

        return `
          <div class="row-card">
            <div class="row-main">
              <strong>
                ${escapeHtml(c.name)}
                ${todayBday ? '<span class="badge badge-warn">🎂 Aniversário Hoje!</span>' : ''}
                ${c.inRaffle ? '<span class="badge badge-soft">🎟️ Sorteio</span>' : ''}
              </strong>
              <span class="row-meta">
                📱 ${escapeHtml(displayPhoneBR(c.phone))}
                ${c.birthDate ? ` • 🎂 ${escapeHtml(c.birthDate)}` : ''}
                ${c.instagram ? ` • ${escapeHtml(c.instagram)}` : ''}
              </span>
              ${c.notes ? `<span class="row-meta">📝 ${escapeHtml(c.notes)}</span>` : ''}
            </div>
            <div class="row-actions">
              <a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">
                ${todayBday ? '🎂 Enviar Parabéns' : '💬 WhatsApp'}
              </a>
              <button class="btn btn-soft btn-sm" data-edit-client="${c.id}">Editar</button>
              <button class="btn btn-danger btn-sm" data-delete-client="${c.id}">Excluir</button>
            </div>
          </div>
        `;
      })
      .join('') +
      (list.length > visible.length
        ? `<div class="empty-state">Mostrando ${visible.length} de ${list.length} clientes. <button class="btn btn-soft btn-sm" data-show-more-clients>Mostrar mais 10</button></div>`
        : list.length > 10
          ? `<div class="empty-state">Mostrando todas as ${list.length} clientes.</div>`
          : '');
  }

  // ---------- Render: Vendas ----------
  function normalizeSearch(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  // Caixa de parcelas de uma venda (usada em "A receber" e no detalhe do Histórico).
  // pane entra no id do campo de data p/ não duplicar id quando a mesma venda aparece nas duas sub-abas.
  function saleInstallmentsHtml(s, fin, todayStr, pane, onlyOpen) {
    if (!fin.isInstallment) return '';
    const list = onlyOpen ? s.installments.filter((i) => !i.paid) : s.installments;
    return `
          <div class="sale-installments">
            <div class="row-meta">
              ${fin.downPayment > 0 ? `Entrada: <strong>${formatMoney(fin.downPayment)}</strong> (${escapeHtml(s.downPaymentMethod || 'Pix')}${saleAvulsa(s)?.downPaymentDate ? ` em ${formatISODateBR(saleAvulsa(s).downPaymentDate)}` : ''}) • ` : 'Sem entrada • '}
              Recebido: <strong>${formatMoney(fin.received)}</strong> de <strong>${formatMoney(s.total)}</strong>${fin.discountApplied > 0 ? ` • Desconto aplicado: <strong>${formatMoney(fin.discountApplied)}</strong>` : ''}
              ${s.saleNotes ? ` • Obs.: ${escapeHtml(s.saleNotes)}` : ''}
            </div>
            ${saleAvulsa(s)?.settlementDiscount > 0 && !fin.isSettled ? `<div class="row-meta" style="background:var(--surface-soft);border-radius:8px;padding:6px 10px;margin:6px 0;">🏷️ Desconto combinado de <strong>${formatMoney(saleAvulsa(s).settlementDiscount)}</strong>${saleAvulsa(s).settlementNote ? ` (${escapeHtml(saleAvulsa(s).settlementNote)})` : ''}: ao receber a última parcela, o sistema confirma receber <strong>${formatMoney(Math.max(0, fin.pendingAmount - saleAvulsa(s).settlementDiscount))}</strong> e quitar os ${formatMoney(fin.pendingAmount)}.</div>` : ''}
            ${s.installments.filter(i=>!i.paid).length>1 ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0;"><input type="date" class="input" id="merge-date-${pane}-${s.id}" style="max-width:180px;"/><button class="btn btn-soft btn-sm" data-merge-inst="${s.id}">Juntar em 1 parcela</button></div>` : ''}
            ${list
              .map((inst) => {
                const isOverdue = !inst.paid && inst.dueDate && inst.dueDate < todayStr;
                const isToday = !inst.paid && inst.dueDate && inst.dueDate === todayStr;
                const rowClass = inst.paid ? 'paid' : isOverdue ? 'overdue' : '';
                const waUrl = !inst.paid ? buildInstallmentReminderUrl(s, inst) : '';
                const pill = inst.paid
                  ? `<span class="badge badge-ok">Paga${inst.paidAt ? ` em ${formatISODateBR(inst.paidAt)}` : ''}${inst.paidMethod ? ` • ${escapeHtml(inst.paidMethod)}` : ''}${Number(inst.discount || 0) > 0 ? ` • recebeu ${formatMoney(inst.paidAmount ?? inst.amount)} c/ desconto de ${formatMoney(inst.discount)}` : ''}</span>`
                  : isOverdue
                  ? `<span class="badge badge-err">Atrasada (${formatISODateBR(inst.dueDate)})</span>`
                  : isToday
                  ? `<span class="badge badge-warn">Vence hoje</span>`
                  : inst.dueDate
                  ? `<span class="badge badge-soft">Prev.: ${formatISODateBR(inst.dueDate)}</span>`
                  : `<span class="badge badge-soft">Sem vencimento definido</span>`;
                return `
                  <div class="inst-item ${rowClass}">
                    <div>
                      <strong>Parcela ${inst.number}/${s.installments.length}</strong> • ${formatMoney(inst.amount)}
                      ${pill}
                    </div>
                    <div class="row-actions">
                      ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">💬 Lembrar</a>` : ''}
                      ${!inst.paid ? `<button class="btn btn-soft btn-sm" data-edit-inst-date="${inst.number}" data-sale-id="${s.id}">📅 Alterar data</button>` : ''}
                      <button class="btn ${inst.paid ? 'btn-soft' : 'btn-primary'} btn-sm" data-toggle-inst="${inst.number}" data-sale-id="${s.id}">
                        ${inst.paid ? '↩️ Desfazer' : '✅ Receber'}
                      </button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `;
  }

  function renderSales() {
    const now = new Date();
    const todayStr = toLocalISODate(now);
    const monthStr = todayStr.slice(0, 7);

    const totalToday = state.sales
      .filter((s) => toLocalISODate(new Date(s.createdAt)) === todayStr)
      .reduce((sum, s) => sum + Number(s.total || 0), 0);
    const totalMonth = state.sales
      .filter((s) => toLocalISODate(new Date(s.createdAt)).slice(0, 7) === monthStr)
      .reduce((sum, s) => sum + Number(s.total || 0), 0);

    let totalPending = 0;
    let openInstCount = 0;
    let overdueCount = 0;
    state.sales.forEach((s) => {
      const fin = getSaleFinancials(s);
      totalPending += fin.pendingAmount;
      openInstCount += fin.pendingCount;
      overdueCount += fin.overdueCount;
    });

    $('sales-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Vendido Hoje</div>
        <div class="kpi-value">${formatMoney(totalToday)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Vendido no Mês</div>
        <div class="kpi-value">${formatMoney(totalMonth)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">A Receber (Crediário)</div>
        <div class="kpi-value" style="color:${totalPending > 0 ? 'var(--warn-text)' : 'var(--ok-text)'};">${formatMoney(totalPending)}</div>
        <div class="kpi-sub">${openInstCount > 0 ? `${openInstCount} parcela(s)${overdueCount ? ` • ${overdueCount} atrasada(s)` : ''}` : 'Nenhuma em aberto'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total de Vendas</div>
        <div class="kpi-value">${state.sales.length}</div>
      </div>
    `;

    // Sub-abas: "A receber" abre primeiro; histórico fica no canto dele.
    document.querySelectorAll('[data-sales-pane]').forEach((b) => {
      const on = b.dataset.salesPane === activeSalesPane;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('sales-pane-receber').hidden = activeSalesPane !== 'receber';
    $('sales-pane-historico').hidden = activeSalesPane !== 'historico';

    // ----- A receber por cliente (só quem ainda vai pagar) -----
    const pendingByClient = {};
    state.sales.forEach((s) => {
      const fin = getSaleFinancials(s);
      if (fin.pendingAmount <= 0) return;
      const name = s.clientName || 'Sem cliente';
      if (!pendingByClient[name]) pendingByClient[name] = { pending: 0, sales: [], nextDue: '' };
      pendingByClient[name].pending += fin.pendingAmount;
      pendingByClient[name].sales.push(s);
      (s.installments || []).filter((i) => !i.paid && i.dueDate).forEach((i) => {
        if (!pendingByClient[name].nextDue || i.dueDate < pendingByClient[name].nextDue) {
          pendingByClient[name].nextDue = i.dueDate;
        }
      });
    });
    const byClient = Object.entries(pendingByClient).sort((a, b) => {
      const da = a[1].nextDue || '9999-12-31';
      const db = b[1].nextDue || '9999-12-31';
      return da === db ? b[1].pending - a[1].pending : da < db ? -1 : 1;
    });

    // Resumo discreto: data de vencimento mais próxima (ou a mais antiga,
    // se houver atrasada) e quanto vence nela.
    let nextDueDate = '';
    let nextDueAmount = 0;
    state.sales.forEach((s) => {
      (s.installments || []).filter((i) => !i.paid && i.dueDate).forEach((i) => {
        if (!nextDueDate || i.dueDate < nextDueDate) {
          nextDueDate = i.dueDate;
          nextDueAmount = Number(i.amount || 0);
        } else if (i.dueDate === nextDueDate) {
          nextDueAmount += Number(i.amount || 0);
        }
      });
    });
    const nextDueSummary = nextDueDate
      ? `<div class="next-due-summary${nextDueDate < todayStr ? ' next-due-summary-overdue' : ''}">${
          nextDueDate < todayStr ? 'Vencimento mais antigo' : 'Próximo vencimento'
        }: <strong>${formatISODateShortBR(nextDueDate)}</strong> · <strong>${formatMoney(nextDueAmount)}</strong></div>`
      : '';

    $('sales-by-client').innerHTML = byClient.length
      ? `<div class="card"><h3 class="card-title">💳 A receber por cliente</h3>${nextDueSummary}${byClient
          .map(([name, v]) => {
            const dueLabel = dueBadgeHtml(v.nextDue, todayStr);
            return `
            <div class="client-pending-card">
              <div class="client-pending-head">
                <div class="row-main">
                  <strong>${escapeHtml(name)}</strong>
                  <span class="row-meta">${v.sales.length} compra(s) em aberto ${dueLabel}</span>
                </div>
                <strong class="client-pending-value">Falta ${formatMoney(v.pending)}</strong>
              </div>
              ${v.sales
                .map(
                  (s) => `
                <div class="client-pending-sale">
                  <div class="row-meta"><strong>${escapeHtml(saleDisplayName(s))}${isAvulsaSale(s) ? '' : ` × ${s.qty}`}</strong> • ${formatDateShort(s.createdAt)}${isAvulsaSale(s) ? ' • venda avulsa, sem peça do estoque' : ''}</div>
                  ${saleInstallmentsHtml(s, getSaleFinancials(s), todayStr, 'receber', true)}
                </div>`
                )
                .join('')}
            </div>`;
          })
          .join('')}</div>`
      : '<div class="empty-state">🎉 Ninguém devendo no crediário. Tudo recebido!</div>';

    // ----- Histórico compacto -----
    const term = normalizeSearch(salesSearchTerm.trim());
    const filteredSales = state.sales.filter((s) => {
      const fin = getSaleFinancials(s);
      if (activeSalesTab === 'pending' && fin.isSettled) return false;
      if (activeSalesTab === 'paid' && !fin.isSettled) return false;
      if (!term) return true;
      const hay = normalizeSearch(`${s.clientName || ''} ${s.productName || ''} ${s.variantLabel || ''} ${salePaymentLabel(s)}`);
      return hay.includes(term);
    });

    if (filteredSales.length === 0) {
      $('sales-list').innerHTML =
        state.sales.length === 0
          ? '<div class="empty-state">Nenhuma venda registrada ainda. Clique em <strong>+ Nova Venda</strong> para testar a baixa automática do estoque.</div>'
          : '<div class="empty-state">Nenhuma venda encontrada neste filtro/busca.</div>';
      return;
    }

    $('sales-list').innerHTML = [...filteredSales]
      .reverse()
      .map((s) => {
        const fin = getSaleFinancials(s);
        let statusBadge = '<span class="badge badge-ok">✅ Paga</span>';
        if (fin.isInstallment) {
          if (fin.isSettled) {
            statusBadge = '<span class="badge badge-ok">✅ Quitada</span>';
          } else if (fin.overdueCount > 0) {
            statusBadge = `<span class="badge badge-err">⚠️ ${fin.overdueCount} atrasada(s) • Falta ${formatMoney(fin.pendingAmount)}</span>`;
          } else {
            statusBadge = `<span class="badge badge-warn">⏳ Falta ${formatMoney(fin.pendingAmount)}</span>`;
          }
        }
        const open = expandedSales.has(s.id);
        return `
      <div class="sale-compact ${open ? 'open' : ''} ${fin.isInstallment && !fin.isSettled ? 'sale-pending' : ''}">
        <button type="button" class="sale-compact-head" data-toggle-sale-detail="${s.id}" aria-expanded="${open}">
          <span class="sale-compact-main">
            <strong>${escapeHtml(saleDisplayName(s))}${isAvulsaSale(s) ? '' : ` × ${s.qty}`}</strong>
            <span class="row-meta">${s.clientName ? `${escapeHtml(s.clientName)} • ` : ''}${formatDateShort(s.createdAt)}</span>
            ${statusBadge}
          </span>
          <span class="sale-compact-side">
            <strong class="sale-compact-value">${formatMoney(s.total)}</strong>
            <span class="sale-compact-chevron">${open ? '▾' : '▸'}</span>
          </span>
        </button>
        ${
          open
            ? `<div class="sale-compact-detail">
                <div class="row-meta">${formatDateShort(s.createdAt)} • ${escapeHtml(salePaymentLabel(s))}${s.clientName ? ` • Cliente: ${escapeHtml(s.clientName)}` : ''}</div>
                ${saleExtrasLabel(s) ? `<div class="row-meta">${escapeHtml(saleExtrasLabel(s))}</div>` : ''}
                ${saleInstallmentsHtml(s, fin, todayStr, 'historico', false)}
                <div class="row-actions" style="margin-top:10px;flex-wrap:wrap;gap:8px;">
                  ${fin.isInstallment || isSplitSale(s) ? '' : `<label class="row-meta" style="display:flex;align-items:center;gap:6px;">Forma de pagamento
                    <select class="select" data-sale-payment-select="${s.id}" style="width:auto;padding:6px 8px;">
                      ${['Pix','Cartão de Crédito','Cartão de Débito','Dinheiro','Link de Pagamento'].map((m)=>`<option value="${m}" ${s.payment===m?'selected':''}>${m}</option>`).join('')}
                    </select></label>
                  <button class="btn btn-soft btn-sm" data-change-sale-payment="${s.id}" title="Corrigir a forma de pagamento sem estornar">💳 Alterar forma</button>`}
                  <button class="btn btn-danger btn-sm" data-cancel-sale="${s.id}" title="${isAvulsaSale(s) ? 'Excluir este lançamento avulso' : 'Estornar venda e devolver ao estoque'}">${isAvulsaSale(s) ? 'Excluir lançamento' : 'Estornar'}</button>
                </div>
              </div>`
            : ''
        }
      </div>
    `;
      })
      .join('');
  }


  // ----- Embalagem / entrega / envio na venda -----
  // Vendas antigas não têm esses campos: tudo vira 0/retirada.
  const SHIPPING_LABELS = {
    retirada: 'Retirada na loja',
    propria: 'Entrega própria',
    uber99: 'Uber ou 99',
    onibus: 'Ônibus ou alternativo',
  };
  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

  // ----- Pagamento dividido/misto (venda paga na hora) -----
  // Guardado em sale.splitPayments = [{method, amount}, ...] e, na nuvem,
  // dentro do JSON extras que já existe (sem coluna nova). Venda antiga ou
  // de 1 forma só não tem splitPayments e continua como sempre foi.
  const PAYMENT_METHODS = ['Dinheiro', 'Pix', 'Cartão de Crédito', 'Cartão de Débito', 'Link de Pagamento'];
  function splitPaymentsOf(sale) {
    const list = Array.isArray(sale?.splitPayments) ? sale.splitPayments : [];
    return list
      .map((p) => ({ method: PAYMENT_METHODS.includes(p?.method) ? p.method : '', amount: round2(p?.amount) }))
      .filter((p) => p.method && p.amount > 0);
  }
  function isSplitSale(sale) {
    return splitPaymentsOf(sale).length > 1 && !(Array.isArray(sale?.installments) && sale.installments.length);
  }
  function salePaymentLabel(sale) {
    if (isSplitSale(sale))
      return 'Misto: ' + splitPaymentsOf(sale).map((p) => `${p.method} ${formatMoney(p.amount)}`).join(' + ');
    return sale?.payment || '';
  }

  function saleExtras(sale) {
    const s = sale || {};
    return {
      giftWrap: Boolean(s.giftWrap),
      giftWrapFee: 0, // embalagem para presente nunca é cobrada
      giftType: ['brinco', 'bombom', 'bis', 'piranha', 'outro'].includes(s.giftType) ? s.giftType : '',
      giftCost: Math.max(0, round2(s.giftCost)),
      deliveryFee: Math.max(0, round2(s.deliveryFee)),
      deliveryNote: String(s.deliveryNote || ''),
      shippingMethod: SHIPPING_LABELS[s.shippingMethod] ? s.shippingMethod : 'retirada',
      shippingCost: Math.max(0, round2(s.shippingCost)),
      shippingPayer: s.shippingPayer === 'loja' ? 'loja' : 'cliente',
      shippingAdvanced: Boolean(s.shippingAdvanced),
    };
  }

  // Componentes do total da venda. O reembolso do envio adiantado entra
  // no total; envio pago direto pela cliente NÃO entra (só registro).
  function saleComponents(sale) {
    const ex = saleExtras(sale);
    const gift = 0; // embalagem grátis, fora do total
    const delivery = ex.deliveryFee;
    const shippingRefund =
      ex.shippingAdvanced && ex.shippingPayer === 'cliente' ? ex.shippingCost : 0;
    const total = round2(sale?.total);
    const productByQty = round2((Number(sale?.qty) || 1) * (Number(sale?.unitPrice) || 0));
    const product =
      total > 0 ? Math.max(0, round2(total - gift - delivery - shippingRefund)) : productByQty;
    return [
      { key: 'produto', label: 'Produto', amount: product },
      { key: 'embalagem', label: 'Embalagem presente', amount: gift },
      { key: 'entrega', label: 'Taxa de entrega', amount: delivery },
      { key: 'reembolso-envio', label: 'Reembolso de envio', amount: shippingRefund },
    ].filter((c) => c.amount > 0);
  }

  // Rateia um pagamento (entrada/parcela) entre os componentes, em
  // centavos, somando exatamente o valor pago.
  function allocatePayment(amount, components) {
    const totalCents = components.reduce((s, c) => s + Math.round(c.amount * 100), 0);
    const payCents = Math.round((Number(amount) || 0) * 100);
    if (!totalCents || !payCents) return [];
    let allocated = 0;
    return components
      .map((c, idx) => {
        const cents =
          idx === components.length - 1
            ? payCents - allocated
            : Math.round((payCents * Math.round(c.amount * 100)) / totalCents);
        allocated += cents;
        return { ...c, amount: cents / 100 };
      })
      .filter((c) => c.amount > 0);
  }

  function saleExtrasLabel(sale) {
    const ex = saleExtras(sale);
    const parts = [];
    if (ex.giftWrap) parts.push('🎁 Embalar para presente (grátis)');
    if (ex.giftType)
      parts.push(
        `🎀 Brinde: ${{ brinco: 'brinco', bombom: 'bombom Garoto', bis: 'Bis', piranha: 'piranha (presilha)', outro: 'outro' }[ex.giftType]}${ex.giftCost > 0 ? ` (custo loja ${formatMoney(ex.giftCost)})` : ''}`
      );
    if (ex.deliveryFee > 0)
      parts.push(`🛵 Entrega ${formatMoney(ex.deliveryFee)}${ex.deliveryNote ? ` (${ex.deliveryNote})` : ''}`);
    if (ex.shippingMethod !== 'retirada' && ex.shippingMethod !== 'propria') {
      const who = ex.shippingAdvanced
        ? 'loja adiantou, cliente reembolsa'
        : ex.shippingPayer === 'loja'
          ? 'loja paga'
          : 'cliente paga direto';
      parts.push(
        `📦 ${SHIPPING_LABELS[ex.shippingMethod]}${ex.shippingCost > 0 ? ` ${formatMoney(ex.shippingCost)}` : ''} — ${who}`
      );
    } else if (ex.shippingMethod === 'propria' && !(ex.deliveryFee > 0)) {
      parts.push(`🛵 Entrega própria${ex.deliveryNote ? ` (${ex.deliveryNote})` : ''}`);
    }
    return parts.join(' • ');
  }

  // ---------- Caixa ----------
  // Entradas são DERIVADAS das vendas (nunca lançadas à mão, para não
  // duplicar): venda à vista entra na data da venda; entrada do crediário
  // na data da venda; parcela paga entra na data paidAt. Parcela aberta
  // NÃO entra. Saídas são só as despesas manuais de state.expenses.
  const EXPENSE_CATEGORIES = [
    'Luz',
    'Fornecedor',
    'Taxa cartão Mercado Pago',
    'Alimentação',
    'Gasolina/Entregas',
    'Retiradas',
    'Outras',
  ];
  const INCOME_CATEGORIES = ['Taxa de prova', 'Outras entradas'];
  const INCOME_ICONS = { 'Taxa de prova': '👗', 'Outras entradas': '📥' };
  const EXPENSE_ICONS = {
    Luz: '💡',
    Fornecedor: '📦',
    'Taxa cartão Mercado Pago': '💳',
    'Alimentação': '🍽️',
    'Gasolina/Entregas': '⛽',
    Retiradas: '💸',
    Outras: '🧾',
  };

  function ensureCashState() {
    if (!Array.isArray(state.expenses)) state.expenses = [];
    if (!state.settings) state.settings = {};
    if (state.settings.mpFeePercent === undefined) state.settings.mpFeePercent = '';
  }

  function cashMethodGroup(method) {
    const m = String(method || '').toLowerCase();
    if (m.includes('pix')) return 'Pix';
    if (m.includes('dinheiro')) return 'Dinheiro';
    if (m.includes('cart') || m.includes('link')) return 'Cartão';
    if (m.includes('credi')) return 'Crediário recebido';
    return 'Outros';
  }

  function saleDateISO(sale) {
    const d = new Date(sale.createdAt);
    return Number.isNaN(d.getTime()) ? '' : toLocalISODate(d);
  }

  function saleCashEntries(sale) {
    const entries = [];
    const saleDate = saleDateISO(sale);
    const list = Array.isArray(sale.installments) ? sale.installments : [];
    const who = sale.clientName ? ` • ${sale.clientName}` : '';
    const components = saleComponents(sale);
    const payments = [];
    if (list.length === 0 && isSplitSale(sale)) {
      // Misto: cada parte entra separada no caixa, com a sua forma.
      splitPaymentsOf(sale).forEach((part) =>
        payments.push({
          amount: part.amount,
          date: saleDate,
          method: cashMethodGroup(part.method),
          methodLabel: part.method,
          prefix: 'Venda (misto)',
        })
      );
    } else if (list.length === 0) {
      payments.push({
        amount: Number(sale.total || 0),
        date: saleDate,
        method: cashMethodGroup(sale.payment),
        methodLabel: sale.payment || 'Pix',
        prefix: 'Venda',
      });
    } else {
      const down = Number(sale.downPayment || 0);
      if (down > 0)
        payments.push({
          amount: down,
          date: saleAvulsa(sale)?.downPaymentDate || saleDate,
          method: cashMethodGroup(sale.downPaymentMethod || 'Pix'),
          methodLabel: sale.downPaymentMethod || 'Pix',
          prefix: 'Entrada crediário',
        });
      list.filter((i) => i.paid).forEach((inst) =>
        payments.push({
          amount: Number(inst.paidAmount ?? inst.amount ?? 0),
          date: String(inst.paidAt || inst.dueDate || saleDate || '').slice(0, 10),
          method: inst.paidMethod ? cashMethodGroup(inst.paidMethod) : 'Crediário recebido',
          methodLabel: inst.paidMethod || 'Crediário recebido',
          prefix: `Parcela ${inst.number}/${list.length}`,
        })
      );
    }
    payments.forEach((pay, payIdx) => {
      if (!(pay.amount > 0) || !pay.date) return;
      allocatePayment(pay.amount, components).forEach((comp) => {
        entries.push({
          id: `cash_${sale.id}_${payIdx}_${comp.key}`,
          kind: 'in',
          source: 'sale',
          component: comp.label,
          date: pay.date,
          amount: comp.amount,
          method: pay.method,
          methodLabel: pay.methodLabel,
          title:
            comp.key === 'produto'
              ? `${pay.prefix}: ${saleDisplayName(sale)}`
              : `${comp.label}: ${sale.productName || 'Peça'}`,
          detail: `${pay.methodLabel}${who}`,
        });
      });
    });
    // Envio Uber/99/ônibus: cliente pagando direto NÃO passa pelo caixa.
    // Se a loja adiantou ou paga, sai do caixa aqui (derivada da venda:
    // estornar a venda desfaz a saída junto). O reembolso, quando há,
    // já entrou como componente do total acima — sem duplicar.
    const ex = saleExtras(sale);
    if (ex.giftType && ex.giftCost > 0 && saleDate) {
      entries.push({
        id: `cash_giftcost_${sale.id}`,
        kind: 'out',
        source: 'sale',
        component: 'Brindes',
        category: 'Brindes',
        date: saleDate,
        amount: ex.giftCost,
        method: '',
        title: `🎀 Brinde (${{ brinco: 'brinco', bombom: 'bombom Garoto', bis: 'Bis', piranha: 'piranha (presilha)', outro: 'outro' }[ex.giftType]}): ${sale.productName || 'Peça'}`,
        detail: `Custo do brinde para a loja${who}`,
      });
    }
    if (
      ex.shippingCost > 0 &&
      saleDate &&
      (ex.shippingMethod === 'uber99' || ex.shippingMethod === 'onibus') &&
      (ex.shippingAdvanced || ex.shippingPayer === 'loja')
    ) {
      entries.push({
        id: `cash_shipout_${sale.id}`,
        kind: 'out',
        source: 'sale',
        component: 'Envio',
        category: ex.shippingMethod === 'uber99' ? 'Envio Uber/99' : 'Envio ônibus/alternativo',
        date: saleDate,
        amount: ex.shippingCost,
        method: '',
        title: `📦 ${SHIPPING_LABELS[ex.shippingMethod]}: ${sale.productName || 'Peça'}`,
        detail: ex.shippingAdvanced
          ? `Loja adiantou — reembolso no total da venda${who}`
          : `Envio por conta da loja${who}`,
      });
    }
    return entries;
  }

  function cashMovements() {
    ensureCashState();
    const ins = (state.sales || []).flatMap(saleCashEntries);
    const manual = state.expenses.map((exp) => {
      const isIn = exp.kind === 'in';
      const category = isIn
        ? INCOME_CATEGORIES.includes(exp.category)
          ? exp.category
          : 'Outras entradas'
        : EXPENSE_CATEGORIES.includes(exp.category)
          ? exp.category
          : 'Outras';
      return {
        id: exp.id,
        kind: isIn ? 'in' : 'out',
        source: 'manual',
        component: isIn ? category : undefined,
        date: String(exp.date || '').slice(0, 10),
        amount: Number(exp.amount || 0),
        method: isIn ? cashMethodGroup(exp.paymentMethod || 'Pix') : exp.paymentMethod || '',
        category,
        title: `${(isIn ? INCOME_ICONS : EXPENSE_ICONS)[category] || '🧾'} ${category}`,
        detail: [exp.notes, exp.paymentMethod, exp.recurring ? '🔁 todo mês' : '']
          .filter(Boolean)
          .join(' • '),
        expense: exp,
      };
    });
    return [...ins, ...manual]
      .filter((m) => m.date && m.amount > 0)
      .sort((a, b) => (a.date === b.date ? String(b.id).localeCompare(String(a.id)) : a.date < b.date ? 1 : -1));
  }

  function cashSummary(movements, predicate) {
    let entered = 0;
    let left = 0;
    movements.filter(predicate).forEach((m) => {
      if (m.kind === 'in') entered += m.amount;
      else left += m.amount;
    });
    return { entered, left, balance: entered - left };
  }

  function parseMoneyBR(value) {
    const raw = String(value || '').trim().replace(/[R$\s]/g, '');
    if (!raw) return NaN;
    const normalized = raw.includes(',')
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw;
    const n = Number(normalized);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
  }

  function maskMoneyInput(input) {
    const digits = String(input.value || '').replace(/\D/g, '').slice(0, 12);
    if (!digits) {
      input.value = '';
      return;
    }
    const cents = parseInt(digits, 10);
    input.value = (cents / 100).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function openExpenseModal(expenseId = null, prefill = null) {
    ensureCashState();
    const exp = expenseId ? state.expenses.find((e) => e.id === expenseId) : null;
    const data = exp || prefill || {};
    const kind = data.kind === 'in' ? 'in' : 'out';
    const cats = kind === 'in' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const icons = kind === 'in' ? INCOME_ICONS : EXPENSE_ICONS;
    $('modal-expense-title').textContent = exp
      ? kind === 'in'
        ? 'Editar Entrada'
        : 'Editar Despesa'
      : kind === 'in'
        ? 'Taxa de prova (não comprou)'
        : 'Nova Despesa';
    $('btn-save-expense').textContent = kind === 'in' ? 'Salvar Entrada' : 'Salvar Despesa';
    $('exp-id').value = exp ? exp.id : '';
    $('exp-kind').value = kind;
    $('exp-amount').value = data.amount
      ? Number(data.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '';
    $('exp-category').innerHTML = cats
      .map((c) => `<option value="${escapeHtml(c)}">${icons[c] || ''} ${escapeHtml(c)}</option>`)
      .join('');
    $('exp-category').value = cats.includes(data.category) ? data.category : cats[0];
    $('exp-date').value = data.date || toLocalISODate();
    $('exp-payment').value = data.paymentMethod || (kind === 'in' ? 'Pix' : '');
    $('exp-notes').value = data.notes || '';
    $('exp-notes').placeholder =
      kind === 'in' ? 'Ex: cliente Maria — provou em casa e não ficou' : 'Ex: conta de luz de dezembro';
    $('exp-recurring').checked = Boolean(data.recurring);
    $('exp-recurring-row').style.display = kind === 'in' ? 'none' : '';
    openModal('modal-expense');
    setTimeout(() => $('exp-amount').focus(), 60);
  }

  async function saveExpenseForm(e) {
    e.preventDefault();
    ensureCashState();
    const amount = parseMoneyBR($('exp-amount').value);
    const kind = $('exp-kind').value === 'in' ? 'in' : 'out';
    const category = $('exp-category').value;
    const date = $('exp-date').value;
    if (!(amount > 0)) {
      showToast('Informe um valor maior que zero.');
      $('exp-amount').focus();
      return;
    }
    if (!(kind === 'in' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).includes(category)) {
      showToast(kind === 'in' ? 'Escolha a categoria da entrada.' : 'Escolha a categoria da despesa.');
      return;
    }
    if (!date) {
      showToast('Informe a data da despesa.');
      return;
    }
    const id = $('exp-id').value;
    const existing = id ? state.expenses.find((x) => x.id === id) : null;
    const expense = {
      id: existing ? existing.id : uid('exp'),
      amount,
      category,
      date,
      kind,
      notes: $('exp-notes').value.trim(),
      paymentMethod: $('exp-payment').value || '',
      recurring: kind === 'in' ? false : $('exp-recurring').checked,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (existing) {
      state.expenses = state.expenses.map((x) => (x.id === expense.id ? expense : x));
    } else {
      state.expenses = [expense, ...state.expenses];
    }
    try {
      if (window.AlleStorage.saveExpense) await window.AlleStorage.saveExpense(state, expense);
      else await persist();
    } catch {
      // Despesa já está no estado local; nuvem do caixa é TODO (ver relatório).
      await persist().catch(() => {});
    }
    closeModal('modal-expense');
    renderAll();
    showToast(kind === 'in' ? (existing ? 'Entrada atualizada!' : 'Taxa de prova lançada no caixa!') : existing ? 'Despesa atualizada!' : 'Despesa lançada no caixa!');
  }

  function renderCash() {
    if (!$('view-cash') || !state) return;
    ensureCashState();
    const todayStr = toLocalISODate();
    const monthStr = todayStr.slice(0, 7);
    const movements = cashMovements();
    const today = cashSummary(movements, (m) => m.date === todayStr);
    const month = cashSummary(movements, (m) => m.date.slice(0, 7) === monthStr);
    let pending = 0;
    (state.sales || []).forEach((s) => {
      pending += getSaleFinancials(s).pendingAmount;
    });

    const balanceClass = (v) => (v < 0 ? 'cash-neg' : 'cash-pos');
    $('cash-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Hoje</div>
        <div class="kpi-value ${balanceClass(today.balance)}">${formatMoney(today.balance)}</div>
        <div class="kpi-sub">Entrou ${formatMoney(today.entered)} • Saiu ${formatMoney(today.left)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Este mês</div>
        <div class="kpi-value ${balanceClass(month.balance)}">${formatMoney(month.balance)}</div>
        <div class="kpi-sub">Entrou ${formatMoney(month.entered)} • Saiu ${formatMoney(month.left)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">A receber (crediário)</div>
        <div class="kpi-value" style="color:${pending > 0 ? 'var(--warn-text)' : 'var(--ok-text)'};">${formatMoney(pending)}</div>
        <div class="kpi-sub">Ainda não entrou no caixa</div>
      </div>
    `;

    // Resumo do mês (pedido de Luiz, 29/12/2026): vendeu / custos / retiradas / sobrou
    const monthOut = movements.filter((m) => m.kind === 'out' && m.date.slice(0, 7) === monthStr);
    const retiradas = monthOut.filter((m) => m.category === 'Retiradas').reduce((a, m) => a + m.amount, 0);
    const custos = monthOut.filter((m) => m.category !== 'Retiradas').reduce((a, m) => a + m.amount, 0);
    const sobrou = month.entered - custos - retiradas;
    const monthNames = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
    const resumoEl = $('cash-month-summary');
    if (resumoEl) resumoEl.innerHTML = `
      <div class="cash-bar-row"><span>🛍️ Entrou no mês</span><strong class="cash-pos">${formatMoney(month.entered)}</strong></div>
      <div class="cash-bar-row"><span>🧾 Custos da loja</span><strong class="cash-neg">${formatMoney(custos)}</strong></div>
      <div class="cash-bar-row"><span>💸 Retiradas</span><strong class="cash-neg">${formatMoney(retiradas)}</strong></div>
      <div class="cash-bar-row"><span><strong>Sobrou em ${monthNames[Number(monthStr.slice(5,7))-1]}</strong></span><strong class="${balanceClass(sobrou)}">${formatMoney(sobrou)}</strong></div>`;

    // Entradas do mês por forma
    const byMethod = {};
    movements
      .filter((m) => m.kind === 'in' && m.date.slice(0, 7) === monthStr)
      .forEach((m) => {
        byMethod[m.method] = (byMethod[m.method] || 0) + m.amount;
      });
    const methodOrder = ['Pix', 'Dinheiro', 'Cartão', 'Crediário recebido', 'Outros'];
    const methodRows = methodOrder.filter((k) => byMethod[k] > 0);
    $('cash-methods').innerHTML = methodRows.length
      ? methodRows
          .map(
            (k) => `<div class="cash-bar-row"><span>${escapeHtml(k)}</span><strong class="cash-pos">${formatMoney(byMethod[k])}</strong></div>`
          )
          .join('')
      : '<div class="empty-state">Nenhuma entrada neste mês ainda.</div>';

    // Entradas do mês por tipo (produto, embalagem, entrega, prova...)
    const byComponent = {};
    movements
      .filter((m) => m.kind === 'in' && m.date.slice(0, 7) === monthStr)
      .forEach((m) => {
        const key = m.component || 'Produto';
        byComponent[key] = (byComponent[key] || 0) + m.amount;
      });
    const compOrder = ['Produto', 'Embalagem presente', 'Taxa de entrega', 'Taxa de prova', 'Reembolso de envio', 'Outras entradas'];
    const compRows = compOrder.filter((c) => byComponent[c] > 0);
    $('cash-components').innerHTML = compRows.length
      ? compRows
          .map(
            (c) => `<div class="cash-bar-row"><span>${escapeHtml(c)}</span><strong class="cash-pos">${formatMoney(byComponent[c])}</strong></div>`
          )
          .join('')
      : '<div class="empty-state">Nenhuma entrada neste mês ainda.</div>';

    // Despesas do mês por categoria (barras) — inclui envio adiantado
    const byCategory = {};
    movements
      .filter((m) => m.kind === 'out' && m.date.slice(0, 7) === monthStr)
      .forEach((m) => {
        const cat = m.category || 'Outras';
        byCategory[cat] = (byCategory[cat] || 0) + m.amount;
      });
    const catRows = Object.keys(byCategory).filter((c) => byCategory[c] > 0).sort(
      (a, b) => byCategory[b] - byCategory[a]
    );
    const maxCat = catRows.length ? byCategory[catRows[0]] : 0;
    $('cash-categories').innerHTML = catRows.length
      ? catRows
          .map(
            (c) => `
            <div class="cash-cat-row">
              <div class="cash-bar-row"><span>${EXPENSE_ICONS[c] || '📦'} ${escapeHtml(c)}</span><strong class="cash-neg">${formatMoney(byCategory[c])}</strong></div>
              <div class="cash-bar"><span style="width:${maxCat ? Math.max(4, Math.round((byCategory[c] / maxCat) * 100)) : 0}%"></span></div>
            </div>`
          )
          .join('')
      : '<div class="empty-state">Nenhuma despesa lançada neste mês.</div>';

    // Estimativa taxa Mercado Pago (separada, fora do saldo)
    const pctRaw = String(state.settings.mpFeePercent || '');
    if (document.activeElement !== $('cash-mp-percent')) $('cash-mp-percent').value = pctRaw;
    const pct = parseMoneyBR(pctRaw);
    const cardMonth = byMethod['Cartão'] || 0;
    $('cash-mp-estimate').innerHTML =
      pct > 0
        ? `Vendas no cartão neste mês: <strong>${formatMoney(cardMonth)}</strong> • Taxa estimada de ${escapeHtml(pctRaw)}%: <strong>${formatMoney((cardMonth * pct) / 100)}</strong> <span class="row-meta">(estimativa, fora do saldo)</span>`
        : '<span class="row-meta">Informe o % da taxa para ver a estimativa do mês.</span>';

    // Lista filtrada
    document.querySelectorAll('[data-cash-filter]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cashFilter === activeCashFilter);
    });
    const term = normalizeSearch(cashSearchTerm.trim());
    const filtered = movements.filter((m) => {
      if (activeCashFilter === 'today' && m.date !== todayStr) return false;
      if (activeCashFilter === 'month' && m.date.slice(0, 7) !== monthStr) return false;
      if (!term) return true;
      return normalizeSearch(`${m.title} ${m.detail} ${m.category || ''} ${m.method || ''}`).includes(term);
    });
    $('cash-list').innerHTML = filtered.length
      ? filtered
          .map(
            (m) => `
          <div class="row-card cash-row">
            <div class="row-main">
              <strong>${escapeHtml(m.title)}</strong>
              <span class="row-meta">${formatISODateBR(m.date)}${m.detail ? ` • ${escapeHtml(m.detail)}` : ''}</span>
            </div>
            <div class="cash-row-side">
              <strong class="${m.kind === 'in' ? 'cash-pos' : 'cash-neg'}">${m.kind === 'in' ? '+' : '−'} ${formatMoney(m.amount)}</strong>
              ${
                m.source === 'manual'
                  ? `<span class="row-actions cash-actions">
                       <button class="btn btn-soft btn-sm" data-edit-expense="${m.id}">Editar</button>
                       ${m.kind === 'out' ? `<button class="btn btn-soft btn-sm" data-repeat-expense="${m.id}" title="Lançar de novo">Repetir</button>` : ''}
                       <button class="btn btn-danger btn-sm" data-delete-expense="${m.id}">Excluir</button>
                     </span>`
                  : '<span class="badge badge-soft">automática</span>'
              }
            </div>
          </div>`
          )
          .join('')
      : '<div class="empty-state">Nenhuma movimentação neste filtro.</div>';
  }

  // ---------- Render: Sorteio ----------
  function renderRaffle() {
    const rc = raffleConfig(); const current = currentRaffleEntries();
    $('raffle-count').textContent = current.length;
    $('raffle-active').checked = rc.active; $('raffle-start').value = rc.start; $('raffle-end').value = rc.end; $('raffle-draw').value = rc.draw;
    $('raffle-title').textContent = rc.active ? 'Sorteio ativo' : 'Sorteio desativado';
    $('raffle-subtitle').textContent = rafflePeriodLabel(rc) + '. Só participa quem comprar no período. Cupons antigos não participam.';
    const ql=$('quick-raffle-label'); if(ql) ql.textContent = rafflePeriodLabel(rc);
    $('btn-new-raffle-entry').disabled = !inRafflePeriod();
    $('btn-draw-winner').disabled = !rc.active || current.length===0;

    if (state.raffleWinner) {
      const w = state.raffleWinner;
      const waMsg = `Olá ${String(w.name).split(/\s+/)[0]}! 🎉 Parabéns! Você foi a grande ganhadora do Sorteio da Alle Closet (Cupom #${String(w.ticketNumber).padStart(3, '0')})! 💕✨`;
      $('raffle-winner-area').innerHTML = `
        <div class="winner-box">
          <div style="font-size:0.85rem;text-transform:uppercase;letter-spacing:1.2px;color:var(--accent);font-weight:700;">🏆 Ganhadora Sorteada</div>
          <h3 style="margin:6px 0 4px;font-family:Georgia,serif;font-size:1.5rem;">
            Cupom #${String(w.ticketNumber).padStart(3, '0')} — ${escapeHtml(w.name)}
          </h3>
          <div class="row-meta" style="margin-bottom:12px;">📱 ${escapeHtml(displayPhoneBR(w.phone))} ${w.birthDate ? `• 🎂 ${escapeHtml(w.birthDate)}` : ''}</div>
          <a href="${buildWhatsAppUrl(w.phone, waMsg)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">💬 Avisar Ganhadora no WhatsApp</a>
        </div>
      `;
    } else {
      $('raffle-winner-area').innerHTML = '';
    }

    if (current.length === 0) {
      $('raffle-list').innerHTML =
        '<div class="empty-state">' + (rc.active ? 'Nenhum cupom do sorteio atual ainda.' : 'Sorteio desativado. Ligue acima e defina o período para começar.') + '</div>';
      return;
    }

    $('raffle-list').innerHTML = [...current]
      .reverse()
      .map(
        (r) => `
      <div class="row-card">
        <div class="row-main">
          <strong>Cupom #${String(r.ticketNumber).padStart(3, '0')} — ${escapeHtml(r.name)}</strong>
          <span class="row-meta">📱 ${escapeHtml(displayPhoneBR(r.phone))} ${r.birthDate ? `• 🎂 ${escapeHtml(r.birthDate)}` : ''}</span>
        </div>
        <div class="row-actions">
          <button class="btn btn-danger btn-sm" data-delete-raffle="${r.id}">Remover</button>
        </div>
      </div>
    `
      )
      .join('');
  }

  function renderAll() {
    if (!state) return;
    renderHome();
    renderStock();
    renderClients();
    renderSales();
    renderCash();
    renderRaffle();
  }

  // ---------- Modal: Produto + Grade ----------
  function addVariantBuilderRow(variant = { id: uid('var'), color: '', size: 'M', qty: 1, photo: '' }) {
    const row = document.createElement('div');
    row.className = 'variant-builder-row';
    row.dataset.varId = variant.id || uid('var');
    row.dataset.varPhoto = variant.photo || '';
    row.innerHTML = `
      <input type="text" class="input var-color" placeholder="Cor (ex: Preto)" value="${escapeHtml(variant.color)}" required />
      <select class="select var-size">
        ${['PP', 'P', 'M', 'G', 'GG', 'XG', 'G1', 'G2', '36', '38', '40', '42', '44', 'ÚNICO']
          .map((s) => `<option value="${s}" ${String(variant.size).toUpperCase() === s ? 'selected' : ''}>${s}</option>`)
          .join('')}
      </select>
      <input type="number" min="0" class="input var-qty" placeholder="Qtd" value="${Number(variant.qty ?? 1)}" required />
      <button type="button" class="btn btn-danger btn-sm btn-remove-var" title="Remover linha">✕</button>
    `;
    row.querySelector('.btn-remove-var').addEventListener('click', () => {
      if ($('variant-builder-list').children.length > 1) {
        row.remove();
      } else {
        showToast('A peça precisa ter pelo menos 1 variação.');
      }
    });
    $('variant-builder-list').appendChild(row);
  }

  function openProductModal(productId = null) {
    const product = productId ? state.products.find((p) => p.id === productId) : null;
    $('modal-product-title').textContent = product ? 'Editar Peça' : 'Nova Peça';
    $('prod-id').value = product ? product.id : '';
    $('prod-name').value = product ? product.name : '';
    $('prod-category').value = product ? product.category : 'Vestidos';
    $('prod-price').value = product && Number(product.price) > 0 ? product.price : '';
    $('prod-cost').value = product && product.cost ? product.cost : '';
    $('prod-notes').value = product ? product.notes || '' : '';
    $('prod-photo-file').value = '';

    currentPhotoData = product ? product.photo || '' : '';
    if (currentPhotoData) {
      $('prod-photo-preview').src = currentPhotoData;
      $('prod-photo-preview-wrap').style.display = 'block';
    } else {
      $('prod-photo-preview-wrap').style.display = 'none';
    }

    $('variant-builder-list').innerHTML = '';
    if (product && product.variants && product.variants.length) {
      product.variants.forEach((v) => addVariantBuilderRow(v));
    } else {
      addVariantBuilderRow({ id: uid('var'), color: '', size: 'P', qty: 1 });
      addVariantBuilderRow({ id: uid('var'), color: '', size: 'M', qty: 1 });
    }
    openModal('modal-product');
  }

  async function saveProductForm(e) {
    e.preventDefault();
    const id = $('prod-id').value;
    const variants = [...$('variant-builder-list').children].map((row) => ({
      id: row.dataset.varId || uid('var'),
      color: row.querySelector('.var-color').value.trim(),
      size: row.querySelector('.var-size').value,
      qty: Math.max(0, parseInt(row.querySelector('.var-qty').value || '0', 10)),
      photo: row.dataset.varPhoto || '',
    }));

    let finalPhoto = currentPhotoData;
    try {
      if (finalPhoto && finalPhoto.startsWith('data:image')) {
        finalPhoto = await window.AlleStorage.uploadPhotoDataUrl(finalPhoto, 'peca');
      }
    } catch (err) {
      showToast('Foto salva localmente (erro no upload na nuvem).');
    }

    const payload = {
      id: id || uid('prod'),
      name: $('prod-name').value.trim(),
      category: $('prod-category').value,
      price: parseFloat($('prod-price').value || '0') || 0,
      cost: parseFloat($('prod-cost').value || '0') || 0,
      notes: $('prod-notes').value.trim(),
      photo: finalPhoto,
      variants,
      createdAt: id ? (state.products.find((p) => p.id === id)?.createdAt || new Date().toISOString()) : new Date().toISOString(),
    };

    if (id) {
      const idx = state.products.findIndex((p) => p.id === id);
      if (idx !== -1) state.products[idx] = payload;
    } else {
      state.products.unshift(payload);
    }
    try {
      await window.AlleStorage.saveProduct(state, payload);
      showToast(id ? 'Peça atualizada!' : 'Peça cadastrada!');
    } catch (err) {
      showToast(err.message || 'Erro ao salvar peça na nuvem.');
    }
    closeModal('modal-product');
    renderAll();
  }

  // ---------- Modal: Cliente & Sorteio ----------
  function addRaffleEntryForClient(client) {
    if (!inRafflePeriod()) return null;
    const exists = currentRaffleEntries().some(
      (r) => r.clientId === client.id || (normalizePhoneBR(r.phone) && normalizePhoneBR(r.phone) === normalizePhoneBR(client.phone))
    );
    if (exists) return null;
    const maxNum = state.raffleEntries.reduce((m, r) => Math.max(m, r.ticketNumber || 0), 0);
    const entry = {
      id: uid('raf'),
      ticketNumber: maxNum + 1,
      clientId: client.id,
      name: client.name,
      phone: client.phone,
      birthDate: client.birthDate,
      createdAt: new Date().toISOString(),
    };
    state.raffleEntries.push(entry);
    return entry;
  }

  function openClientModal(clientId = null, forceRaffle = false) {
    const client = clientId ? state.clients.find((c) => c.id === clientId) : null;
    $('modal-client-title').textContent = forceRaffle
      ? 'Lançar Fichinha do Sorteio'
      : client
      ? 'Editar Cliente'
      : 'Nova Cliente';
    $('raffle-scan-box').style.display = forceRaffle ? 'flex' : 'none';
    $('cli-scan-photo').value = '';
    $('cli-id').value = client ? client.id : '';
    $('cli-name').value = client ? client.name : '';
    $('cli-phone').value = client ? displayPhoneBR(client.phone) : '';
    $('cli-birth').value = client ? client.birthDate || '' : '';
    $('cli-insta').value = client ? client.instagram || '' : '';
    $('cli-notes').value = client ? client.notes || '' : '';
    $('cli-in-raffle').checked = forceRaffle ? true : false;
    $('cli-raffle-group').style.display = inRafflePeriod() ? '' : 'none';
    openModal('modal-client');
  }

  async function saveClientForm(e) {
    e.preventDefault();
    const id = $('cli-id').value;
    const inRaffle = inRafflePeriod() && $('cli-in-raffle').checked;
    const phone = formatPhoneBR($('cli-phone').value);
    if (!phone) {
      showToast('Telefone inválido: informe DDD + número (ex.: 96 99999-9999).');
      $('cli-phone').focus();
      return;
    }
    $('cli-phone').value = phone;

    let existingByPhone = null;
    if (!id) {
      const norm = normalizePhoneBR(phone);
      existingByPhone = state.clients.find((c) => normalizePhoneBR(c.phone) === norm);
    }

    const targetId = id || existingByPhone?.id || uid('cli');
    const payload = {
      id: targetId,
      name: $('cli-name').value.trim(),
      phone,
      birthDate: $('cli-birth').value.trim(),
      instagram: $('cli-insta').value.trim(),
      notes: $('cli-notes').value.trim(),
      inRaffle: inRaffle || Boolean(existingByPhone?.inRaffle),
      createdAt:
        (id && state.clients.find((c) => c.id === id)?.createdAt) ||
        existingByPhone?.createdAt ||
        new Date().toISOString(),
    };

    const idx = state.clients.findIndex((c) => c.id === targetId);
    if (idx !== -1) {
      state.clients[idx] = payload;
    } else {
      state.clients.unshift(payload);
    }

    const newRaffleEntry = inRaffle ? addRaffleEntryForClient(payload) : null;

    try {
      await window.AlleStorage.saveClient(state, payload);
      if (newRaffleEntry) {
        await window.AlleStorage.saveRaffleEntry(state, newRaffleEntry);
      }
      showToast(inRaffle ? 'Cliente e cupom do sorteio salvos!' : 'Cliente salva!');
    } catch (err) {
      showToast(err.message || 'Erro ao salvar na nuvem.');
    }
    closeModal('modal-client');
    renderAll();
  }

  // ---------- Modal: Venda ----------
  function populateSaleVariantOptions() {
    const prodId = $('sale-product').value;
    const product = state.products.find((p) => p.id === prodId);
    if (!product) {
      $('sale-variant').innerHTML = '<option value="">Sem variações</option>';
      return;
    }
    const available = (product.variants || []).filter((v) => Number(v.qty) > 0);
    if (available.length === 0) {
      $('sale-variant').innerHTML = '<option value="">Sem estoque disponível</option>';
    } else {
      $('sale-variant').innerHTML = available
        .map((v) => `<option value="${v.id}">${escapeHtml(v.color)} • Tam. ${escapeHtml(v.size)} (disp.: ${v.qty})</option>`)
        .join('');
    }
    $('sale-price').value = Number(product.price || 0).toFixed(2);
    updateSaleTotalPreview();
  }

  function isInstallmentPaymentSelected() {
    return $('sale-payment').value === 'Parcelado na Loja';
  }

  function isAvulsaFormSelected() {
    return Boolean($('sale-avulsa')?.checked);
  }

  // Liga/desliga o modo venda avulsa no formulário: sem peça, sem
  // variação, sem quantidade e sem embalagem/entrega; com descrição,
  // data da venda e (no crediário) data da entrada + desconto p/ quitar.
  function toggleAvulsaForm() {
    const avulsa = isAvulsaFormSelected();
    $('sale-product-group').style.display = avulsa ? 'none' : '';
    $('sale-variant-group').style.display = avulsa ? 'none' : '';
    $('sale-qty-group').style.display = avulsa ? 'none' : '';
    $('sale-extras-box').style.display = avulsa ? 'none' : 'flex';
    $('sale-avulsa-desc-group').style.display = avulsa ? '' : 'none';
    $('sale-avulsa-date-group').style.display = avulsa ? '' : 'none';
    $('sale-down-date-group').style.display = avulsa ? '' : 'none';
    $('sale-settle-discount-group').style.display = avulsa ? '' : 'none';
    $('sale-settle-note-group').style.display = avulsa ? '' : 'none';
    $('sale-product').required = !avulsa;
    $('sale-variant').required = !avulsa;
    $('sale-avulsa-desc').required = avulsa;
    $('sale-price-label').textContent = avulsa ? 'Valor total da venda (R$) *' : 'Valor unitário (R$) *';
    if (avulsa && !$('sale-avulsa-date').value) $('sale-avulsa-date').value = toLocalISODate();
    if (isInstallmentPaymentSelected()) rebuildInstallmentsPreview();
    else updateSaleTotalPreview();
  }


  function readSaleExtrasFromForm() {
    const method = $('sale-shipping-method').value;
    const payer = $('sale-shipping-payer').value === 'loja' ? 'loja' : 'cliente';
    return {
      giftWrap: $('sale-gift-wrap').checked,
      giftWrapFee: 0,
      giftType: $('sale-gift-type').value || '',
      giftCost: Math.max(0, round2(parseFloat($('sale-gift-cost').value || '0') || 0)),
      deliveryFee: Math.max(0, round2(parseFloat($('sale-delivery-fee').value || '0') || 0)),
      deliveryNote: $('sale-delivery-note').value.trim(),
      shippingMethod: SHIPPING_LABELS[method] ? method : 'retirada',
      shippingCost: Math.max(0, round2(parseFloat($('sale-shipping-cost').value || '0') || 0)),
      shippingPayer: payer,
      shippingAdvanced: $('sale-shipping-advanced').checked && payer === 'cliente',
    };
  }

  function saleFormTotals() {
    const avulsa = isAvulsaFormSelected();
    const qty = avulsa ? 1 : Math.max(1, parseInt($('sale-qty').value || '1', 10));
    const price = parseFloat($('sale-price').value || '0') || 0;
    const ex = avulsa
      ? { giftWrap: false, giftWrapFee: 0, giftType: '', giftCost: 0, deliveryFee: 0, deliveryNote: '', shippingMethod: 'retirada', shippingCost: 0, shippingPayer: 'cliente', shippingAdvanced: false }
      : readSaleExtrasFromForm();
    const product = round2(qty * price);
    const gift = 0; // embalagem grátis, fora do total
    const delivery = ex.deliveryFee;
    const shippingRefund = ex.shippingAdvanced ? ex.shippingCost : 0;
    return { qty, price, ex, product, gift, delivery, shippingRefund, total: round2(product + gift + delivery + shippingRefund) };
  }

  function updateShippingNote() {
    const ex = readSaleExtrasFromForm();
    const external = ex.shippingMethod === 'uber99' || ex.shippingMethod === 'onibus';
    $('sale-shipping-cost').disabled = !external;
    $('sale-shipping-payer').disabled = !external;
    $('sale-shipping-advanced').disabled = !(external && ex.shippingPayer === 'cliente');
    let note = '';
    if (ex.shippingMethod === 'retirada') note = 'Retirada na loja: sem custo de envio.';
    else if (ex.shippingMethod === 'propria')
      note = 'Entrega própria: a taxa acima entra no total e aparece separada no caixa.';
    else if (ex.shippingAdvanced)
      note = 'Loja adianta o envio: sai do caixa e o reembolso entra no total da venda (não duplica).';
    else if (ex.shippingPayer === 'loja')
      note = 'Envio por conta da loja: o custo sai do caixa como despesa de envio.';
    else
      note = 'Cliente paga o envio direto (após confirmar o pagamento da peça): fica só registrado, NÃO entra no caixa da loja.';
    $('sale-shipping-note').textContent = note;
  }

  function rebuildInstallmentsPreview() {
    const total = Math.max(0, saleFormTotals().total);
    const downPayment = Math.max(0, parseFloat($('sale-down-payment').value || '0') || 0);
    const remaining = Math.max(0, Math.round((total - downPayment) * 100) / 100);
    const count = Math.min(12, Math.max(1, parseInt($('sale-installment-count').value || '1', 10)));
    const firstDue = $('sale-first-due').value || addMonthsISO(toLocalISODate(), 1);

    $('sale-down-method').disabled = downPayment <= 0;

    const totalCents = Math.round(remaining * 100);
    const baseCents = Math.floor(totalCents / count);
    const remainderCents = totalCents - baseCents * count;

    const avulsa = isAvulsaFormSelected();
    const rows = [];
    for (let i = 0; i < count; i++) {
      const cents = baseCents + (i === count - 1 ? remainderCents : 0);
      const amount = (cents / 100).toFixed(2);
      const dueDate = addMonthsISO(firstDue, i);
      rows.push(avulsa ? `
        <div class="installment-preview-row inst-row-avulsa" data-inst-row="${i + 1}">
          <strong>${i + 1}ª parc.</strong>
          <input type="number" step="0.01" min="0.01" class="input inst-amt-input" value="${amount}" required aria-label="Valor da parcela" />
          <label class="row-meta" style="display:flex;align-items:center;gap:4px;"><input type="checkbox" class="inst-paid-input" /> já paga</label>
          <input type="date" class="input inst-paidat-input" aria-label="Data em que foi paga" title="Data em que foi paga" />
          <select class="select inst-method-input" aria-label="Forma do pagamento">
            <option value="">Forma…</option><option>Pix</option><option>Dinheiro</option>
            <option>Cartão de Débito</option><option>Cartão de Crédito</option><option>Não informado</option>
          </select>
          <input type="date" class="input inst-due-input" value="" aria-label="Vencimento (opcional)" title="Vencimento (opcional — deixe vazio se não tem data)" />
        </div>
      ` : `
        <div class="installment-preview-row" data-inst-row="${i + 1}">
          <strong>${i + 1}ª parc.</strong>
          <input type="date" class="input inst-due-input" value="${dueDate}" required />
          <input type="number" step="0.01" min="0.01" class="input inst-amt-input" value="${amount}" required />
        </div>
      `);
    }
    if (avulsa) rows.unshift('<div class="row-meta">Parcela já paga: marque “já paga”, a data e a forma — entra no caixa na data real. Parcela em aberto sem data: deixe o vencimento vazio (sem selo de atraso).</div>');
    $('sale-installments-preview').innerHTML = rows.join('');
    updateSaleTotalPreview();
  }

  function isSplitPaymentSelected() {
    return Boolean($('sale-split')?.checked) && !isInstallmentPaymentSelected();
  }

  function splitRowHtml(method, amount) {
    return `<div class="split-pay-row" data-split-row>
      <select class="select split-method" aria-label="Forma do pagamento">
        ${PAYMENT_METHODS.map((m) => `<option value="${m}" ${m === method ? 'selected' : ''}>${m}</option>`).join('')}
      </select>
      <input type="number" class="input split-amount" step="0.01" min="0" inputmode="decimal" placeholder="Valor (R$)" value="${amount > 0 ? amount.toFixed(2) : ''}" aria-label="Valor nesta forma (R$)" />
      <button type="button" class="btn btn-soft btn-sm split-remove" data-split-remove title="Remover esta forma" aria-label="Remover esta forma">✕</button>
    </div>`;
  }

  function readSplitFromForm() {
    return [...document.querySelectorAll('[data-split-row]')].map((row) => ({
      method: row.querySelector('.split-method')?.value || '',
      amount: round2(parseFloat(row.querySelector('.split-amount')?.value || '0') || 0),
    }));
  }

  function updateSplitSummary() {
    const box = $('sale-split-box');
    if (!box) return;
    const show = isSplitPaymentSelected();
    box.style.display = show ? 'flex' : 'none';
    $('sale-payment').disabled = show;
    if (!show) return;
    const total = saleFormTotals().total;
    const parts = readSplitFromForm();
    const sum = round2(parts.reduce((s, p) => s + p.amount, 0));
    const diff = round2(total - sum);
    const el = $('sale-split-summary');
    if (Math.abs(diff) < 0.005 && parts.length >= 2 && parts.every((p) => p.amount > 0)) {
      el.textContent = `✅ Fecha certinho: ${parts.map((p) => `${p.method} ${formatMoney(p.amount)}`).join(' + ')} = ${formatMoney(total)}`;
      el.style.color = 'var(--ok, #1a7f37)';
    } else if (diff > 0) {
      el.textContent = `Total da venda ${formatMoney(total)} • já lançado ${formatMoney(sum)} • falta ${formatMoney(diff)}`;
      el.style.color = '';
    } else {
      el.textContent = `Total da venda ${formatMoney(total)} • já lançado ${formatMoney(sum)} • sobra ${formatMoney(-diff)} — confira os valores`;
      el.style.color = 'var(--err, #b42318)';
    }
  }

  function resetSplitForm() {
    $('sale-split').checked = false;
    $('sale-split-rows').innerHTML = '';
    updateSplitSummary();
  }

  function toggleSplitBox() {
    if (isSplitPaymentSelected() && document.querySelectorAll('[data-split-row]').length === 0) {
      const first = PAYMENT_METHODS.includes($('sale-payment').value) ? $('sale-payment').value : 'Dinheiro';
      const second = first === 'Pix' ? 'Dinheiro' : 'Pix';
      $('sale-split-rows').innerHTML = splitRowHtml(first, 0) + splitRowHtml(second, 0);
    }
    updateSplitSummary();
  }

  function toggleInstallmentBox() {
    const show = isInstallmentPaymentSelected();
    $('sale-installment-box').style.display = show ? 'flex' : 'none';
    if (show) {
      if (!$('sale-first-due').value) {
        $('sale-first-due').value = addMonthsISO(toLocalISODate(), 1);
      }
      rebuildInstallmentsPreview();
    } else {
      updateSaleTotalPreview();
    }
    updateSplitSummary();
  }

  function updateSaleTotalPreview() {
    const t = saleFormTotals();
    const parts = [isAvulsaFormSelected() ? `Venda avulsa: ${formatMoney(t.product)}` : `Produto: ${formatMoney(t.product)}`];
    if (t.ex.giftWrap) parts.push('🎁 Presente grátis');
    if (t.ex.giftType) parts.push(`🎀 Brinde: ${{ brinco: 'brinco', bombom: 'bombom Garoto', bis: 'Bis', piranha: 'piranha (presilha)', outro: 'outro' }[t.ex.giftType]}`);
    if (t.delivery > 0) parts.push(`🛵 Entrega: ${formatMoney(t.delivery)}`);
    if (t.shippingRefund > 0) parts.push(`📦 Reembolso envio: ${formatMoney(t.shippingRefund)}`);
    let text = `${parts.join(' • ')} • Total: ${formatMoney(t.total)}`;
    if (isInstallmentPaymentSelected()) {
      const down = Math.max(0, parseFloat($('sale-down-payment').value || '0') || 0);
      const count = Math.min(12, Math.max(1, parseInt($('sale-installment-count').value || '1', 10)));
      text += ` • Entrada: ${formatMoney(down)} • Restante: ${formatMoney(Math.max(0, t.total - down))} (${count}x)`;
    }
    $('sale-total-preview').textContent = text;
    updateShippingNote();
    updateSplitSummary();
  }

  function openSaleModal(preselectedProductId = null) {
    const availableProducts = state.products.filter((p) => getProductTotalQty(p) > 0);

    $('sale-product').innerHTML = availableProducts
      .map((p) => `<option value="${p.id}">${escapeHtml(p.name)} — ${formatMoney(p.price)}</option>`)
      .join('');

    if (preselectedProductId && availableProducts.some((p) => p.id === preselectedProductId)) {
      $('sale-product').value = preselectedProductId;
    }

    $('sale-client').innerHTML =
      '<option value="">Venda avulsa (sem cliente)</option>' +
      state.clients.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');

    $('sale-qty').value = 1;
    $('sale-payment').value = 'Pix';
    resetSplitForm();
    $('sale-down-payment').value = '0';
    $('sale-down-method').value = 'Pix';
    $('sale-installment-count').value = '2';
    $('sale-first-due').value = addMonthsISO(toLocalISODate(), 1);
    $('sale-notes').value = '';
    $('sale-avulsa').checked = false;
    $('sale-avulsa-desc').value = '';
    $('sale-avulsa-date').value = toLocalISODate();
    $('sale-down-date').value = '';
    $('sale-down-method').value = 'Pix';
    $('sale-settle-discount').value = '0';
    $('sale-settle-note').value = '';
    if (availableProducts.length === 0) $('sale-price').value = '';
    $('sale-gift-wrap').checked = false;
    $('sale-gift-type').value = '';
    $('sale-gift-cost').value = '0';
    $('sale-delivery-fee').value = '0';
    $('sale-delivery-note').value = '';
    $('sale-shipping-method').value = 'retirada';
    $('sale-shipping-cost').value = '0';
    $('sale-shipping-payer').value = 'cliente';
    $('sale-shipping-advanced').checked = false;
    populateSaleVariantOptions();
    toggleAvulsaForm();
    toggleInstallmentBox();
    openModal('modal-sale');
  }

  async function saveSaleForm(e) {
    e.preventDefault();
    const avulsa = isAvulsaFormSelected();
    const totals = saleFormTotals();
    const qty = totals.qty;
    const unitPrice = totals.price;
    const total = totals.total;
    const payment = $('sale-payment').value;

    let product = null;
    let variant = null;
    let avulsaData = null;
    if (avulsa) {
      const description = $('sale-avulsa-desc').value.trim();
      if (!description) { showToast('Descreva a venda avulsa (o que a cliente comprou).'); return; }
      if (!(total > 0)) { showToast('Informe o valor total da venda avulsa.'); return; }
      avulsaData = {
        description,
        saleDate: $('sale-avulsa-date').value || toLocalISODate(),
        downPaymentDate: '',
        settlementDiscount: Math.max(0, round2(parseFloat($('sale-settle-discount').value || '0') || 0)),
        settlementNote: $('sale-settle-note').value.trim(),
      };
    } else {
      product = state.products.find((pr) => pr.id === $('sale-product').value);
      variant = product?.variants.find((v) => v.id === $('sale-variant').value);
      if (!product || !variant) { showToast('Selecione uma peça e variação válida.'); return; }
      if (qty > Number(variant.qty)) {
        showToast(`Estoque insuficiente: só há ${variant.qty} unidade(s) nessa variação.`);
        return;
      }
    }

    let downPayment = 0;
    let downPaymentMethod = '';
    let installments = [];
    let saleNotes = '';
    let splitPayments = [];
    let paymentLabel = payment;

    if (isSplitPaymentSelected()) {
      splitPayments = readSplitFromForm();
      const sum = round2(splitPayments.reduce((s, p) => s + p.amount, 0));
      if (splitPayments.length < 2 || splitPayments.some((p) => !PAYMENT_METHODS.includes(p.method) || p.amount <= 0)) {
        showToast('Pagamento dividido: lance pelo menos 2 formas, cada uma com valor maior que zero.');
        return;
      }
      if (Math.abs(sum - total) > 0.005) {
        showToast(`Pagamento dividido não fecha: as formas somam ${formatMoney(sum)} e o total da venda é ${formatMoney(total)}. Confira os valores.`);
        return;
      }
      paymentLabel = 'Misto: ' + splitPayments.map((p) => p.method).join(' + ');
    }

    if (payment === 'Parcelado na Loja') {
      downPayment = round2(Math.max(0, parseFloat($('sale-down-payment').value || '0') || 0));
      if (downPayment >= total && total > 0) {
        showToast('Se a entrada já cobre o total, selecione pagamento à vista (Pix/Dinheiro/Cartão).');
        return;
      }
      downPaymentMethod = downPayment > 0 ? $('sale-down-method').value : '';
      saleNotes = $('sale-notes').value.trim();
      if (avulsaData && downPayment > 0) {
        avulsaData.downPaymentDate = $('sale-down-date').value || avulsaData.saleDate;
      }

      const rows = [...$('sale-installments-preview').querySelectorAll('[data-inst-row]')];
      installments = rows.map((row, idx) => {
        const paid = avulsa && Boolean(row.querySelector('.inst-paid-input')?.checked);
        return {
          number: idx + 1,
          // Avulsa: vencimento opcional (vazio = sem data, sem atraso).
          dueDate: row.querySelector('.inst-due-input').value || (avulsa ? '' : toLocalISODate()),
          amount: round2(parseFloat(row.querySelector('.inst-amt-input').value || '0') || 0),
          paid,
          paidAt: paid ? (row.querySelector('.inst-paidat-input')?.value || toLocalISODate()) : '',
          paidMethod: paid ? (row.querySelector('.inst-method-input')?.value || '') : '',
        };
      });
      if (installments.length === 0 || installments.some((i) => i.amount <= 0)) {
        showToast('Confira o valor das parcelas antes de confirmar.');
        return;
      }
      const installmentsSum = round2(installments.reduce((sum, i) => sum + i.amount, 0));
      if (Math.abs(round2(downPayment + installmentsSum) - total) > 0.01) {
        showToast(
          `Entrada + parcelas (${formatMoney(round2(downPayment + installmentsSum))}) não fecha com o total (${formatMoney(total)}). Confira os valores.`
        );
        return;
      }
      if (avulsaData && avulsaData.settlementDiscount > 0) {
        const openSum = round2(installments.filter((i) => !i.paid).reduce((sum, i) => sum + i.amount, 0));
        if (avulsaData.settlementDiscount >= openSum) {
          showToast('O desconto para quitar precisa ser menor que o valor ainda em aberto.');
          return;
        }
      }
    }

    // Só baixa estoque em venda de peça; avulsa não toca em peça nenhuma.
    if (variant) variant.qty = Number(variant.qty) - qty;
    const client = state.clients.find((c) => c.id === $('sale-client').value);
    // Data da venda avulsa = data real informada (não infla "vendido hoje").
    const createdAt = avulsaData
      ? new Date(`${avulsaData.saleDate}T12:00:00`).toISOString()
      : new Date().toISOString();

    const newSale = {
      id: uid('sale'),
      productId: product?.id || '',
      variantId: variant?.id || '',
      productName: avulsaData ? avulsaData.description : product.name,
      variantLabel: avulsaData ? 'Venda avulsa' : `${variant.color} • ${variant.size}`,
      qty,
      unitPrice,
      total,
      clientId: client?.id || '',
      clientName: client?.name || '',
      payment: paymentLabel,
      ...(splitPayments.length > 1 ? { splitPayments } : {}),
      downPayment,
      downPaymentMethod,
      installments,
      saleNotes,
      ...totals.ex,
      ...(avulsaData ? { avulsa: avulsaData } : {}),
      createdAt,
    };
    state.sales.push(newSale);
    let autoEntry = null;
    if (client && inRafflePeriod()) autoEntry = addRaffleEntryForClient(client);

    try {
      await window.AlleStorage.saveSale(state, newSale, product);
      if (autoEntry) await window.AlleStorage.saveRaffleEntry(state, autoEntry);
      showToast(autoEntry ? 'Venda registrada e cupom do sorteio gerado!' : avulsa ? 'Venda avulsa registrada (sem mexer no estoque)!' : (payment === 'Parcelado na Loja' ? 'Venda parcelada registrada!' : 'Venda registrada e estoque atualizado!'));
    } catch (err) {
      showToast(err.message || 'Erro ao registrar venda na nuvem.');
    }
    closeModal('modal-sale');
    renderAll();
  }

  // ---------- Eventos Globais ----------
  function bindEvents() {
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.querySelectorAll('[data-go-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.goView));
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    $('btn-clear-demo').addEventListener('click', async () => {
      if (!confirm('Remover os clientes de exemplo (mantendo seus vestidos já cadastrados)?')) return;
      state.isDemoData = false;
      state.products = (state.products || []).filter((p) => !p.id.startsWith('prod_demo_'));
      state.clients = (state.clients || []).filter((c) => !c.id.startsWith('cli_demo_'));
      state.raffleEntries = (state.raffleEntries || []).filter((r) => !r.id.startsWith('raf_demo_'));
      await persist();
      renderAll();
      showToast('Exemplos removidos! Seus vestidos foram mantidos.');
    });

    // Ações rápidas
    $('btn-home-new-sale').addEventListener('click', () => openSaleModal());
    $('btn-new-sale').addEventListener('click', () => openSaleModal());
    $('btn-new-product').addEventListener('click', () => openProductModal());
    $('btn-quick-add-product').addEventListener('click', () => openProductModal());
    $('btn-new-client').addEventListener('click', () => openClientModal());
    $('btn-quick-add-client').addEventListener('click', () => openClientModal());
    $('btn-save-raffle-config').addEventListener('click', async () => {
      const cfg={active:$('raffle-active').checked,start:$('raffle-start').value,end:$('raffle-end').value,draw:$('raffle-draw').value};
      if(cfg.active && (!cfg.start||!cfg.end||cfg.end<cfg.start)){showToast('Defina período válido do sorteio.');return;}
      state.settings.raffleTitle=JSON.stringify(cfg); state.raffleWinner=null;
      await window.AlleStorage.saveSettings(state); renderAll(); showToast(cfg.active?'Sorteio ativado!':'Sorteio desativado.');
    });
    $('btn-new-raffle-entry').addEventListener('click', () => { if(!inRafflePeriod()){showToast('Sorteio desativado ou fora do período.');return;} openClientModal(null, true); });

    // QR Code do Sorteio para Balcão
    $('btn-open-qr').addEventListener('click', () => {
      const cfg = window.AlleStorage.getCloudConfig();
      const baseOrigin =
        cfg.publicSiteUrl ||
        (window.location.protocol.startsWith('http')
          ? window.location.href.replace(/index\.html.*$/i, '').replace(/\/$/, '')
          : 'https://SEU-SITE-NO-NETLIFY.netlify.app');
      let raffleUrl = `${baseOrigin.replace(/\/$/, '')}/sorteio.html`;
      if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
        raffleUrl += `?u=${encodeURIComponent(cfg.supabaseUrl)}&k=${encodeURIComponent(cfg.supabaseAnonKey)}`;
      }
      $('qr-link-input').value = raffleUrl;
      const box = $('qr-canvas-box');
      box.innerHTML = '';
      if (window.QRCode) {
        new window.QRCode(box, {
          text: raffleUrl,
          width: 190,
          height: 190,
          colorDark: '#241F1C',
          colorLight: '#FFFFFF',
        });
      } else {
        box.innerHTML = '<div class="row-meta" style="padding:20px;">QR Code aparece automaticamente quando aberto com internet.</div>';
      }
      openModal('modal-qrcode');
    });

    $('btn-copy-qr-link').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('qr-link-input').value);
        showToast('Link copiado!');
      } catch {
        $('qr-link-input').select();
        showToast('Selecione e copie o link.');
      }
    });

    // Leitura automática de fichinha por foto (IA)
    $('cli-scan-photo').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      showToast('Lendo fichinha pela foto...');
      try {
        const compressed = await compressImage(file);
        const parsed = await window.AlleStorage.scanRafflePhoto(compressed);
        if (parsed.name) $('cli-name').value = parsed.name;
        if (parsed.phone) { $('cli-phone').value = displayPhoneBR(parsed.phone); maskPhoneInput($('cli-phone')); }
        if (parsed.birthDate) $('cli-birth').value = parsed.birthDate;
        showToast('Dados preenchidos! Confira e clique em Salvar.');
      } catch (err) {
        showToast(err.message || 'Ative a nuvem + IA para ler fotos automaticamente.');
      } finally {
        e.target.value = '';
      }
    });

    // Filtros de estoque & clientes
    ['stock-search', 'stock-filter-cat', 'stock-filter-size', 'stock-filter-avail'].forEach((id) => {
      $(id).addEventListener('input', renderStock);
      $(id).addEventListener('change', renderStock);
    });
    $('client-search').addEventListener('input', () => { clientsVisible = 10; renderClients(); });
    $('clients-list').addEventListener('click', (e) => { if (e.target.closest('[data-show-more-clients]')) { clientsVisible += 10; renderClients(); } });

    $('client-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-client-tab]');
      if (!btn) return;
      activeClientTab = btn.dataset.clientTab;
      clientsVisible = 10;
      document.querySelectorAll('[data-client-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      renderClients();
    });

    $('sales-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sales-tab]');
      if (!btn) return;
      activeSalesTab = btn.dataset.salesTab;
      document.querySelectorAll('[data-sales-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      renderSales();
    });

    $('sales-subtabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sales-pane]');
      if (!btn) return;
      activeSalesPane = btn.dataset.salesPane;
      renderSales();
    });

    $('sales-search').addEventListener('input', (e) => {
      salesSearchTerm = e.target.value;
      renderSales();
    });

    // Caixa
    $('btn-new-expense').addEventListener('click', () => openExpenseModal());
    $('btn-new-proof-fee').addEventListener('click', () =>
      openExpenseModal(null, { kind: 'in', category: 'Taxa de prova', amount: 10, paymentMethod: 'Pix' })
    );
    $('form-expense').addEventListener('submit', saveExpenseForm);
    $('exp-amount').addEventListener('input', (e) => maskMoneyInput(e.target));
    $('cash-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cash-filter]');
      if (!btn) return;
      activeCashFilter = btn.dataset.cashFilter;
      renderCash();
    });
    $('cash-search').addEventListener('input', (e) => {
      cashSearchTerm = e.target.value;
      renderCash();
    });
    $('btn-save-mp-percent').addEventListener('click', async () => {
      ensureCashState();
      const raw = $('cash-mp-percent').value.trim();
      const pct = parseMoneyBR(raw);
      if (raw && !(pct > 0 && pct < 100)) {
        showToast('Informe um % válido, ex.: 4,99');
        return;
      }
      state.settings.mpFeePercent = raw;
      await persist().catch(() => {});
      renderCash();
      showToast(raw ? 'Taxa estimada salva!' : 'Taxa estimada limpa.');
    });

    // Formulários
    $('btn-add-variant-row').addEventListener('click', () => addVariantBuilderRow());
    $('form-product').addEventListener('submit', saveProductForm);
    $('form-client').addEventListener('submit', saveClientForm);
    $('form-sale').addEventListener('submit', saveSaleForm);
    $('cli-birth').addEventListener('input', (e) => maskDateInput(e.target));
    $('cli-phone').addEventListener('input', (e) => maskPhoneInput(e.target));
    $('cli-phone').addEventListener('blur', (e) => {
      const formatted = formatPhoneBR(e.target.value);
      if (formatted) e.target.value = formatted;
    });

    $('prod-photo-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        currentPhotoData = await compressImage(file);
        $('prod-photo-preview').src = currentPhotoData;
        $('prod-photo-preview-wrap').style.display = 'block';
      } catch {
        showToast('Não foi possível carregar essa imagem.');
      }
    });

    $('btn-remove-photo').addEventListener('click', () => {
      currentPhotoData = '';
      $('prod-photo-file').value = '';
      $('prod-photo-preview-wrap').style.display = 'none';
    });

    $('sale-product').addEventListener('change', () => {
      populateSaleVariantOptions();
      if (isInstallmentPaymentSelected()) rebuildInstallmentsPreview();
    });
    $('sale-qty').addEventListener('input', () => {
      if (isInstallmentPaymentSelected()) rebuildInstallmentsPreview();
      else updateSaleTotalPreview();
    });
    $('sale-price').addEventListener('input', () => {
      if (isInstallmentPaymentSelected()) rebuildInstallmentsPreview();
      else updateSaleTotalPreview();
    });
    $('sale-payment').addEventListener('change', toggleInstallmentBox);
    $('sale-split').addEventListener('change', toggleSplitBox);
    $('sale-split-rows').addEventListener('input', updateSplitSummary);
    $('sale-split-rows').addEventListener('change', updateSplitSummary);
    $('sale-split-rows').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-split-remove]');
      if (!btn) return;
      const rows = document.querySelectorAll('[data-split-row]');
      if (rows.length <= 2) { showToast('Pagamento dividido precisa de pelo menos 2 formas. Para 1 forma só, desmarque “Dividir pagamento”.'); return; }
      btn.closest('[data-split-row]').remove();
      updateSplitSummary();
    });
    $('btn-split-add').addEventListener('click', () => {
      const total = saleFormTotals().total;
      const sum = round2(readSplitFromForm().reduce((s, p) => s + p.amount, 0));
      const remaining = Math.max(0, round2(total - sum));
      $('sale-split-rows').insertAdjacentHTML('beforeend', splitRowHtml('Pix', remaining));
      updateSplitSummary();
    });
    $('sale-avulsa').addEventListener('change', toggleAvulsaForm);
    [
      'sale-gift-wrap',
      'sale-gift-type',
      'sale-gift-cost',
      'sale-delivery-fee',
      'sale-delivery-note',
      'sale-shipping-method',
      'sale-shipping-cost',
      'sale-shipping-payer',
      'sale-shipping-advanced',
    ].forEach((id) => {
      $(id).addEventListener('input', () => {
        if (id === 'sale-delivery-fee' && Number($('sale-delivery-fee').value) > 0 && $('sale-shipping-method').value === 'retirada')
          $('sale-shipping-method').value = 'propria';
        if (isInstallmentPaymentSelected()) rebuildInstallmentsPreview();
        else updateSaleTotalPreview();
      });
      $(id).addEventListener('change', () => {
        if (isInstallmentPaymentSelected()) rebuildInstallmentsPreview();
        else updateSaleTotalPreview();
      });
    });
    document.querySelectorAll('[data-delivery-fee]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('sale-delivery-fee').value = btn.dataset.deliveryFee;
        if (Number(btn.dataset.deliveryFee) > 0) $('sale-shipping-method').value = 'propria';
        if (isInstallmentPaymentSelected()) rebuildInstallmentsPreview();
        else updateSaleTotalPreview();
      });
    });
    ['sale-down-payment', 'sale-installment-count', 'sale-first-due'].forEach((id) => {
      $(id).addEventListener('input', rebuildInstallmentsPreview);
      $(id).addEventListener('change', rebuildInstallmentsPreview);
    });

    // Delegação de cliques em cards e listas
    document.body.addEventListener('click', async (e) => {
      const editExp = e.target.closest('[data-edit-expense]');
      if (editExp) return openExpenseModal(editExp.dataset.editExpense);

      const repeatExp = e.target.closest('[data-repeat-expense]');
      if (repeatExp) {
        ensureCashState();
        const orig = state.expenses.find((x) => x.id === repeatExp.dataset.repeatExpense);
        if (orig) {
          return openExpenseModal(null, { ...orig, id: '', date: toLocalISODate() });
        }
        return;
      }

      const delExp = e.target.closest('[data-delete-expense]');
      if (delExp) {
        ensureCashState();
        const exp = state.expenses.find((x) => x.id === delExp.dataset.deleteExpense);
        if (!exp) return;
        if (!confirm(`Excluir o lançamento ${exp.category} de ${formatMoney(exp.amount)}?`)) return;
        state.expenses = state.expenses.filter((x) => x.id !== exp.id);
        try {
          if (window.AlleStorage.deleteExpense) await window.AlleStorage.deleteExpense(state, exp.id);
          else await persist();
        } catch {
          await persist().catch(() => {});
        }
        renderAll();
        showToast('Lançamento excluído do caixa.');
        return;
      }

      const zoomEl = e.target.closest('[data-zoom-photo]');
      if (zoomEl) {
        $('modal-photo-title').textContent = zoomEl.dataset.zoomTitle || 'Foto da Peça';
        $('modal-photo-img').src = zoomEl.dataset.zoomPhoto;
        $('modal-photo-caption').textContent = zoomEl.dataset.zoomCaption || '';
        openModal('modal-photo');
        return;
      }

      const qtyBtn = e.target.closest('[data-qty-delta]');
      if (qtyBtn) {
        const prod = state.products.find((p) => p.id === qtyBtn.dataset.prodId);
        const variant = prod?.variants.find((v) => v.id === qtyBtn.dataset.varId);
        if (!variant) return;
        variant.qty = Math.max(0, Number(variant.qty || 0) + parseInt(qtyBtn.dataset.qtyDelta, 10));
        await window.AlleStorage.saveProduct(state, prod);
        renderAll();
        return;
      }

      const editProd = e.target.closest('[data-edit-product]');
      if (editProd) return openProductModal(editProd.dataset.editProduct);

      const delProd = e.target.closest('[data-delete-product]');
      if (delProd) {
        if (!confirm('Excluir esta peça do catálogo?')) return;
        const delId = delProd.dataset.deleteProduct;
        state.products = state.products.filter((p) => p.id !== delId);
        await window.AlleStorage.deleteProduct(state, delId);
        renderAll();
        showToast('Peça excluída.');
        return;
      }

      const sellProd = e.target.closest('[data-sell-product]');
      if (sellProd) return openSaleModal(sellProd.dataset.sellProduct);

      const editCli = e.target.closest('[data-edit-client]');
      if (editCli) return openClientModal(editCli.dataset.editClient);

      const delCli = e.target.closest('[data-delete-client]');
      if (delCli) {
        if (!confirm('Excluir esta cliente?')) return;
        const delId = delCli.dataset.deleteClient;
        state.clients = state.clients.filter((c) => c.id !== delId);
        await window.AlleStorage.deleteClient(state, delId);
        renderAll();
        showToast('Cliente removida.');
        return;
      }

      const toggleSaleDetail = e.target.closest('[data-toggle-sale-detail]');
      if (toggleSaleDetail) {
        const id = toggleSaleDetail.dataset.toggleSaleDetail;
        if (expandedSales.has(id)) expandedSales.delete(id);
        else expandedSales.add(id);
        renderSales();
        return;
      }

      const mergeInst = e.target.closest('[data-merge-inst]');
      if (mergeInst) {
        const sale = state.sales.find((s) => s.id === mergeInst.dataset.mergeInst);
        const dateEl = mergeInst.closest('.sale-installments')?.querySelector('input[type="date"]');
        if (!sale || !dateEl?.value) { showToast('Escolha a data da parcela única.'); return; }
        const open = sale.installments.filter(i=>!i.paid);
        const amount = Math.round(open.reduce((a,i)=>a+Number(i.amount||0),0)*100)/100;
        const paid = sale.installments.filter(i=>i.paid);
        sale.installments = [...paid, {number: paid.length+1, dueDate: dateEl.value, amount, paid:false, paidAt:''}];
        try { await window.AlleStorage.saveSale(state, sale, null); renderAll(); showToast('Parcelas juntadas em 1 só!'); }
        catch(err){ showToast(err.message||'Erro ao juntar parcelas.'); }
        return;
      }
      const editInstDate = e.target.closest('[data-edit-inst-date]');
      if (editInstDate) {
        const sale = state.sales.find((s) => s.id === editInstDate.dataset.saleId);
        const inst = sale?.installments?.find((i) => Number(i.number) === parseInt(editInstDate.dataset.editInstDate, 10));
        if (!sale || !inst) return;
        const atual = inst.dueDate ? inst.dueDate.split('-').reverse().join('/') : '';
        const nova = prompt(`Nova data de vencimento da parcela ${inst.number} (dd/mm/aaaa):`, atual);
        if (!nova) return;
        const m = nova.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!m) { showToast('Data inválida. Use dd/mm/aaaa.'); return; }
        const iso = `${m[3]}-${m[2]}-${m[1]}`;
        const old = inst.dueDate; inst.dueDate = iso;
        try { await window.AlleStorage.saveSale(state, sale, null); renderAll(); showToast(`Parcela ${inst.number} agora vence em ${nova.trim()}.`); }
        catch (err) { inst.dueDate = old; showToast(err.message || 'Erro ao alterar data.'); }
        return;
      }
      const toggleInst = e.target.closest('[data-toggle-inst]');
      if (toggleInst) {
        const sale = state.sales.find((s) => s.id === toggleInst.dataset.saleId);
        const instNum = parseInt(toggleInst.dataset.toggleInst, 10);
        const inst = sale?.installments?.find((i) => Number(i.number) === instNum);
        if (!sale || !inst) return;
        const av = saleAvulsa(sale);
        if (!inst.paid && av?.settlementDiscount > 0) {
          const openOthers = sale.installments.filter((i) => !i.paid && i !== inst);
          if (openOthers.length === 0 && av.settlementDiscount < Number(inst.amount || 0)) {
            const receber = round2(Number(inst.amount) - av.settlementDiscount);
            if (!confirm(`Quitar com desconto combinado?\n\nFalta ${formatMoney(inst.amount)}; desconto de ${formatMoney(av.settlementDiscount)}${av.settlementNote ? ` (${av.settlementNote})` : ''}.\nReceber ${formatMoney(receber)} e fechar a venda?\n\nCancelar = receber os ${formatMoney(inst.amount)} cheios.`)) {
              // segue sem desconto
            } else {
              inst.paidAmount = receber;
              inst.discount = av.settlementDiscount;
            }
          }
        }
        inst.paid = !inst.paid;
        inst.paidAt = inst.paid ? toLocalISODate() : '';
        if (!inst.paid) { delete inst.paidAmount; delete inst.discount; }
        try {
          await window.AlleStorage.saveSale(state, sale, null);
          renderAll();
          showToast(inst.paid ? `Parcela ${inst.number} marcada como paga!` : `Parcela ${inst.number} reaberta.`);
        } catch (err) {
          inst.paid = !inst.paid;
          showToast(err.message || 'Erro ao atualizar parcela.');
        }
        return;
      }

      const changePayment = e.target.closest('[data-change-sale-payment]');
      if (changePayment) {
        const sale = state.sales.find((s) => s.id === changePayment.dataset.changeSalePayment);
        const select = document.querySelector(`[data-sale-payment-select="${changePayment.dataset.changeSalePayment}"]`);
        if (!sale || !select) return;
        const novo = select.value;
        if (novo === sale.payment) { showToast('A forma de pagamento já é ' + novo + '.'); return; }
        const anterior = sale.payment;
        sale.payment = novo;
        try {
          await window.AlleStorage.saveSale(state, sale, null);
          renderAll();
          showToast('Forma de pagamento alterada: ' + anterior + ' → ' + novo + '.');
        } catch (err) {
          sale.payment = anterior;
          showToast(err.message || 'Erro ao alterar a forma de pagamento.');
        }
        return;
      }

      const cancelSale = e.target.closest('[data-cancel-sale]');
      if (cancelSale) {
        const sale = state.sales.find((s) => s.id === cancelSale.dataset.cancelSale);
        if (!sale) return;
        if (!confirm(isAvulsaSale(sale) ? 'Excluir este lançamento de venda avulsa? Nenhuma peça volta ao estoque (não houve baixa).' : 'Estornar esta venda e devolver a peça ao estoque?')) return;
        const prod = state.products.find((p) => p.id === sale.productId);
        const variant = prod?.variants.find((v) => v.id === sale.variantId);
        if (variant) variant.qty = Number(variant.qty || 0) + Number(sale.qty || 0);
        state.sales = state.sales.filter((s) => s.id !== sale.id);
        await window.AlleStorage.deleteSale(state, sale.id, prod);
        renderAll();
        showToast(isAvulsaSale(sale) ? 'Lançamento avulso excluído.' : 'Venda estornada e estoque devolvido.');
        return;
      }

      const delRaffle = e.target.closest('[data-delete-raffle]');
      if (delRaffle) {
        const delId = delRaffle.dataset.deleteRaffle;
        state.raffleEntries = state.raffleEntries.filter((r) => r.id !== delId);
        await window.AlleStorage.deleteRaffleEntry(state, delId);
        renderAll();
        showToast('Cupom removido do sorteio.');
      }
    });

    // Sortear ganhadora
    $('btn-draw-winner').addEventListener('click', async () => {
      if (state.raffleEntries.length === 0) {
        showToast('Cadastre pelo menos uma fichinha para sortear.');
        return;
      }
      const pool=currentRaffleEntries(); if(!pool.length){showToast('Sem cupons do sorteio atual.');return;} const winner = pool[Math.floor(Math.random()*pool.length)];
      state.raffleWinner = winner;
      await window.AlleStorage.saveSettings(state);
      renderRaffle();
      showToast(`🎉 Cupom #${String(winner.ticketNumber).padStart(3, '0')} sorteado!`);
    });

    // Configurações, Nuvem e Backup
    $('btn-open-settings').addEventListener('click', () => {
      $('set-bday-msg').value = state.settings?.birthdayMessage || '';
      const cfg = window.AlleStorage.getCloudConfig();
      $('cfg-sb-url').value = cfg.supabaseUrl || '';
      $('cfg-sb-key').value = cfg.supabaseAnonKey || '';
      $('cfg-site-url').value = cfg.publicSiteUrl || '';
      openModal('modal-settings');
    });

    $('btn-save-settings').addEventListener('click', async () => {
      state.settings.birthdayMessage = $('set-bday-msg').value.trim();
      await window.AlleStorage.saveSettings(state);
      renderAll();
      showToast('Mensagem de aniversário salva!');
    });

    $('btn-save-cloud-cfg').addEventListener('click', async () => {
      window.AlleStorage.saveCloudConfig({
        supabaseUrl: $('cfg-sb-url').value,
        supabaseAnonKey: $('cfg-sb-key').value,
        publicSiteUrl: $('cfg-site-url').value,
      });
      closeModal('modal-settings');
      showToast('Configuração salva! Conectando...');
      await init();
    });

    $('btn-push-local-cloud').addEventListener('click', async () => {
      try {
        const counts = await window.AlleStorage.pushLocalStateToCloud();
        state = await window.AlleStorage.loadState();
        renderAll();
        showToast(`Enviado para nuvem: ${counts.products} peças e ${counts.clients} clientes!`);
      } catch (err) {
        showToast(err.message || 'Erro ao enviar dados para a nuvem.');
      }
    });

    $('btn-sync-refresh').addEventListener('click', async () => {
      try {
        state = await window.AlleStorage.loadState();
        renderAll();
        showToast('Dados atualizados da nuvem!');
      } catch (err) {
        showToast(err.message || 'Não foi possível atualizar.');
      }
    });

    $('form-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('login-error').style.display = 'none';
      const btn = $('btn-login-submit');
      btn.disabled = true;
      btn.textContent = 'Entrando...';
      try {
        await window.AlleStorage.signIn($('login-email').value.trim(), $('login-pass').value);
        closeModal('login-overlay');
        state = await window.AlleStorage.loadState();
        updateSyncUI(true);
        renderAll();
        showToast('Bem-vinda à Alle Closet!');
      } catch (err) {
        $('login-error').textContent = err?.message || 'E-mail ou senha inválidos.';
        $('login-error').style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Entrar na Loja';
      }
    });

    $('btn-use-local-fallback').addEventListener('click', async () => {
      closeModal('login-overlay');
      state = await window.AlleStorage.loadLocalState();
      updateSyncUI(false);
      renderAll();
      showToast('Rodando no modo local deste PC.');
    });

    $('btn-logout').addEventListener('click', async () => {
      await window.AlleStorage.signOut();
      updateSyncUI(false);
      openModal('login-overlay');
    });

    $('btn-export-backup').addEventListener('click', () => {
      window.AlleStorage.exportBackupFile(state);
      showToast('Backup baixado!');
    });

    $('btn-home-backup').addEventListener('click', () => {
      if (!state) {
        showToast('Aguarde os dados carregarem e tente de novo.');
        return;
      }
      window.AlleStorage.exportBackupFile(state);
      showToast('Backup baixado!');
    });

    $('input-import-backup').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const imported = await window.AlleStorage.parseBackupFile(file);
        state = imported;
        await persist();
        renderAll();
        closeModal('modal-settings');
        showToast('Backup restaurado com sucesso!');
      } catch (err) {
        showToast(err.message || 'Erro ao restaurar backup.');
      } finally {
        e.target.value = '';
      }
    });
  }

  function updateSyncUI(cloudLoggedIn) {
    const badge = $('sync-status-badge');
    if (cloudLoggedIn) {
      badge.textContent = '☁️ Nuvem';
      badge.className = 'badge badge-ok';
      $('btn-sync-refresh').style.display = 'inline-flex';
      $('btn-logout').style.display = 'inline-flex';
    } else {
      badge.textContent = 'Modo Local';
      badge.className = 'badge badge-soft';
      $('btn-sync-refresh').style.display = 'none';
      $('btn-logout').style.display = 'none';
    }
  }

  let eventsBound = false;

  async function init() {
    if (!eventsBound) {
      bindEvents();
      eventsBound = true;
    }
    try {
      if (window.AlleStorage.isCloudReady()) {
        const session = await window.AlleStorage.getSession();
        if (!session) {
          state = window.AlleStorage.createEmptyState();
          updateSyncUI(false);
          renderAll();
          openModal('login-overlay');
          return;
        }
        state = await window.AlleStorage.loadState();
        updateSyncUI(true);
      } else {
        state = await window.AlleStorage.loadState();
        updateSyncUI(false);
      }
    } catch (err) {
      console.error('Erro ao carregar dados:', err);
      state = await window.AlleStorage.loadLocalState();
      updateSyncUI(false);
    }
    const params = new URLSearchParams(window.location.search);
    const initialView = params.get('view');
    if (initialView && ['home', 'stock', 'clients', 'sales', 'raffle'].includes(initialView)) {
      switchView(initialView);
    } else {
      switchView('stock');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
