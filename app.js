(function () {
  'use strict';

  const HUB_CFG_KEY = 'TEST_life_hub_config_v1';
  const DEFAULT_TEST_GAS_URL = 'https://script.google.com/macros/s/AKfycbwHyGAjVy_1x85y_WChyaYBeE-HNHaqof8jp2tkBZX-py_EjySIpVw25eTEEutVn8ctSQ/exec';
  const DEFAULT_TEST_PASS = 'fridge2026';

  let currentTab = 'home';
  let resetArmed = false;
  let resetTimer = null;
  let pendingOpenLatestOnReceiptLoad = false;

  function safeSetLs(key, val) {
    try {
      localStorage.setItem(key, val);
      return true;
    } catch (ignore) {
      return false;
    }
  }

  function readIdbKey(dbName, storeName, key) {
    return new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      try {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
        };
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          try {
            if (!db.objectStoreNames.contains(storeName)) {
              db.close();
              resolve(null);
              return;
            }
            const tx = db.transaction(storeName, 'readonly');
            const getReq = tx.objectStore(storeName).get(key);
            getReq.onsuccess = () => {
              const val = getReq.result ?? null;
              try { db.close(); } catch (ignore) {}
              resolve(val);
            };
            getReq.onerror = () => {
              try { db.close(); } catch (ignore) {}
              resolve(null);
            };
          } catch (ignore) {
            try { db.close(); } catch (e2) {}
            resolve(null);
          }
        };
      } catch (ignore) {
        resolve(null);
      }
    });
  }

  function writeIdbKey(dbName, storeName, key, value) {
    return new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') { resolve(false); return; }
      try {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
        };
        req.onerror = () => resolve(false);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(storeName, 'readwrite');
            tx.objectStore(storeName).put(value, key);
            tx.oncomplete = () => { try { db.close(); } catch (ignore) {} resolve(true); };
            tx.onerror = () => { try { db.close(); } catch (ignore) {} resolve(false); };
          } catch (ignore) {
            try { db.close(); } catch (e2) {}
            resolve(false);
          }
        };
      } catch (ignore) {
        resolve(false);
      }
    });
  }

  function loadHubConfig() {
    try {
      const raw = localStorage.getItem(HUB_CFG_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          owner: String(p.owner || 'yuto').trim(),
          gasUrl: String(p.gasUrl || DEFAULT_TEST_GAS_URL).trim(),
          passcode: String(p.passcode || DEFAULT_TEST_PASS).trim()
        };
      }
    } catch (ignore) {}
    return { owner: 'yuto', gasUrl: DEFAULT_TEST_GAS_URL, passcode: DEFAULT_TEST_PASS };
  }

  function syncConfigToAllTestApps(cfg) {
    safeSetLs(HUB_CFG_KEY, JSON.stringify(cfg));

    safeSetLs('TEST_receipt_hub_v1_config', JSON.stringify({
      owner: cfg.owner,
      apiUrl: cfg.gasUrl,
      passcode: cfg.passcode
    }));

    safeSetLs('TEST_oishikattaFridge.settings.v1', JSON.stringify({
      apiUrl: cfg.gasUrl,
      passcode: cfg.passcode
    }));

    let kSettings = {};
    try {
      const raw = localStorage.getItem('TEST_kakeiflow_secure_settings_permanent');
      if (raw) kSettings = JSON.parse(decodeURIComponent(atob(raw)));
    } catch (ignore) {}
    kSettings.receiptHubGasUrl = cfg.gasUrl;
    kSettings.receiptHubPasscode = cfg.passcode;
    kSettings.receiptHubOwner = cfg.owner;
    const enc = btoa(encodeURIComponent(JSON.stringify(kSettings)));
    safeSetLs('TEST_kakeiflow_secure_settings_permanent', enc);
    try { localStorage.removeItem('TEST_kakeiflow_secure_settings_v6'); } catch (ignore) {}
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('hubToast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3800);
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function todayYmd() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatJapaneseToday() {
    const d = new Date();
    const w = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
    return `${d.getMonth() + 1}月${d.getDate()}日（${w}）`;
  }

  function updateGreeting(cfg) {
    const h = new Date().getHours();
    const greet = h < 11 ? 'おはようございます' : (h < 18 ? 'こんにちは' : 'こんばんは');
    const gEl = document.getElementById('homeGreeting');
    const uEl = document.getElementById('homeUserName');
    if (gEl) gEl.textContent = greet;
    if (uEl) uEl.textContent = (cfg.owner === 'saya' ? 'さや' : 'ゆうと') + ' 👋';
  }

  // =========================================================
  // ペアカレ起動時写真スプラッシュ（本番IDBから読取専用で表示）
  // =========================================================
  function extractPhotoUrl(cfg) {
    if (!cfg || typeof cfg !== 'object' || cfg.enabled === false) return '';
    if (Array.isArray(cfg.photos) && cfg.photos.length > 0) {
      const valid = cfg.photos
        .map((p) => (typeof p === 'string' ? p : (p && (p.dataUrl || p.url)) || ''))
        .filter(Boolean);
      if (valid.length > 0) {
        return valid[Math.floor(Math.random() * valid.length)];
      }
    }
    return typeof cfg.dataUrl === 'string' ? cfg.dataUrl : '';
  }

  async function maybeShowWelcomeSplash() {
    let welcomeCfg = null;
    try {
      welcomeCfg = await readIdbKey('FutariCalDB', 'keyval', 'paircal_welcome_photo_dedicated_v1');
    } catch (ignore) {}
    if (!extractPhotoUrl(welcomeCfg)) {
      try {
        const raw = localStorage.getItem('paircal_welcome_photo_dedicated_v1');
        if (raw) welcomeCfg = JSON.parse(raw);
      } catch (ignore) {}
    }
    const photoUrl = extractPhotoUrl(welcomeCfg);
    if (!photoUrl) return;

    const splash = document.getElementById('hubSplash');
    const img = document.getElementById('hubSplashImg');
    const dateEl = document.getElementById('hubSplashDate');
    const msgEl = document.getElementById('hubSplashMsg');
    if (!splash || !img) return;

    img.src = photoUrl;
    if (dateEl) dateEl.textContent = formatJapaneseToday();
    if (msgEl) msgEl.textContent = (welcomeCfg && welcomeCfg.message) || '今日も一日お疲れ様💕';

    splash.hidden = false;
    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      splash.classList.add('fade-out');
      setTimeout(() => { splash.hidden = true; }, 460);
    };
    splash.addEventListener('click', dismiss, { once: true });
    setTimeout(dismiss, 2300);
  }

  // =========================================================
  // 案A：ホームダッシュボードの実データ描画
  // =========================================================
  function updatePendingReceiptBadge(count) {
    const n = Number(count || 0);
    const badge = document.getElementById('navReceiptBadge');
    const card = document.getElementById('dashReceiptCard');
    const text = document.getElementById('dashReceiptCountText');
    if (badge) {
      badge.hidden = n <= 0;
      badge.textContent = n > 9 ? '9+' : String(n);
    }
    if (card) card.hidden = n <= 0;
    if (text) text.textContent = `${n}件あります`;
  }

  async function refreshCalendarCard() {
    const dateLabel = document.getElementById('dashTodayDateLabel');
    const shiftsEl = document.getElementById('dashTodayShifts');
    const shopEl = document.getElementById('dashTodayShopping');
    if (dateLabel) dateLabel.textContent = formatJapaneseToday();

    let pStore = await readIdbKey('TEST_FutariCalDB', 'keyval', 'TEST_futarical_store_v1');
    if (!pStore) {
      try {
        const raw = localStorage.getItem('TEST_futarical_store_v1');
        if (raw) pStore = JSON.parse(raw);
      } catch (ignore) {}
    }

    if (!pStore || typeof pStore !== 'object') {
      if (shiftsEl) shiftsEl.innerHTML = '<span class="dash-muted">設定（⚙️）から本番データをコピーすると今日の予定が表示されます</span>';
      if (shopEl) shopEl.textContent = '🛒 買い物リスト：データ未コピー';
      return;
    }

    const today = todayYmd();
    const partners = (pStore.metadata && pStore.metadata.partners) || {};
    const nameA = (partners.partnerA && partners.partnerA.name) || 'ゆうと';
    const nameB = (partners.partnerB && partners.partnerB.name) || 'さや';
    const stampsById = {};
    (pStore.stamps || []).forEach((st) => { if (st && st.id) stampsById[st.id] = st; });

    const pills = [];
    const shiftList = Object.values(pStore.shifts || {}).filter((s) => s && !s.deletedAt && s.date === today);
    ['partnerA', 'partnerB'].forEach((pid) => {
      const sh = shiftList.find((s) => s.partnerId === pid);
      const who = pid === 'partnerA' ? nameA : nameB;
      const cls = pid === 'partnerA' ? 'shift-pill-a' : 'shift-pill-b';
      if (sh) {
        const st = stampsById[sh.stampId];
        const label = sh.customLabel || (st && st.label) || '予定あり';
        const timeStr = (sh.startTime && sh.endTime) ? ` ${sh.startTime}-${sh.endTime}` : ((st && st.startTime && st.endTime) ? ` ${st.startTime}-${st.endTime}` : '');
        pills.push(`<span class="shift-pill ${cls}">${escapeHtml(who)}：${escapeHtml(label)}${escapeHtml(timeStr)}</span>`);
      }
    });

    const events = Object.values(pStore.events || {}).filter((e) => e && !e.deletedAt && !e.isTask && e.date === today);
    events.slice(0, 3).forEach((ev) => {
      const t = ev.startTime ? `${ev.startTime} ` : '';
      pills.push(`<span class="shift-pill shift-pill-shared">📌 ${escapeHtml(t + (ev.title || '予定'))}</span>`);
    });

    if (shiftsEl) {
      shiftsEl.innerHTML = pills.length > 0
        ? pills.join('')
        : '<span class="dash-muted">今日のシフト・予定は登録されていません</span>';
    }

    const shoppingTasks = Object.values(pStore.events || {}).filter(
      (e) => e && !e.deletedAt && e.isTask && !e.isCompleted && (e.taskCategory === 'shopping' || /🛒/.test(e.title || ''))
    );
    if (shopEl) {
      if (shoppingTasks.length > 0) {
        const names = shoppingTasks.slice(0, 4).map((t) => String(t.title || '').replace(/^[🛒🛍️]\s*/, '').trim()).filter(Boolean);
        const suffix = shoppingTasks.length > 4 ? ` 他${shoppingTasks.length - 4}件` : '';
        shopEl.textContent = `🛒 買い物リスト：${names.join('・')}${suffix}`;
      } else {
        shopEl.textContent = '🛒 買い物リスト：未完了なし';
      }
    }
  }

  async function refreshBudgetCard() {
    const monthLabel = document.getElementById('dashBudgetMonthLabel');
    const balEl = document.getElementById('dashTotalBalance');
    const foodEl = document.getElementById('dashMonthFoodText');
    const fillEl = document.getElementById('dashFoodBarFill');
    const subEl = document.getElementById('dashMonthExpenseSub');

    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (monthLabel) monthLabel.textContent = `${now.getMonth() + 1}月`;

    let kStore = await readIdbKey('TEST_KakeiFlowBackupDB', 'kv', 'latest_store');
    if (!kStore) {
      try {
        const raw = localStorage.getItem('TEST_kakeiflow_store_data_permanent');
        if (raw) kStore = JSON.parse(raw);
      } catch (ignore) {}
    }

    if (!kStore || !Array.isArray(kStore.accounts)) {
      if (balEl) balEl.textContent = '¥---';
      if (foodEl) foodEl.textContent = 'データ未コピー';
      if (subEl) subEl.textContent = '設定（⚙️）から本番データをコピーできます';
      if (fillEl) fillEl.style.width = '0%';
      return;
    }

    const totalBal = kStore.accounts.reduce((sum, a) => {
      if (!a || a.type === 'credit_card' || a.type === 'reserve') return sum;
      return sum + (Number(a.balance) || 0);
    }, 0);

    let monthFood = 0;
    let monthTotal = 0;
    (kStore.transactions || []).forEach((t) => {
      if (!t || t.type !== 'expense' || t.excludeFromBudget || t.reserveAllocation) return;
      if (String(t.date || '').slice(0, 7) !== ym) return;
      const amt = Number(t.amount) || 0;
      monthTotal += amt;
      if (t.category === '食費') monthFood += amt;
    });

    if (balEl) balEl.textContent = `¥${Math.round(totalBal).toLocaleString()}`;
    if (foodEl) foodEl.textContent = `今月の食費 ¥${Math.round(monthFood).toLocaleString()}`;
    if (subEl) subEl.textContent = `今月の支出合計：¥${Math.round(monthTotal).toLocaleString()}`;
    const pct = monthTotal > 0 ? Math.min(100, Math.round((monthFood / monthTotal) * 100)) : 0;
    if (fillEl) fillEl.style.width = `${pct}%`;
  }

  async function refreshGasSummaryCards(cfg) {
    const statusPill = document.getElementById('dashFridgeStatusPill');
    const countText = document.getElementById('dashFridgeCountText');

    // 1. 未確認レシート件数
    try {
      const qs = new URLSearchParams({
        action: 'receiptBatches',
        passcode: cfg.passcode,
        owner: cfg.owner
      });
      const res = await fetch(cfg.gasUrl + '?' + qs.toString(), { method: 'GET' });
      const data = await res.json();
      if (data && data.status === 'ok') {
        updatePendingReceiptBadge((data.batches || []).length);
      }
    } catch (ignore) {}

    // 2. 冷蔵庫在庫件数
    try {
      const qs = new URLSearchParams({
        action: 'inventory',
        passcode: cfg.passcode
      });
      const res = await fetch(cfg.gasUrl + '?' + qs.toString(), { method: 'GET' });
      const data = await res.json();
      const inv = (data && Array.isArray(data.inventory)) ? data.inventory : [];
      const inStock = inv.filter((it) => it && it.status === 'あり').length;
      if (countText) countText.textContent = `在庫あり ${inStock}品（登録マスタ ${inv.length}品）`;
      if (statusPill) statusPill.textContent = '最新';
    } catch (ignore) {
      if (countText) countText.textContent = 'タップして冷蔵庫を確認';
      if (statusPill) statusPill.textContent = 'オフライン';
    }
  }

  async function refreshHomeDashboard(withNetwork = true) {
    const cfg = loadHubConfig();
    updateGreeting(cfg);
    await Promise.all([refreshCalendarCard(), refreshBudgetCard()]);
    if (withNetwork) {
      refreshGasSummaryCards(cfg);
    }
  }

  // =========================================================
  // タブ切替 & iframe管理
  // =========================================================
  function switchTab(tabKey, opts = {}) {
    currentTab = tabKey;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabKey);
    });

    const dash = document.getElementById('homeDashboard');
    if (dash) dash.classList.toggle('active', tabKey === 'home');

    document.querySelectorAll('.app-frame').forEach((fr) => {
      const isTarget = fr.id === 'frame-' + tabKey;
      if (isTarget) {
        if (!fr.getAttribute('src') && fr.dataset.src) {
          fr.setAttribute('src', fr.dataset.src);
        } else if (tabKey === 'receipt' && opts.openLatestPending) {
          try {
            fr.contentWindow.postMessage({ type: 'life-hub:open-latest-pending' }, '*');
          } catch (ignore) {}
        }
      }
      fr.classList.toggle('active', isTarget);
    });

    if (tabKey === 'receipt' && opts.openLatestPending) {
      pendingOpenLatestOnReceiptLoad = true;
    }

    if (tabKey === 'home') {
      refreshHomeDashboard(true);
    }
  }

  function reloadFrame(tabKey) {
    const fr = document.getElementById('frame-' + tabKey);
    if (fr && fr.getAttribute('src')) {
      try { fr.contentWindow.location.reload(); } catch (ignore) {
        fr.setAttribute('src', fr.getAttribute('src'));
      }
    }
  }

  function reloadLoadedFrames() {
    ['paircal', 'receipt', 'kakeibo', 'recipe'].forEach(reloadFrame);
  }

  function clearBulkyTestLocalStorage() {
    [
      'TEST_kakeiflow_store_data_permanent',
      'TEST_kakeiflow_store_data_v6',
      'TEST_kakeiflow_auto_backups_v1',
      'TEST_oishikattaFridge.cache.v1',
      'TEST_futarical_store_v1',
      'TEST_paircal_welcome_photo_dedicated_v1',
      'TEST_paircal_auto_backups_v1',
      'TEST_paircal_auto_backups_fallback_v1'
    ].forEach((k) => {
      try { localStorage.removeItem(k); } catch (ignore) {}
    });
  }

  function setupBackGuard() {
    try {
      history.replaceState({ hubGuard: 'root' }, '');
      history.pushState({ hubGuard: 'stay' }, '');
    } catch (ignore) {}
    window.addEventListener('popstate', () => {
      const modal = document.getElementById('hubSettingsModal');
      if (modal && !modal.hidden) {
        modal.hidden = true;
        history.pushState({ hubGuard: 'stay' }, '');
        return;
      }
      if (currentTab !== 'home') {
        switchTab('home');
        history.pushState({ hubGuard: 'stay' }, '');
        return;
      }
      history.pushState({ hubGuard: 'stay' }, '');
      showToast('誤終了防止のため戻るボタンを無効にしています');
    });
  }

  // 子iframeからの連携イベント受信（レシート解析・確定・破棄など）
  window.addEventListener('message', (ev) => {
    const msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'life-hub:receipt-batches-updated') {
      updatePendingReceiptBadge(msg.count || 0);
    } else if (msg.type === 'life-hub:receipt-committed') {
      updatePendingReceiptBadge(msg.remainingCount || 0);
      reloadFrame('kakeibo');
      reloadFrame('recipe');
      refreshHomeDashboard(true);
      if (msg.summary) showToast(msg.summary);
    } else if (msg.type === 'life-hub:receipt-saved-later') {
      updatePendingReceiptBadge(msg.count || 1);
      switchTab('home');
      showToast('📥 一時保存しました。ホームの通知からいつでも確認できます');
    } else if (msg.type === 'life-hub:receipt-ready') {
      if (pendingOpenLatestOnReceiptLoad) {
        pendingOpenLatestOnReceiptLoad = false;
        const fr = document.getElementById('frame-receipt');
        if (fr && fr.contentWindow) {
          fr.contentWindow.postMessage({ type: 'life-hub:open-latest-pending' }, '*');
        }
      }
    }
  });

  function init() {
    setupBackGuard();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const cfg = loadHubConfig();
    syncConfigToAllTestApps(cfg);
    updateGreeting(cfg);
    maybeShowWelcomeSplash();
    refreshHomeDashboard(true);

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // ホーム画面のカード・ショートカット導線
    const openRcptBtn = document.getElementById('dashOpenReceiptBtn');
    if (openRcptBtn) {
      openRcptBtn.addEventListener('click', () => switchTab('receipt', { openLatestPending: true }));
    }
    const calCard = document.getElementById('dashCalendarCard');
    if (calCard) calCard.addEventListener('click', () => switchTab('paircal'));
    const budCard = document.getElementById('dashBudgetCard');
    if (budCard) budCard.addEventListener('click', () => switchTab('kakeibo'));
    const goFridge = document.getElementById('dashGoFridgeBtn');
    if (goFridge) goFridge.addEventListener('click', () => switchTab('recipe'));
    const goRecipe = document.getElementById('dashGoRecipeBtn');
    if (goRecipe) goRecipe.addEventListener('click', () => switchTab('recipe'));

    const refreshDashBtn = document.getElementById('hubRefreshDashBtn');
    if (refreshDashBtn) {
      refreshDashBtn.addEventListener('click', async () => {
        await refreshHomeDashboard(true);
        showToast('ホームを最新化しました');
      });
    }

    // 共通設定モーダル
    const modal = document.getElementById('hubSettingsModal');
    document.getElementById('hubSettingsBtn').addEventListener('click', () => {
      const cur = loadHubConfig();
      document.getElementById('hubOwnerSelect').value = cur.owner;
      document.getElementById('hubGasUrlInput').value = cur.gasUrl;
      document.getElementById('hubPasscodeInput').value = cur.passcode;
      modal.hidden = false;
    });

    document.getElementById('hubCloseModalBtn').addEventListener('click', () => { modal.hidden = true; });
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });

    document.getElementById('hubSaveSettingsBtn').addEventListener('click', () => {
      const next = {
        owner: document.getElementById('hubOwnerSelect').value || 'yuto',
        gasUrl: document.getElementById('hubGasUrlInput').value.trim() || DEFAULT_TEST_GAS_URL,
        passcode: document.getElementById('hubPasscodeInput').value.trim() || DEFAULT_TEST_PASS
      };
      syncConfigToAllTestApps(next);
      modal.hidden = true;
      reloadLoadedFrames();
      refreshHomeDashboard(true);
      showToast('テスト設定を全機能へ反映しました');
    });

    const reloadAllBtn = document.getElementById('hubReloadAllBtn');
    if (reloadAllBtn) {
      reloadAllBtn.addEventListener('click', () => {
        reloadLoadedFrames();
        refreshHomeDashboard(true);
        modal.hidden = true;
        showToast('全タブを再読み込みしました');
      });
    }

    const copyProdBtn = document.getElementById('hubCopyProdDataBtn');
    if (copyProdBtn) {
      copyProdBtn.addEventListener('click', async () => {
        copyProdBtn.disabled = true;
        const origLabel = copyProdBtn.textContent;
        copyProdBtn.textContent = '⏳ 本番データを安全にコピー中...';
        try {
          const copiedParts = [];
          clearBulkyTestLocalStorage();

          // 1. 冷蔵庫在庫＆マスタ（テスト用スプレッドシートへ）
          const cur = loadHubConfig();
          try {
            const res = await fetch(cur.gasUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'cloneProdSheetsToTest',
                passcode: cur.passcode
              })
            });
            const data = await res.json();
            if (data && data.status === 'ok') {
              copiedParts.push('冷蔵庫在庫＆マスタ');
            }
          } catch (ignore) {}

          // 2. 家計簿（IndexedDBへ直接コピー）
          let kStoreObj = null;
          for (const key of ['kakeiflow_store_data_permanent', 'kakeiflow_store_data_v6']) {
            const raw = localStorage.getItem(key);
            if (raw) {
              try {
                const parsed = JSON.parse(raw);
                if (parsed && Array.isArray(parsed.accounts)) {
                  kStoreObj = parsed;
                  break;
                }
              } catch (ignore) {}
            }
          }
          if (!kStoreObj) {
            const idbProdK = await readIdbKey('KakeiFlowBackupDB', 'kv', 'latest_store');
            if (idbProdK && Array.isArray(idbProdK.accounts)) {
              kStoreObj = idbProdK;
            }
          }
          if (kStoreObj) {
            const okIdb = await writeIdbKey('TEST_KakeiFlowBackupDB', 'kv', 'latest_store', kStoreObj);
            const okLs = safeSetLs('TEST_kakeiflow_store_data_permanent', JSON.stringify(kStoreObj));
            if (okIdb || okLs) copiedParts.push('家計簿（口座・履歴）');
          }

          // 3. ペアカレ（IndexedDBへ軽量コピー・写真は起動スプラッシュが本番IDBから直接表示）
          let pStoreObj = await readIdbKey('FutariCalDB', 'keyval', 'futarical_store_v1');
          if (!pStoreObj || !pStoreObj.version) {
            const rawP = localStorage.getItem('futarical_store_v1');
            if (rawP) {
              try {
                const parsedP = JSON.parse(rawP);
                if (parsedP && parsedP.version) pStoreObj = parsedP;
              } catch (ignore) {}
            }
          }
          let pCopied = false;
          if (pStoreObj && typeof pStoreObj === 'object') {
            const lightP = Object.assign({}, pStoreObj);
            if (lightP.metadata && lightP.metadata.welcomeImageConfig) {
              lightP.metadata = Object.assign({}, lightP.metadata, {
                welcomeImageConfig: Object.assign({}, lightP.metadata.welcomeImageConfig, { dataUrl: '', photos: [] })
              });
            }
            const okPIdb = await writeIdbKey('TEST_FutariCalDB', 'keyval', 'TEST_futarical_store_v1', lightP);
            if (okPIdb) pCopied = true;
          }
          [
            'futarical_active_partner_v1',
            'futarical_shared_keyword_v1',
            'futarical_custom_keyword_def_v1'
          ].forEach((k) => {
            const v = localStorage.getItem(k);
            if (v && safeSetLs('TEST_' + k, v)) pCopied = true;
          });
          if (pCopied) copiedParts.push('ペアカレ');

          syncConfigToAllTestApps(cur);
          modal.hidden = true;
          reloadLoadedFrames();
          await refreshHomeDashboard(true);
          showToast(
            copiedParts.length > 0
              ? '✅ 本番からコピー完了: ' + copiedParts.join('・')
              : '⚠️ この端末に本番データが見つかりませんでした'
          );
        } catch (err) {
          showToast('コピーエラー: ' + err.message);
        } finally {
          copyProdBtn.disabled = false;
          copyProdBtn.textContent = origLabel;
        }
      });
    }

    const resetBtn = document.getElementById('hubResetTestDataBtn');
    resetBtn.addEventListener('click', () => {
      if (!resetArmed) {
        resetArmed = true;
        resetBtn.textContent = '⚠️ 本当にテストデータだけ初期化？（本番は無傷）';
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          resetArmed = false;
          resetBtn.textContent = '🗑️ テスト用ローカルデータを初期化';
        }, 4000);
        return;
      }
      resetArmed = false;
      clearTimeout(resetTimer);
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('TEST_')) localStorage.removeItem(k);
      });
      try { indexedDB.deleteDatabase('TEST_KakeiFlowBackupDB'); } catch (ignore) {}
      try { indexedDB.deleteDatabase('TEST_FutariCalDB'); } catch (ignore) {}
      const fresh = loadHubConfig();
      syncConfigToAllTestApps(fresh);
      modal.hidden = true;
      reloadLoadedFrames();
      refreshHomeDashboard(true);
      showToast('テスト用ローカルデータを初期化しました');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
