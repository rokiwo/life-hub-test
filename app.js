(function () {
  'use strict';

  const HUB_CFG_KEY = 'TEST_life_hub_config_v1';
  const DEFAULT_TEST_GAS_URL = 'https://script.google.com/macros/s/AKfycbwHyGAjVy_1x85y_WChyaYBeE-HNHaqof8jp2tkBZX-py_EjySIpVw25eTEEutVn8ctSQ/exec';
  const DEFAULT_TEST_PASS = 'fridge2026';

  let currentTab = 'receipt';
  let resetArmed = false;
  let resetTimer = null;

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
    localStorage.setItem(HUB_CFG_KEY, JSON.stringify(cfg));

    // 1. レシートテスト版
    localStorage.setItem('TEST_receipt_hub_v1_config', JSON.stringify({
      owner: cfg.owner,
      apiUrl: cfg.gasUrl,
      passcode: cfg.passcode
    }));

    // 2. レシピ帳テスト版
    localStorage.setItem('TEST_oishikattaFridge.settings.v1', JSON.stringify({
      apiUrl: cfg.gasUrl,
      passcode: cfg.passcode
    }));

    // 3. 家計簿テスト版
    let kSettings = {};
    try {
      const raw = localStorage.getItem('TEST_kakeiflow_secure_settings_permanent');
      if (raw) kSettings = JSON.parse(decodeURIComponent(atob(raw)));
    } catch (ignore) {}
    kSettings.receiptHubGasUrl = cfg.gasUrl;
    kSettings.receiptHubPasscode = cfg.passcode;
    kSettings.receiptHubOwner = cfg.owner;
    const enc = btoa(encodeURIComponent(JSON.stringify(kSettings)));
    localStorage.setItem('TEST_kakeiflow_secure_settings_permanent', enc);
    localStorage.setItem('TEST_kakeiflow_secure_settings_v6', enc);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('hubToast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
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
