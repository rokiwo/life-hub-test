import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const userHome = process.env.USERPROFILE || process.env.HOME;

const SRC_RECEIPT = path.join(userHome, '.gemini', 'antigravity', 'scratch', 'receipt-hub');
const SRC_RECIPE = path.join(userHome, '.gemini', 'antigravity', 'scratch', 'oishikatta-recipe-book');
const SRC_KAKEIBO = path.join(userHome, 'OneDrive', 'デスクトップ', 'kakeiflow');
const SRC_PAIRCAL = path.join(userHome, 'OneDrive', 'デスクトップ', 'futari-calendar');

const PROD_RECIPE_GAS_URL = 'https://script.google.com/macros/s/AKfycbyY3xqAnhJdvk9gd8Tf1ZU36cp_764ChF9tW7ZGlg8jK5a6y8-9Ssi4EcfB5UfA_dfBCQ/exec';
const TEST_GAS_URL = 'https://script.google.com/macros/s/AKfycbwHyGAjVy_1x85y_WChyaYBeE-HNHaqof8jp2tkBZX-py_EjySIpVw25eTEEutVn8ctSQ/exec';
const TEST_APP_VERSION = 'v7.2.0';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyText(src, dst, transform) {
  ensureDir(path.dirname(dst));
  let txt = fs.readFileSync(src, 'utf8');
  if (typeof transform === 'function') txt = transform(txt);
  fs.writeFileSync(dst, txt, 'utf8');
}

function copyBin(src, dst) {
  if (!fs.existsSync(src)) return;
  ensureDir(path.dirname(dst));
  fs.copyFileSync(src, dst);
}

function mustReplace(txt, target, replacement, label) {
  if (!txt.includes(target)) {
    throw new Error(`[sync-apps] Transform anchor not found: ${label}`);
  }
  return txt.replace(target, replacement);
}

// 1. Receipt Hub (Unified Plan A 1-screen flow from hub-receipt/)
{
  const srcHubReceipt = path.join(rootDir, 'hub-receipt');
  const out = path.join(rootDir, 'apps', 'receipt');
  ensureDir(out);
  copyText(path.join(srcHubReceipt, 'index.html'), path.join(out, 'index.html'));
  copyText(path.join(SRC_RECEIPT, 'styles.css'), path.join(out, 'styles.css'));
  copyText(path.join(srcHubReceipt, 'hub-theme.css'), path.join(out, 'hub-theme.css'));
  copyText(path.join(srcHubReceipt, 'app.js'), path.join(out, 'app.js'));
  copyBin(path.join(SRC_RECEIPT, 'icon.svg'), path.join(out, 'icon.svg'));
}

