// Loads public/js/anm-client.js in Node, with its own cookies, as one browser visitor.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../public/js/anm-client.js', import.meta.url), 'utf8');

export function createClient(base) {
  const jar = new Map();
  const origin = new URL(base).origin;
  const doc = { get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); } };
  const browserFetch = async (path, init = {}) => {
    const headers = new Headers(init.headers || {});
    if (jar.size) headers.set('Cookie', doc.cookie);
    const res = await fetch(new URL(path, origin), { ...init, headers, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (/expires=Thu, 01 Jan 1970|Max-Age=0/i.test(c) || value === '') jar.delete(name); else jar.set(name, value);
    }
    return res;
  };
  const window = {
    document: doc,
    location: { origin, pathname: '/', search: '', hash: '' },
    history: { replaceState() {} },
    fetch: browserFetch, FormData, Blob, URLSearchParams, Headers, console, Promise, JSON, Object, Error, RegExp,
    encodeURIComponent, decodeURIComponent,
  };
  window.window = window;
  vm.runInNewContext(source, window);
  return window.ANM_DB;
}
