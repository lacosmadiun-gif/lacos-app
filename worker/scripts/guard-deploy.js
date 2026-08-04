const { execSync } = require('child_process');

const PRODUCTION_BRANCH = 'main';

function currentBranch() {
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', { cwd: __dirname, encoding: 'utf8' }).trim();
  } catch (e) {
    console.error('[deploy-guard] Gagal deteksi branch git:', e.message);
    process.exit(1);
  }
}

const branch = currentBranch();

if (branch !== PRODUCTION_BRANCH && !process.env.ALLOW_NON_MAIN_DEPLOY) {
  console.error(`\n[deploy-guard] BLOCKED — branch aktif "${branch}", bukan "${PRODUCTION_BRANCH}".`);
  console.error('[deploy-guard] "wrangler deploy" akan langsung publish ke production worker, terlepas dari branch git.');
  console.error('[deploy-guard] Merge/checkout ke "main" dulu sebelum deploy.');
  console.error('[deploy-guard] Emergency override (jarang perlu): set ALLOW_NON_MAIN_DEPLOY=1\n');
  process.exit(1);
}

if (branch !== PRODUCTION_BRANCH) {
  console.warn(`[deploy-guard] WARNING — deploy dari branch "${branch}" via ALLOW_NON_MAIN_DEPLOY override.\n`);
}
