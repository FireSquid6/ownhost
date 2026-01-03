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

  // Remove a specific value from the array associated with key k
  remove(k: K, v: V): boolean {
    const arr = this.map.get(k);
    if (!arr) return false;

    const index = arr.indexOf(v);
    if (index === -1) return false;

    arr.splice(index, 1);
    if (arr.length === 0) {
      this.map.delete(k);
    }
    return true;
  }

  // Delete all values for a key
  delete(k: K): boolean {
    return this.map.delete(k);
  }
}
