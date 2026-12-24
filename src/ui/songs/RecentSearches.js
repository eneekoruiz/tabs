/** Lo último que se ha buscado, para repetirlo de un toque. */
const KEY = 'agy_recent_searches';
const MAX = 8;

export class RecentSearches {
  constructor(storage = globalThis.localStorage) { this.storage = storage; }

  read() {
    try {
      const list = JSON.parse(this.storage.getItem(KEY));
      return (Array.isArray(list) ? list : []).map(item => (typeof item === 'string' ? { query: item } : item)).filter(item => item?.query).slice(0, MAX);
    } catch { return []; }
  }

  /** Solo cuentan las que dieron con algo. Si se siguió escribiendo la misma, queda la más larga. */
  add(text, total) {
    const query = String(text || '').trim();
    if (query.length < 2 || !total) return;
    const others = this.read().filter(item => !query.toLowerCase().startsWith(item.query.toLowerCase()));
    this.write([{ query, lastUsed: Date.now() }, ...others].slice(0, MAX));
  }

  clear() { this.write([]); }

  write(list) { try { this.storage.setItem(KEY, JSON.stringify(list)); } catch { /* Sin almacenamiento no se recuerdan. */ } }
}
