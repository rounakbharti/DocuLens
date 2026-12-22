const url = new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000');
url.port = String(Number(url.port) + 10);

/** The same app in development mode, in which React reports more problems. */
export const devUrl = url.origin;
