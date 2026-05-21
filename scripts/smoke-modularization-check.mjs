import fs from 'node:fs/promises';

const root = 'd:/Lacos WebApp - Codex';

const mustExist = [
  `${root}/worker/modules/workflow.js`,
  `${root}/worker/modules/timeline-handlers.js`,
  `${root}/worker/modules/order-payment-handler.js`,
  `${root}/worker/modules/orders-core-handler.js`,
  `${root}/worker/modules/pembukuan-handler.js`,
  `${root}/worker/modules/router-compose.js`,
  `${root}/worker/modules/http.js`,
  `${root}/worker/modules/trello-workflow.js`,
  `${root}/worker/modules/contracts.js`,
  `${root}/frontend/modules/core/app-state.js`,
  `${root}/frontend/modules/core/contracts.js`,
  `${root}/frontend/modules/core/api.js`,
  `${root}/frontend/modules/timeline/domain.js`,
  `${root}/frontend/modules/timeline/render.js`,
  `${root}/frontend/modules/orders/modal-domain.js`,
  `${root}/frontend/modules/orders/render.js`,
];

async function assertExists(path) {
  try {
    await fs.access(path);
  } catch {
    throw new Error(`Missing file: ${path}`);
  }
}

function extractStatusesFromWorker(content) {
  const matches = [...content.matchAll(/'([a-z_]+)'/g)];
  return [...new Set(matches.map((m) => m[1]))];
}

function extractStatusesFromFrontend(content) {
  const matches = [...content.matchAll(/^\s*([a-z_]+):\s*\{/gm)];
  return [...new Set(matches.map((m) => m[1]))];
}

async function main() {
  await Promise.all(mustExist.map(assertExists));

  const [workerWorkflow, frontendWorkflow, frontendIndex, workerRouter, workerContracts] = await Promise.all([
    fs.readFile(`${root}/worker/modules/workflow.js`, 'utf8'),
    fs.readFile(`${root}/frontend/modules/order-workflow.js`, 'utf8'),
    fs.readFile(`${root}/frontend/index.html`, 'utf8'),
    fs.readFile(`${root}/worker/modules/router-compose.js`, 'utf8'),
    fs.readFile(`${root}/worker/modules/contracts.js`, 'utf8'),
  ]);

  const workerStatuses = extractStatusesFromWorker(workerWorkflow);
  const frontendStatuses = extractStatusesFromFrontend(frontendWorkflow);
  const missingInFrontend = workerStatuses.filter((s) => !frontendStatuses.includes(s));

  if (missingInFrontend.length) {
    throw new Error(`Workflow drift: missing frontend statuses: ${missingInFrontend.join(', ')}`);
  }

  const requiredIncludes = [
    './modules/core/app-state.js',
    './modules/core/api.js',
    './modules/timeline/domain.js',
    './modules/timeline/render.js',
    './modules/orders/modal-domain.js',
    './modules/orders/render.js',
  ];
  const missingIncludes = requiredIncludes.filter((inc) => !frontendIndex.includes(inc));
  if (missingIncludes.length) {
    throw new Error(`Index missing module includes: ${missingIncludes.join(', ')}`);
  }

  // Check that each module's global is referenced in index.html (either via window.X or requireUiModule('X'))
  const requiredAdapters = ['AppCore', 'AppTimeline', 'AppTimelineRender', 'AppOrders', 'AppOrderRender'];
  const missingAdapters = requiredAdapters.filter((needle) => !frontendIndex.includes(needle));
  if (missingAdapters.length) {
    throw new Error(`Index missing adapter usage: ${missingAdapters.join(', ')}`);
  }

  const contractsNeedle = 'validateDeps';
  if (!workerContracts.includes(contractsNeedle)) {
    throw new Error('Worker contracts helper missing validateDeps');
  }

  const idxTimeline = workerRouter.indexOf("/orders\\/([^/]+)\\/timeline");
  const idxPay = workerRouter.indexOf("/orders\\/([^/]+)\\/payments");
  const idxItems = workerRouter.indexOf("/orders\\/([^/]+)\\/items");
  const idxOrders = workerRouter.indexOf("/orders(?:\\/([^/]+))?$");
  if ([idxTimeline, idxPay, idxItems, idxOrders].some((x) => x < 0)) {
    throw new Error('Route ordering sentinel tokens not found');
  }
  if (!(idxTimeline < idxOrders && idxPay < idxOrders && idxItems < idxOrders)) {
    throw new Error('Route ordering sentinel failed: specific /orders/:id/* must appear before /orders/:id');
  }

  console.log('smoke-modularization-check: OK');
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});

