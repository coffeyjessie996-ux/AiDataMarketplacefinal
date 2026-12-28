// Lightweight five-minute poller. It checks queue readiness before starting
// the 15-minute background worker, so idle polls do not launch background jobs.
export default async () => {
  const configuredBaseUrl = process.env.API_BASE_URL || process.env.URL || "";
  const apiBaseUrl = configuredBaseUrl.endsWith("/")
    ? configuredBaseUrl.slice(0, -1)
    : configuredBaseUrl;
  const cronSecret = process.env.CRON_SECRET;
  if (!apiBaseUrl || !cronSecret) {
    throw new Error("Agent work-order scheduler requires API_BASE_URL (or Netlify URL) and CRON_SECRET.");
  }

  const headers = { authorization: `Bearer ${cronSecret}` };
  const readiness = await fetch(`${apiBaseUrl}/api/cron/agents/work-orders/ready`, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(10000),
  });
  if (!readiness.ok) {
    const detail = (await readiness.text()).slice(0, 300);
    throw new Error(`Agent work-order readiness check failed (HTTP ${readiness.status}): ${detail}`);
  }
  const state = await readiness.json();
  if (state.ready !== true) {
    console.log("Agent work-order scheduler found no work to dispatch", {
      capped: state.capped === true,
      skipped: state.skipped === true,
      queued: state.queued === true,
    });
    return;
  }

  const response = await fetch(`${apiBaseUrl}/api/cron/agents/work-orders/process`, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 202) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`Agent work-order background invocation was not accepted (HTTP ${response.status}): ${detail}`);
  }
  console.log("Agent work-order background invocation accepted", {
    status: response.status,
    recoveryRequired: state.recoveryRequired === true,
  });
};

export const config = { schedule: "*/5 * * * *" };
