// Run one approved agent work order in Netlify's 15-minute background runtime.
// The scheduler receives 202 immediately; the Express route retains its existing
// CRON_SECRET check, daily cap, atomic claims, retry handling, and human-review gate.
process.env.VERCEL = "1";

export default async (request) => {
  const [{ default: serverless }, { default: app }] = await Promise.all([
    import("serverless-http"),
    import("../../dist/index.js"),
  ]);
  const invokeExpress = serverless(app);
  const url = new URL(request.url);
  const event = {
    httpMethod: "GET",
    path: "/api/cron/agents/work-orders/process",
    headers: Object.fromEntries(request.headers.entries()),
    body: null,
    isBase64Encoded: false,
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
    multiValueQueryStringParameters: {},
  };

  const result = await invokeExpress(event, {});
  if (result.statusCode < 200 || result.statusCode >= 300) {
    console.error("Agent work-order background execution failed", {
      statusCode: result.statusCode,
      response: typeof result.body === "string" ? result.body.slice(0, 500) : "",
    });
    throw new Error(`Agent work-order route returned HTTP ${result.statusCode}.`);
  }

  let payload = null;
  try { payload = result.body ? JSON.parse(result.body) : null; } catch { /* Keep logs bounded. */ }
  console.log("Agent work-order background execution finished", {
    processed: payload?.processed ?? false,
    idle: payload?.idle ?? false,
    capped: payload?.capped ?? false,
    skipped: payload?.skipped ?? false,
    status: result.statusCode,
  });
};

export const config = {
  background: true,
  path: "/api/cron/agents/work-orders/process",
  method: "POST",
};