// 2. KakeiFlow (TEST isolated + IndexedDB-first persistence to prevent localStorage 5MB QuotaExceededError)
{
  const out = path.join(rootDir, 'apps', 'kakeibo');
  ensureDir(out);
  const isolateCommon = (txt) =>
    txt
      .replaceAll('kakeiflow_store_data_', 'TEST_kakeiflow_store_data_')
      .replaceAll('kakeiflow_secure_settings_', 'TEST_kakeiflow_secure_settings_')
      .replaceAll('kakeiflow_auto_backups_', 'TEST_kakeiflow_auto_backups_')
      .replaceAll('KakeiFlowBackupDB', 'TEST_KakeiFlowBackupDB')
      .replaceAll(PROD_RECIPE_GAS_URL, TEST_GAS_URL);

  copyText(path.join(SRC_KAKEIBO, 'index.html'), path.join(out, 'index.html'), (txt) => {
    let outTxt = isolateCommon(txt);

    // Unified hub handles receipt review in one place (apps/receipt), so remove duplicate split-review script
    outTxt = outTxt.replace(/<script\s+src="\.\/receipt-gas-sync\.js[^"]*"><\/script>/g, '<!-- Unified receipt flow handled by hub -->');

    // 2a. Avoid overwriting TEST_KakeiFlowBackupDB with empty defaults before IDB recovery runs
    outTxt = mustReplace(
      outTxt,
      `    saveStore(store, st);`,
      `    if (rawStore) saveStore(store, st);`,
      'kakeibo loadAndInitializeStore saveStore guard'
    );

    // 2b. Make saveStore persist to IndexedDB FIRST (zero 5MB quota risk) & skip redundant _v6 / auto-backups in test mode
    outTxt = mustReplace(
      outTxt,
      `  function saveStore(store, storage) {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st) return false;
    try {
      const json = JSON.stringify(store);
      st.setItem(STORE_KEY_PRIMARY, json);
      st.setItem(STORE_KEY_LEGACY, json);
      saveAutoBackupSnapshot(store, st);
      mirrorToIndexedDB('latest_store', store);
      return true;
    } catch (e) {
      return false;
    }
  }`,
      `  function saveStore(store, storage) {
    if (typeof window !== 'undefined') window.__TEST_KAKEI_STORE__ = store;
    mirrorToIndexedDB('latest_store', store);
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st) return true;
    try {
      const json = JSON.stringify(store);
      st.setItem(STORE_KEY_PRIMARY, json);
    } catch (e) {
      // localStorage 5MB quota full: IndexedDB mirror is already saved safely
    }
    return true;
  }`,
      'kakeibo saveStore IDB-first'
    );

    // 2c. Keep in-memory reference synced on startup & receipt updates
    outTxt = mustReplace(
      outTxt,
      `    const res = StoreAPI.loadAndInitializeStore(undefined, undefined, { starterMode: starterMode });
    state.store = res.store;`,
      `    const res = StoreAPI.loadAndInitializeStore(undefined, undefined, { starterMode: starterMode });
    state.store = res.store;
    window.__TEST_KAKEI_STORE__ = res.store;`,
      'kakeibo init __TEST_KAKEI_STORE__'
    );

    outTxt = mustReplace(
      outTxt,
      `    window.addEventListener('kakeiflow:store-updated', function () {
      const refreshed = StoreAPI.loadAndInitializeStore();
      state.store = refreshed.store;
      state.settings = StoreAPI.loadSettings();
      render();
      showToast('🧾 レシート明細を反映しました');
    });`,
      `    window.addEventListener('kakeiflow:store-updated', function () {
      if (window.__TEST_KAKEI_STORE__ && Array.isArray(window.__TEST_KAKEI_STORE__.accounts)) {
        state.store = window.__TEST_KAKEI_STORE__;
      } else {
        const refreshed = StoreAPI.loadAndInitializeStore();
        state.store = refreshed.store;
        window.__TEST_KAKEI_STORE__ = state.store;
      }
      state.settings = StoreAPI.loadSettings();
      render();
      showToast('🧾 レシート明細を反映しました');
    });`,
      'kakeibo store-updated listener'
    );

    // 2d. Auto-recover silently from TEST_KakeiFlowBackupDB (no window.confirm, works even with 0 transactions)
    outTxt = mustReplace(
      outTxt,
      `    if (!starterMode && !res.hadExistingData && typeof StoreAPI.tryRecoverFromIndexedDB === 'function') {
      StoreAPI.tryRecoverFromIndexedDB().then(function (idbStore) {
        if (idbStore && Array.isArray(idbStore.accounts) && (idbStore.transactions || []).length > 0) {
          if (window.confirm('端末内の自動バックアップ（IndexedDB）から前回の家計簿データが見つかりました。復元しますか？')) {
            const recovered = StoreAPI.normalizeImportedStore(idbStore, CardBilling.todayYMD());
            commitStore(recovered, '🛡️ 自動バックアップからデータを復元しました');
          }
        }
      }).catch(function () {});
    }`,
      `    if (!starterMode && !res.hadExistingData && typeof StoreAPI.tryRecoverFromIndexedDB === 'function') {
      StoreAPI.tryRecoverFromIndexedDB().then(function (idbStore) {
        if (idbStore && Array.isArray(idbStore.accounts) && idbStore.accounts.length > 0) {
          const recovered = StoreAPI.normalizeImportedStore(idbStore, CardBilling.todayYMD());
          window.__TEST_KAKEI_STORE__ = recovered;
          commitStore(recovered, '✅ テスト用家計簿データ（IndexedDB）を読み込みました');
        }
      }).catch(function () {});
    }`,
      'kakeibo silent IDB recovery'
    );

    return outTxt;
  });

  copyText(path.join(SRC_KAKEIBO, 'receipt-gas-sync.js'), path.join(out, 'receipt-gas-sync.js'), (txt) => {
    let outTxt = isolateCommon(txt);

    outTxt = mustReplace(
      outTxt,
      `  function saveKakeiSettings(patch) {
    const cur = getKakeiSettings();
    const next = Object.assign({}, cur, patch);
    const encoded = btoa(encodeURIComponent(JSON.stringify(next)));
    localStorage.setItem('TEST_kakeiflow_secure_settings_permanent', encoded);
    localStorage.setItem('TEST_kakeiflow_secure_settings_v6', encoded);
    return next;
  }

  function getKakeiStore() {
    for (const k of STORE_KEYS) {
      const raw = localStorage.getItem(k);
      if (raw) {
        try { return JSON.parse(raw); } catch (e) {}
      }
    }
    return null;
  }

  function saveKakeiStore(store) {
    const raw = JSON.stringify(store);
    localStorage.setItem('TEST_kakeiflow_store_data_permanent', raw);
    localStorage.setItem('TEST_kakeiflow_store_data_v6', raw);
  }`,
      `  function saveKakeiSettings(patch) {
    const cur = getKakeiSettings();
    const next = Object.assign({}, cur, patch);
    const encoded = btoa(encodeURIComponent(JSON.stringify(next)));
    try { localStorage.setItem('TEST_kakeiflow_secure_settings_permanent', encoded); } catch (e) {}
    return next;
  }

  function getKakeiStore() {
    if (window.__TEST_KAKEI_STORE__ && Array.isArray(window.__TEST_KAKEI_STORE__.accounts)) {
      return window.__TEST_KAKEI_STORE__;
    }
    for (const k of STORE_KEYS) {
      const raw = localStorage.getItem(k);
      if (raw) {
        try { return JSON.parse(raw); } catch (e) {}
      }
    }
    return null;
  }

  function saveKakeiStore(store) {
    window.__TEST_KAKEI_STORE__ = store;
    if (window.KFStore && typeof window.KFStore.saveStore === 'function') {
      window.KFStore.saveStore(store);
      return;
    }
    try {
      localStorage.setItem('TEST_kakeiflow_store_data_permanent', JSON.stringify(store));
    } catch (e) {}
  }`,
      'kakeibo receipt-gas-sync IDB-safe store'
    );

    return outTxt;
  });

  copyBin(path.join(SRC_KAKEIBO, 'icon-192.png'), path.join(out, 'icon-192.png'));
}

