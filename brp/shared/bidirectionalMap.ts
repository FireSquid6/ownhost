export class BidirectionalMap<K, V> {
  private kToV: Map<K, V> = new Map();
  private vToK: Map<V, Set<K>> = new Map();

  keyExists(k: K): boolean {
    return this.kToV.has(k);
  }

  valueExists(v: V): boolean {
    return this.vToK.has(v);
  }

  getValue(k: K): V | undefined {
    return this.kToV.get(k);
  }

  getKeys(v: V): K[] {
    const keys = this.vToK.get(v);
    return keys ? Array.from(keys) : [];
  }

  set(k: K, v: V) {
    // Remove key from old value's set if it exists
    const oldValue = this.kToV.get(k);
    if (oldValue !== undefined) {
      const oldKeys = this.vToK.get(oldValue);
      if (oldKeys) {
        oldKeys.delete(k);
        if (oldKeys.size === 0) {
          this.vToK.delete(oldValue);
        }
      }
    }

    // Set new key-value mapping
    this.kToV.set(k, v);

    // Add key to value's set
    let keys = this.vToK.get(v);
    if (!keys) {
      keys = new Set();
      this.vToK.set(v, keys);
    }
    keys.add(k);
  }

  delete(k: K) {
    const v = this.kToV.get(k);
    if (v !== undefined) {
      const keys = this.vToK.get(v);
      if (keys) {
        keys.delete(k);
        if (keys.size === 0) {
          this.vToK.delete(v);
        }
      }
    }
    this.kToV.delete(k);
  }
}
