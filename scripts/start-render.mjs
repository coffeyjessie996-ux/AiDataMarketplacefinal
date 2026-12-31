import { spawn } from 'node:child_process';

const apiPort = Number(process.env.API_PORT || 4000);
const startupTimeoutMs = Math.max(10_000, Number(process.env.API_STARTUP_TIMEOUT_MS || 120_000));
const pollIntervalMs = Math.max(250, Number(process.env.API_STARTUP_POLL_INTERVAL_MS || 2_000));
const healthUrl = `http://127.0.0.1:${apiPort}/api/health`;

let apiProcess;
let webProcess;
let shuttingDown = false;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function terminate(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  process.exitCode = exitCode;

  apiProcess?.kill('SIGTERM');
  webProcess?.kill('SIGTERM');

  const forceKillTimer = setTimeout(() => {
    apiProcess?.kill('SIGKILL');
    webProcess?.kill('SIGKILL');
  }, 10_000);
  forceKillTimer.unref();
}

async function waitForApiReady() {
  const deadline = Date.now() + startupTimeoutMs;
  let lastError = 'health endpoint has not returned a successful response';

  while (Date.now() < deadline) {
    if (shuttingDown || apiProcess.exitCode !== null || apiProcess.signalCode !== null) {
      throw new Error(`API process stopped before becoming healthy (code ${apiProcess.exitCode}, signal ${apiProcess.signalCode}).`);
    }

    try {
      const response = await fetch(healthUrl, {
        signal: AbortSignal.timeout(3_000),
        headers: { accept: 'application/json' },
      });
      if (response.ok) {
        const health = await response.json().catch(() => null);
        if (health?.ok === true) return;
        lastError = `health endpoint returned HTTP ${response.status} without ok=true`;
      } else {
        lastError = `health endpoint returned HTTP ${response.status}`;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }

    await delay(pollIntervalMs);
  }

  throw new Error(`API did not become healthy within ${startupTimeoutMs}ms: ${lastError}`);
}

process.on('SIGINT', () => terminate(130));
process.on('SIGTERM', () => terminate(143));

try {
  console.log(`Starting API before web; waiting for ${healthUrl}`);
  apiProcess = spawn('pnpm', ['--filter', '@ai-data-marketplace/api', 'start'], {
    stdio: 'inherit',
    env: process.env,
  });
  apiProcess.on('error', (error) => {
    console.error('Unable to start API process:', error);
    terminate(1);
  });
  apiProcess.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`API process exited unexpectedly (code ${code}, signal ${signal}).`);
      terminate(code === 0 ? 1 : (code ?? 1));
    }
  });

  await waitForApiReady();
  if (!shuttingDown) {
    console.log('API health check passed; starting Next.js web process.');
    webProcess = spawn('pnpm', ['--filter', '@ai-data-marketplace/web', 'start'], {
      stdio: 'inherit',
      env: process.env,
    });
    webProcess.on('error', (error) => {
      console.error('Unable to start web process:', error);
      terminate(1);
    });
    webProcess.on('exit', (code, signal) => {
      if (!shuttingDown) {
        console.error(`Web process exited (code ${code}, signal ${signal}); stopping API.`);
        terminate(code === 0 ? 1 : (code ?? 1));
      }
    });
  }
} catch (error) {
  console.error('Render startup failed:', error);
  terminate(1);
}