// 3. Recipe Book (TEST isolated)
{
  const out = path.join(rootDir, 'apps', 'recipe');
  ensureDir(out);
  const isolateRecipe = (txt) =>
    txt
      .replaceAll('oishikattaFridge.settings.v1', 'TEST_oishikattaFridge.settings.v1')
      .replaceAll('oishikattaFridge.cache.v1', 'TEST_oishikattaFridge.cache.v1')
      .replaceAll(PROD_RECIPE_GAS_URL, TEST_GAS_URL);

  copyText(path.join(SRC_RECIPE, 'index.html'), path.join(out, 'index.html'), (txt) =>
    txt
      .replace(/navigator\.serviceWorker\.register\([^)]*\)/g, 'Promise.resolve({ update: () => Promise.resolve() })')
      .replace(/<script\s+src="\.\/receipt-review\.js[^"]*"><\/script>/g, '<!-- Unified receipt flow handled by hub -->')
  );
  copyText(path.join(SRC_RECIPE, 'styles.css'), path.join(out, 'styles.css'));
  copyText(path.join(SRC_RECIPE, 'app.js'), path.join(out, 'app.js'), isolateRecipe);
  copyText(path.join(SRC_RECIPE, 'receipt-review.js'), path.join(out, 'receipt-review.js'), isolateRecipe);
  copyBin(path.join(SRC_RECIPE, 'icon.svg'), path.join(out, 'icon.svg'));
}

// 4. PairCal (TEST isolated + block production Gist writes)
{
  const out = path.join(rootDir, 'apps', 'paircal');
  ensureDir(out);
  const gistSafetyGuard = `<script>
(function(){
  var origFetch = window.fetch;
  window.fetch = function(input, init){
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('api.github.com/gists') !== -1) {
      return Promise.reject(new Error('テスト環境のため本番Gist同期をブロックしました'));
    }
    return origFetch.apply(this, arguments);
  };
})();
</script>`;
  copyText(path.join(SRC_PAIRCAL, 'index.html'), path.join(out, 'index.html'), (txt) =>
    txt
      .replaceAll('FutariCalDB', 'TEST_FutariCalDB')
      .replaceAll('futarical_', 'TEST_futarical_')
      .replaceAll('paircal_', 'TEST_paircal_')
      .replace('<head>', '<head>\n' + gistSafetyGuard)
  );
  copyBin(path.join(SRC_PAIRCAL, 'icon-192.png'), path.join(out, 'icon-192.png'));
}

