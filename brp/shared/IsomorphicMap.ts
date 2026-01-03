export class IsomorphicMap<K, V> {
  private kToV: Map<K, V> = new Map();
  private vToK: Map<V, K> = new Map();

  hasKey(k: K): boolean {
    return this.kToV.has(k);
  }

  hasValue(v: V): boolean {
    return this.vToK.has(v);
  }

  getValue(k: K): V | undefined {
    return this.kToV.get(k);
  }

  getKey(v: V): K | undefined {
    return this.vToK.get(v);
  }

  set(k: K, v: V): void {
    // Remove any existing mappings for this key
    const existingValue = this.kToV.get(k);
    if (existingValue !== undefined) {
      this.vToK.delete(existingValue);
    }

    // Remove any existing mappings for this value
    const existingKey = this.vToK.get(v);
    if (existingKey !== undefined) {
      this.kToV.delete(existingKey);
    }

    // Set the new 1-1 mapping
    this.kToV.set(k, v);
    this.vToK.set(v, k);
  }

  deleteByKey(k: K): boolean {
    const v = this.kToV.get(k);
    if (v === undefined) {
      return false;
    }

    this.kToV.delete(k);
    this.vToK.delete(v);
    return true;
  }

  deleteByValue(v: V): boolean {
    const k = this.vToK.get(v);
    if (k === undefined) {
      return false;
    }

    this.vToK.delete(v);
    this.kToV.delete(k);
    return true;
  }

  get size(): number {
    return this.kToV.size;
  }

  clear(): void {
    this.kToV.clear();
    this.vToK.clear();
  }
}
