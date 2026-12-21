/** Where the server reaches the API. Browsers go through /api instead. */
export const apiUrl = () => (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
