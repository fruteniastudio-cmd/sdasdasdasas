export class KeyedLock {
  #tails = new Map();
  async run(key, task) {
    const previous = this.#tails.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    this.#tails.set(key, gate);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.#tails.get(key) === gate) this.#tails.delete(key);
    }
  }
  get size() {
    return this.#tails.size;
  }
}

export class RateLimiter {
  #entries = new Map();
  take(key, interval, now = Date.now()) {
    if (this.#entries.size >= 10000) this.sweep(now);
    if ((this.#entries.get(key) || 0) > now || this.#entries.size >= 10000) return false;
    this.#entries.set(key, now + interval);
    return true;
  }
  sweep(now = Date.now()) {
    for (const [key, expiry] of this.#entries) if (expiry <= now) this.#entries.delete(key);
  }
}
