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

// 1. Receipt Hub (TEST isolated)
{
  const out = path.join(rootDir, 'apps', 'receipt');
  ensureDir(out);
  copyText(path.join(SRC_RECEIPT, 'index.html'), path.join(out, 'index.html'));
  copyText(path.join(SRC_RECEIPT, 'styles.css'), path.join(out, 'styles.css'));
  copyText(path.join(SRC_RECEIPT, 'app.js'), path.join(out, 'app.js'), (txt) =>
    txt
      .replaceAll('receipt_hub_v1_config', 'TEST_receipt_hub_v1_config')
      .replaceAll(PROD_RECIPE_GAS_URL, TEST_GAS_URL)
      .replace("navigator.serviceWorker.register('./sw.js')", 'Promise.resolve()')
  );
  copyBin(path.join(SRC_RECEIPT, 'icon.svg'), path.join(out, 'icon.svg'));
}

// 2. KakeiFlow (TEST isolated)
{
  const out = path.join(rootDir, 'apps', 'kakeibo');
  ensureDir(out);
  const isolateKakeibo = (txt) =>
    txt
      .replaceAll('kakeiflow_store_data_', 'TEST_kakeiflow_store_data_')
      .replaceAll('kakeiflow_secure_settings_', 'TEST_kakeiflow_secure_settings_')
      .replaceAll('kakeiflow_auto_backups_', 'TEST_kakeiflow_auto_backups_')
      .replaceAll('KakeiFlowBackupDB', 'TEST_KakeiFlowBackupDB')
      .replaceAll(PROD_RECIPE_GAS_URL, TEST_GAS_URL);

  copyText(path.join(SRC_KAKEIBO, 'index.html'), path.join(out, 'index.html'), isolateKakeibo);
  copyText(path.join(SRC_KAKEIBO, 'receipt-gas-sync.js'), path.join(out, 'receipt-gas-sync.js'), isolateKakeibo);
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
    txt.replace(/navigator\.serviceWorker\.register\([^)]*\)/g, 'Promise.resolve({ update: () => Promise.resolve() })')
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

// 5. Test GAS bundle (isolated spreadsheet name & task list name, never touches prod sheet ID)
{
  const gasOut = path.join(rootDir, 'gas-test', 'Code.gs');
  copyText(path.join(SRC_RECIPE, 'gas', 'Code.gs'), gasOut, (txt) =>
    txt
      .replace("const DEFAULT_SPREADSHEET_ID = '15TAZLdoeZhz1nVBziJfqAuNvrqr2KOMcRbnhrkODLsg';", "const DEFAULT_SPREADSHEET_ID = '';")
      .replace("const DEFAULT_SPREADSHEET_NAME = '冷蔵庫管理_共通DB';", "const DEFAULT_SPREADSHEET_NAME = '【テスト】冷蔵庫管理_共通DB';")
      .replace("const DEFAULT_TASK_LIST_TITLE = '買い物リスト';", "const DEFAULT_TASK_LIST_TITLE = '【テスト】買い物リスト';")
  );
}

console.log('Synced and fully isolated all 4 apps + test GAS into life-hub-test!');
