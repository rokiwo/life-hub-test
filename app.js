(function () {
  'use strict';

  const HUB_CFG_KEY = 'TEST_life_hub_config_v1';
  const DEFAULT_TEST_GAS_URL = 'https://script.google.com/macros/s/AKfycbwHyGAjVy_1x85y_WChyaYBeE-HNHaqof8jp2tkBZX-py_EjySIpVw25eTEEutVn8ctSQ/exec';
  const DEFAULT_TEST_PASS = 'fridge2026';

  let currentTab = 'receipt';
  let resetArmed = false;
  let resetTimer = null;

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

  /**
   * テスト共通設定を、内包する3アプリ（レシート・家計簿・レシピ）のテスト用localStorageへ一括同期
   */
  function syncConfigToAllTestApps(cfg) {
    safeSetLs(HUB_CFG_KEY, JSON.stringify(cfg));

    // 1. レシートテスト版
    safeSetLs('TEST_receipt_hub_v1_config', JSON.stringify({
      owner: cfg.owner,
      apiUrl: cfg.gasUrl,
      passcode: cfg.passcode
    }));

    // 2. レシピ帳テスト版
    safeSetLs('TEST_oishikattaFridge.settings.v1', JSON.stringify({
      apiUrl: cfg.gasUrl,
      passcode: cfg.passcode
    }));

    // 3. 家計簿テスト版（設定はpermanentのみ保存して容量節約）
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
    toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
  }

  function updateHeaderLabel(cfg) {
    const el = document.getElementById('hubUserLabel');
    if (el) el.textContent = cfg.owner === 'saya' ? '👤 さや' : '👤 ゆうと';
  }

  function switchTab(tabKey) {
    currentTab = tabKey;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabKey);
    });
    document.querySelectorAll('.app-frame').forEach((fr) => {
      const isTarget = fr.id === 'frame-' + tabKey;
      if (isTarget && !fr.getAttribute('src') && fr.dataset.src) {
        fr.setAttribute('src', fr.dataset.src);
      }
      fr.classList.toggle('active', isTarget);
    });
  }

  function reloadLoadedFrames() {
    document.querySelectorAll('.app-frame').forEach((fr) => {
      if (fr.getAttribute('src')) {
        try { fr.contentWindow.location.reload(); } catch (ignore) {
          fr.setAttribute('src', fr.getAttribute('src'));
        }
      }
    });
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
      if (currentTab !== 'receipt') {
        switchTab('receipt');
        history.pushState({ hubGuard: 'stay' }, '');
        return;
      }
      history.pushState({ hubGuard: 'stay' }, '');
      showToast('誤終了防止のため戻るボタンを無効にしています');
    });
  }

  function init() {
    setupBackGuard();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const cfg = loadHubConfig();
    syncConfigToAllTestApps(cfg);
    updateHeaderLabel(cfg);

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('hubReloadTabBtn').addEventListener('click', () => {
      const fr = document.getElementById('frame-' + currentTab);
      if (fr && fr.getAttribute('src')) {
        try { fr.contentWindow.location.reload(); } catch (ignore) {}
        showToast('現在のタブを再読込しました');
      }
    });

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
      updateHeaderLabel(next);
      modal.hidden = true;
      reloadLoadedFrames();
      showToast('テスト設定を全タブへ反映しました');
    });

    const copyProdBtn = document.getElementById('hubCopyProdDataBtn');
    if (copyProdBtn) {
      copyProdBtn.addEventListener('click', async () => {
        copyProdBtn.disabled = true;
        const origLabel = copyProdBtn.textContent;
        copyProdBtn.textContent = '⏳ 本番データを安全にコピー中...';
        try {
          const copiedParts = [];

          // 0. まず過去の大きなテスト用localStorageを掃除して空き容量を確保（本番キーは一切触らない）
          clearBulkyTestLocalStorage();

          // 1. 本番スプレッドシート（食材マスタ・冷蔵庫在庫・レシピ拡張）→ テストDBへ複製（写真はドライブ直読なので不要）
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

          // 2. 家計簿（KakeiFlow）→ 大容量の IndexedDB (TEST_KakeiFlowBackupDB) へ直接コピー（5MB制限エラーゼロ！）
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

          // 3. ペアカレ → IndexedDB (TEST_FutariCalDB / TEST_futarical_store_v1) へ直接コピー（写真は除外して軽量化）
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
          showToast(
            copiedParts.length > 0
              ? '✅ 本番からコピー完了: ' + copiedParts.join('・')
              : '⚠️ この端末に本番データが見つかりませんでした（先に本番アプリを開いた端末で実行してください）'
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
      showToast('テスト用ローカルデータを初期化しました');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
