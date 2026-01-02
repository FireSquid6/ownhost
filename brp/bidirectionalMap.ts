
export class BidirectionalMap<K, V> {
  private kToV: Map<K, V> = new Map();
  private vToK: Map<V, K> = new Map();


  keyExists(k: K): boolean {
    return this.kToV.has(k);
  }

  valueExists(v: V): boolean {
    return this.vToK.has(v);
  }

  getValue(k: K): V | undefined {
    return this.kToV.get(k);
  }

  getKey(v: V): K | undefined {
    return this.vToK.get(v);
  }

  set(k: K, v: V) {
    this.kToV.set(k, v);
    this.vToK.set(v, k);
  }

  delete(k: K) {
    const v = this.kToV.get(k);
    if (v) {
      this.vToK.delete(v);
    }
    this.kToV.delete(k);
  }
}