// 5. Test GAS bundle (isolated spreadsheet name & task list name, preserves cloneProdSheetsToTest)
{
  const gasOut = path.join(rootDir, 'gas-test', 'Code.gs');
  const cloneActionSnippet = `
  // 13. 【テスト環境専用】本番スプレッドシート（読取専用）から食材マスタ・冷蔵庫在庫・レシピ拡張をテストDBへ複製
  if (action === 'cloneProdSheetsToTest') {
    const res = cloneProdSheetsToTest_(body.prodSpreadsheetId || '15TAZLdoeZhz1nVBziJfqAuNvrqr2KOMcRbnhrkODLsg');
    return {
      status: 'ok',
      version: APP_VERSION,
      result: res
    };
  }

  throw new Error('未対応の POST action です: ' + action);`;

  const cloneHelperSnippet = `

/**
 * 【テスト環境専用・本番読取専用】本番スプレッドシートの食材マスタ・冷蔵庫在庫・レシピ拡張をテスト用DBへ安全に複製する
 */
function cloneProdSheetsToTest_(prodId) {
  const srcId = String(prodId || '15TAZLdoeZhz1nVBziJfqAuNvrqr2KOMcRbnhrkODLsg').trim();
  const testSs = getOrCreateSpreadsheet_();
  if (testSs.getId() === srcId) {
    throw new Error('安全ガード：テスト先と本番スプレッドシートが同一のため中止しました。');
  }
  const prodSs = SpreadsheetApp.openById(srcId);
  ensureMasterAndInventoryInitialized_(testSs);
  ensureRecipeExtSheet_(testSs);

  const targets = [SHEET_NAMES.MASTER, SHEET_NAMES.INVENTORY, SHEET_NAMES.RECIPE_EXT];
  const counts = {};

  targets.forEach(function (sheetName) {
    const srcSheet = prodSs.getSheetByName(sheetName);
    const dstSheet = testSs.getSheetByName(sheetName);
    if (!srcSheet || !dstSheet) {
      counts[sheetName] = 0;
      return;
    }
    const lastRow = srcSheet.getLastRow();
    const lastCol = srcSheet.getLastColumn();
    if (dstSheet.getLastRow() > 1) {
      dstSheet.deleteRows(2, dstSheet.getLastRow() - 1);
    }
    if (lastRow >= 2 && lastCol >= 1) {
      const vals = srcSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
      dstSheet.getRange(2, 1, vals.length, lastCol).setValues(vals);
      counts[sheetName] = vals.length;
    } else {
      counts[sheetName] = 0;
    }
  });

  SpreadsheetApp.flush();
  invalidateRequestMasterCache_();
  return { copied: counts, testSpreadsheetName: testSs.getName() };
}
`;

  copyText(path.join(SRC_RECIPE, 'gas', 'Code.gs'), gasOut, (txt) => {
    let outTxt = txt
      .replace(/const APP_VERSION = '[^']+';/, `const APP_VERSION = '${TEST_APP_VERSION}';`)
      .replace("const DEFAULT_SPREADSHEET_ID = '15TAZLdoeZhz1nVBziJfqAuNvrqr2KOMcRbnhrkODLsg';", "const DEFAULT_SPREADSHEET_ID = '';")
      .replace("const DEFAULT_SPREADSHEET_NAME = '冷蔵庫管理_共通DB';", "const DEFAULT_SPREADSHEET_NAME = '【テスト】冷蔵庫管理_共通DB';")
      .replace("const DEFAULT_TASK_LIST_TITLE = '買い物リスト';", "const DEFAULT_TASK_LIST_TITLE = '【テスト】買い物リスト';");

    outTxt = mustReplace(
      outTxt,
      `  throw new Error('未対応の POST action です: ' + action);`,
      cloneActionSnippet,
      'gas-test cloneProdSheetsToTest action'
    );
    return outTxt + cloneHelperSnippet;
  });
}

console.log(`Synced and fully isolated all 4 apps + test GAS (${TEST_APP_VERSION}) into life-hub-test!`);
