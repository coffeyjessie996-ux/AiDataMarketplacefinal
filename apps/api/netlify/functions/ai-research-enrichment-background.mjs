// Run the sequential AI enrichment batch in a Netlify Background Function.
// Netlify returns 202 to the scheduler immediately; the work continues for up to 15 minutes.
process.env.VERCEL = "1";

export default async (request) => {
  const [{ default: serverless }, { default: app }] = await Promise.all([
    import("serverless-http"),
    import("../../dist/index.js"),
  ]);
  const invokeExpress = serverless(app);
  const url = new URL(request.url);
  const body = await request.text();
  const event = {
    httpMethod: request.method,
    path: "/api/cron/ai/research-enrichment",
    headers: Object.fromEntries(request.headers.entries()),
    body: body || null,
    isBase64Encoded: false,
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
    multiValueQueryStringParameters: {},
  };

  const result = await invokeExpress(event, {});
  let payload = null;
  try {
    payload = result.body ? JSON.parse(result.body) : null;
  } catch {
    // The API's status and short response are still logged below.
  }

  if (result.statusCode < 200 || result.statusCode >= 300 || payload?.ok === false) {
    console.error("AI research background job completed with a failure response", {
      statusCode: result.statusCode,
      response: typeof result.body === "string" ? result.body.slice(0, 500) : "",
    });
  } else {
    console.log("AI research background job completed", {
      processed: payload?.processed ?? null,
      analyzed: payload?.analyzed ?? null,
      failed: payload?.failed ?? null,
    });
  }
};

export const config = {
  background: true,
  path: "/api/cron/ai/research-enrichment",
  method: "POST",
};
