// Loaded into the server with node --import. See fake-telegram.mjs.
const real = globalThis.fetch;
const TELEGRAM = 'https://api.telegram.org';
globalThis.fetch = (url, options) => real(typeof url === 'string' && url.startsWith(TELEGRAM) ? process.env.FAKE_TELEGRAM_URL + url.slice(TELEGRAM.length) : url, options);
