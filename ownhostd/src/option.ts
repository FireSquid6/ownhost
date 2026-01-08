

export type Fallible<T> = [T, null] | [null, string];
export type AsyncFallible<T> = Promise<Fallible<T>>;


export function ok<T>(s: T): Fallible<T> {
  return [s, null];
}

export function err(e: string): Fallible<any> {
  return [null, e];
}

