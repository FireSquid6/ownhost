export class Arraymap<K, V> {
  private map: Map<K, V[]> = new Map();

  get(k: K): V[] {
    return this.map.get(k) || [];
  }

  overwrite(k: K, v: V[]) {
    this.map.set(k, v);
  }

  // this should always work, if V does not exist yet,
  // make a new one with just v in it
  push(k: K, v: V) {
    const arr = this.map.get(k);
    if (arr) {
      arr.push(v);
    } else {
      this.map.set(k, [v]);
    }
  }

  // return 0 if it doesn't exist yet
  length(k: K): number {
    const arr = this.map.get(k);
    return arr ? arr.length : 0;
  }
}
