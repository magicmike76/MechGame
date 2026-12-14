/**
 * Deltas between two snapshots of plain data (objects, arrays, numbers, strings, booleans, null).
 * A patch lists the fields that changed: `key: value` replaces a value, `~key: patch` patches a
 * nested object, and `$d: [keys]` deletes fields. Arrays are replaced whole when they change.
 */
export type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain };
export type Patch = { [key: string]: Plain | Patch };

const isObject = (v: unknown): v is Record<string, Plain> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function deepEqual(a: Plain | undefined, b: Plain | undefined): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!(k in b) || !deepEqual(a[k], b[k])) return false;
  return true;
}

/** What changed from `prev` to `next` (null when nothing did). */
export function diff(prev: Record<string, Plain>, next: Record<string, Plain>): Patch | null {
  const patch: Patch = {};
  let any = false;
  for (const k in next) {
    const a = prev[k];
    const b = next[k];
    if (a === b) continue;
    if (isObject(a) && isObject(b)) {
      const sub = diff(a, b);
      if (sub) {
        patch[`~${k}`] = sub;
        any = true;
      }
    } else if (!deepEqual(a, b)) {
      patch[k] = b;
      any = true;
    }
  }
  const gone = Object.keys(prev).filter((k) => !(k in next));
  if (gone.length > 0) {
    patch.$d = gone;
    any = true;
  }
  return any ? patch : null;
}

/** Applies a patch made by diff() to `target`, in place. Values are copied, so the patch can be reused. */
export function applyPatch(target: Record<string, Plain>, patch: Patch): void {
  for (const k in patch) {
    if (k === '$d') {
      for (const g of patch.$d as string[]) delete target[g];
    } else if (k.charCodeAt(0) === 126 /* ~ */) {
      const key = k.slice(1);
      if (!isObject(target[key])) target[key] = {};
      applyPatch(target[key] as Record<string, Plain>, patch[k] as Patch);
    } else target[k] = clonePlain(patch[k] as Plain);
  }
}

export function clonePlain<T extends Plain>(v: T): T {
  if (typeof v !== 'object' || v === null) return v;
  if (Array.isArray(v)) return v.map((x) => clonePlain(x)) as T;
  const out: Record<string, Plain> = {};
  for (const k in v) out[k] = clonePlain((v as Record<string, Plain>)[k]);
  return out as T;
}
