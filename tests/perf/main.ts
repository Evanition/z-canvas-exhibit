import { InfiniteCanvas, type CanvasStats } from '@z-canvas/sdk';

interface PerfWindow extends Window {
  __Z_CANVAS_PERF__?: {
    ready: boolean;
    error: string | null;
    nodeCountTarget: number;
    statsHistory: CanvasStats[];
    latestStats: CanvasStats | null;
    adapterDescription: string | null;
  };
}

const perfWin = window as PerfWindow;
const NODE_COUNT = 10_000;

perfWin.__Z_CANVAS_PERF__ = {
  ready: false,
  error: null,
  nodeCountTarget: NODE_COUNT,
  statsHistory: [],
  latestStats: null,
  adapterDescription: null,
};

async function run(): Promise<void> {
  const canvas = document.getElementById('perf-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #perf-canvas element');
  }

  const gpu = (navigator as unknown as { gpu?: { requestAdapter?: () => Promise<any> } }).gpu;
  if (gpu && typeof gpu.requestAdapter === 'function') {
    const adapter = await gpu.requestAdapter();
    if (adapter && adapter.info) {
      perfWin.__Z_CANVAS_PERF__!.adapterDescription = `${adapter.info.vendor || ''} ${adapter.info.architecture || ''} ${adapter.info.description || ''}`.trim();
    }
  }

  const engine = await InfiniteCanvas.create({
    canvas,
    nearPlane: 0.5,
    farPlane: 2400,
    background: '#05070d',
  });

  engine.on('stats', (stats) => {
    const state = perfWin.__Z_CANVAS_PERF__!;
    state.latestStats = stats;
    state.statsHistory.push(stats);
    if (state.statsHistory.length > 200) {
      state.statsHistory.shift();
    }
  });

  // Spread 10,000 nodes from Z = 0 down to Z = -9000.
  // With cameraZ = 0 (eyeZ = +600) and farPlane = 2400, nodes deeper than Z = -1800
  // (~80% of nodes) are beyond the far plane and must be culled by cull.wgsl.
  for (let i = 0; i < NODE_COUNT; i++) {
    const col = (i % 25) - 12;
    const row = (Math.floor(i / 25) % 20) - 10;
    const x = col * 85;
    const y = row * 65;
    const z = -i * 0.9;
    const t = i / NODE_COUNT;

    engine.addNode({
      x,
      y,
      z,
      width: 48,
      height: 32,
      cornerRadius: 4,
      borderWidth: 1.5,
      color: [0.15 + 0.7 * (1 - t), 0.45 + 0.4 * Math.sin(i * 0.1), 0.9 - 0.5 * t, 0.92],
      chamberId: Math.floor(i / 1000),
      interactive: i % 10 === 0,
      visible: true,
    });
  }

  // Trigger a gentle flyTo after initial frames so we also exercise camera movement + culling.
  setTimeout(() => {
    engine.flyTo({ x: 0, y: 0, z: -1200 }, { duration: 400 });
  }, 500);

  perfWin.__Z_CANVAS_PERF__!.ready = true;
}

run().catch((err) => {
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  perfWin.__Z_CANVAS_PERF__!.error = message;
  console.error('[perf-harness] Fatal init error:', message);
});
