// Lightweight five-minute poller. Actual AI work runs in the background function.
// It sends no job payload and exposes no secrets in logs.
export default async () => {
  const apiBaseUrl = (process.env.API_BASE_URL || process.env.URL || "").replace(/\\/$/, "");
  const cronSecret = process.env.CRON_SECRET;
  if (!apiBaseUrl || !cronSecret) {
    throw new Error("Agent work-order scheduler requires API_BASE_URL (or Netlify URL) and CRON_SECRET.");
  }

  const response = await fetch(`${apiBaseUrl}/api/cron/agents/work-orders/process`, {
    method: "POST",
    headers: { authorization: `Bearer ${cronSecret}` },
    signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 202) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`Agent work-order background invocation was not accepted (HTTP ${response.status}): ${detail}`);
  }
  console.log("Agent work-order background invocation accepted", { status: response.status });
};

export const config = { schedule: "*/5 * * * *" };
