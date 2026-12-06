/**
 * In-memory stand-in for the node-redis v4 client that RedisStorage reads
 * from global.__MOONTV_REDIS_CLIENT__. Implements only the commands it uses.
 */
export class FakeRedis {
  strings = new Map<string, string>();
  lists = new Map<string, string[]>();

  private globToRegex(pattern: string): RegExp {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    return new RegExp('^' + escaped.replace(/\*/g, '.*') + '$');
  }

  async get(k: string) {
    return this.strings.get(k) ?? null;
  }
  async set(k: string, v: string) {
    this.strings.set(k, v);
    return 'OK';
  }
  async del(k: string) {
    const had = this.strings.delete(k) || this.lists.delete(k);
    return had ? 1 : 0;
  }
  async exists(k: string) {
    return this.strings.has(k) || this.lists.has(k) ? 1 : 0;
  }
  async keys(pattern: string) {
    const re = this.globToRegex(pattern);
    return [...this.strings.keys(), ...this.lists.keys()].filter((k) =>
      re.test(k)
    );
  }
  async mGet(keys: string[]) {
    return keys.map((k) => this.strings.get(k) ?? null);
  }
  async lRange(k: string, start: number, stop: number) {
    const l = this.lists.get(k) ?? [];
    return l.slice(start, stop === -1 ? undefined : stop + 1);
  }
  async lRem(k: string, _count: number, v: string) {
    const l = this.lists.get(k) ?? [];
    const next = l.filter((x) => x !== v);
    this.lists.set(k, next);
    return l.length - next.length;
  }
  async lPush(k: string, v: string) {
    const l = this.lists.get(k) ?? [];
    l.unshift(v);
    this.lists.set(k, l);
    return l.length;
  }
  async lTrim(k: string, start: number, stop: number) {
    const l = this.lists.get(k) ?? [];
    this.lists.set(k, l.slice(start, stop + 1));
    return 'OK';
  }
}
