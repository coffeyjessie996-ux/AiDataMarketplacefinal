// Netlify Functions adapter for the existing Express API.
// Load the CommonJS-compiled Express app lazily; this avoids top-level await in Netlify's CJS bundle.
process.env.VERCEL = "1";

let appHandler;
export const handler = async (event, context) => {
  if (!appHandler) {
    const [{ default: serverless }, { default: app }] = await Promise.all([
      import("serverless-http"),
      import("../../dist/index.js"),
    ]);
    appHandler = serverless(app);
  }
  return appHandler(event, context);
};
