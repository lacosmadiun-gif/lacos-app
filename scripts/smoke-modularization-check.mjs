import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const mustExist = [
  path.join(root, 'worker', 'modules', 'workflow.js'),
  path.join(root, 'worker', 'modules', 'timeline-handlers.js'),
  path.join(root, 'worker', 'modules', 'order-payment-handler.js'),
  path.join(root, 'worker', 'modules', 'orders-core-handler.js'),
  path.join(root, 'worker', 'modules', 'pembukuan-handler.js'),
  path.join(root, 'worker', 'modules', 'router-compose.js'),
  path.join(root, 'worker', 'modules', 'http.js'),
  path.join(root, 'worker', 'modules', 'trello-workflow.js'),
  path.join(root, 'worker', 'modules', 'contracts.js'),
  path.join(root, 'frontend', 'modules', 'order-workflow.js'),
  path.join(root, 'frontend', 'modules', 'core', 'app-state.js'),
  path.join(root, 'frontend', 'index.html'),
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

  const [
    workerWorkflow,
    frontendWorkflow,
    frontendIndex,
    workerRouter,
    workerContracts,
    frontendAppState,
  ] = await Promise.all([
    fs.readFile(path.join(root, 'worker', 'modules', 'workflow.js'), 'utf8'),
    fs.readFile(path.join(root, 'frontend', 'modules', 'order-workflow.js'), 'utf8'),
    fs.readFile(path.join(root, 'frontend', 'index.html'), 'utf8'),
    fs.readFile(path.join(root, 'worker', 'modules', 'router-compose.js'), 'utf8'),
    fs.readFile(path.join(root, 'worker', 'modules', 'contracts.js'), 'utf8'),
    fs.readFile(path.join(root, 'frontend', 'modules', 'core', 'app-state.js'), 'utf8'),
  ]);

  const workerStatuses = extractStatusesFromWorker(workerWorkflow);
  const frontendStatuses = extractStatusesFromFrontend(frontendWorkflow);
  const missingInFrontend = workerStatuses.filter((s) => !frontendStatuses.includes(s));

  if (missingInFrontend.length) {
    throw new Error(`Workflow drift: missing frontend statuses: ${missingInFrontend.join(', ')}`);
  }

  const requiredIncludes = [
    './modules/order-workflow.js',
    './modules/core/app-state.js',
  ];
  const missingIncludes = requiredIncludes.filter((inc) => !frontendIndex.includes(inc));
  if (missingIncludes.length) {
    throw new Error(`Index missing module includes: ${missingIncludes.join(', ')}`);
  }

  // Check that the remaining frontend helper modules still expose expected browser globals.
  const requiredAdapters = [
    { name: 'AppWorkflow', content: frontendWorkflow },
    { name: 'ORDER_STATUS_META', content: frontendWorkflow },
    { name: 'ORDER_NEXT_MAP', content: frontendWorkflow },
    { name: 'AppState', content: frontendAppState },
    { name: 'createStore', content: frontendAppState },
  ];
  const missingAdapters = requiredAdapters
    .filter(({ name, content }) => !content.includes(name))
    .map(({ name }) => name);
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

