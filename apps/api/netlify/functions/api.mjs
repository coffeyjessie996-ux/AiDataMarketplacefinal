// Netlify Functions adapter for the existing Express API.
// Set VERCEL before importing the app so its local-development listener is not started.
process.env.VERCEL = "1";

const [{ default: serverless }, { default: app }] = await Promise.all([
  import("serverless-http"),
  import("../../dist/index.js"),
]);

export const handler = serverless(app);
