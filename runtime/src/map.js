// Go maps. Keys are hashed with Go equality (see hashKey), so struct,
// array and interface keys, NaN keys and nil-map behaviour follow Go rather
// than JS object/Map semantics. A nil map is JS null.
//
// Iteration order: Go randomises it; the PoC iterates in insertion order.
// Programs may not depend on either, but tests comparing against native Go
// must not depend on order.

import { hashKey } from "./iface.js";
import { $R } from "./results.js";
import { plainPanic } from "./panic.js";
import { Kind, zeroSized } from "./types.js";

// A map whose keys are booleans, integers, strings or channels, which JS
// Map compares as Go does (SameValueZero, which only differs from Go
// equality for floats), is direct: entries maps each key to its value.
// Other maps hash keys with hashKey and map the hash to a [key, value]
// entry, which keeps the key itself (a float key's sign, the dynamic
// value of an interface key).
//
// An interface key holding a pointer or a channel, an object, is entered
// under the object itself rather than its hash, which saves serializing
// the key at each access (a sync.Map or a cache keyed by reflect.Type).
// Values of two types can be one object (*T and *U of the same struct,
// converted), so the entry's key is checked to have the key's type; a key
// whose object is taken by a key of another type is entered under its
// hash, and spilled counts those, so that lookups look for hashes only
// when there are some.
export class GoMap {
  entries = new Map();
  spilled = 0;

  constructor(keyType) {
    this.keyType = keyType;
    this.direct = directKey(keyType);
  }
}

function directKey(t) {
  switch (t.kind) {
    case Kind.Bool: case Kind.Int: case Kind.Int8: case Kind.Int16: case Kind.Int32: case Kind.Int64:
    case Kind.Uint: case Kind.Uint8: case Kind.Uint16: case Kind.Uint32: case Kind.Uint64: case Kind.Uintptr:
    case Kind.String: case Kind.Chan:
      return true;
  }
  return false;
}

// objKey is the object an interface key k is entered under, or undefined.
function objKey(m, k) {
  if (m.keyType.kind !== Kind.Interface || k === null) return undefined;
  const x = k, t = x.t;
  if (x.v === null || typeof x.v !== "object") return undefined;
  if (t.kind === Kind.Chan || (t.kind === Kind.Pointer && !zeroSized(t.elem ))) return x.v;
  return undefined;
}

// objEntry is the entry of k under the object o, or undefined.
function objEntry(m, o, k) {
  const e = m.entries.get(o);
  return e !== undefined && (e[0]).t === (k).t ? e : undefined;
}

// makeMap makes a map; the size hint of make(map[K]V, n) is ignored.
export function makeMap(keyType, _hint) {
  return new GoMap(keyType);
}

// mapLit makes a map literal of the keys and values kvs in turn: one array,
// rather than one per pair, for the literal to allocate.
export function mapLit(keyType, kvs) {
  const m = new GoMap(keyType);
  for (let i = 0; i < kvs.length; i += 2) mapSet(m, kvs[i], kvs[i + 1]);
  return m;
}

export function mapGet(m, k, zero) {
  if (m === null) return zero();
  if (m.direct) {
    const v = m.entries.get(k);
    return v !== undefined || m.entries.has(k) ? v : zero();
  }
  const o = objKey(m, k);
  if (o !== undefined) {
    const e = objEntry(m, o, k);
    if (e !== undefined) return e[1];
    if (m.spilled === 0) return zero();
  }
  const e = m.entries.get(hashKey(m.keyType, k));
  return e === undefined ? zero() : e[1];
}

// mapGetV is mapGet for values that are never undefined, with zero the
// zero value itself: a value of a basic type, a pointer, a slice, a map or
// an interface, which the lowering passes as a literal (plainZero).
export function mapGetV(m, k, zero) {
  if (m === null) return zero;
  if (m.direct) {
    const v = m.entries.get(k);
    return v !== undefined ? v : zero;
  }
  const o = objKey(m, k);
  if (o !== undefined) {
    const e = objEntry(m, o, k);
    if (e !== undefined) return e[1];
    if (m.spilled === 0) return zero;
  }
  const e = m.entries.get(hashKey(m.keyType, k));
  return e === undefined ? zero : e[1];
}

// mapLookupV is mapLookup as mapGetV is mapGet.
export function mapLookupV(m, k, zero) {
  if (m === null) return ($R.r1 = false, zero);
  if (m.direct) {
    const v = m.entries.get(k);
    return v !== undefined ? ($R.r1 = true, v) : ($R.r1 = false, zero);
  }
  const o = objKey(m, k);
  if (o !== undefined) {
    const e = objEntry(m, o, k);
    if (e !== undefined) return ($R.r1 = true, e[1]);
    if (m.spilled === 0) return ($R.r1 = false, zero);
  }
  const e = m.entries.get(hashKey(m.keyType, k));
  if (e === undefined) return ($R.r1 = false, zero);
  return ($R.r1 = true, e[1]);
}

// mapLookup is v, ok := m[k]: it returns v and leaves ok in $R.r1.
export function mapLookup(m, k, zero) {
  if (m === null) return ($R.r1 = false, zero());
  if (m.direct) {
    const v = m.entries.get(k);
    if (v !== undefined || m.entries.has(k)) return ($R.r1 = true, v);
    return ($R.r1 = false, zero());
  }
  const o = objKey(m, k);
  if (o !== undefined) {
    const e = objEntry(m, o, k);
    if (e !== undefined) return ($R.r1 = true, e[1]);
    if (m.spilled === 0) return ($R.r1 = false, zero());
  }
  const e = m.entries.get(hashKey(m.keyType, k));
  if (e === undefined) return ($R.r1 = false, zero());
  return ($R.r1 = true, e[1]);
}

export function mapSet(m, k, v) {
  if (m === null) plainPanic("assignment to entry in nil map");
  if (m.direct) {
    m.entries.set(k, v);
    return;
  }
  const o = objKey(m, k);
  if (o !== undefined) {
    const e = m.entries.get(o);
    if (e !== undefined && (e[0]).t === (k).t) {
      e[0] = k;
      e[1] = v;
      return;
    }
    const h = m.spilled === 0 ? undefined : hashKey(m.keyType, k);
    const s = h === undefined ? undefined : m.entries.get(h);
    if (s !== undefined) {
      s[0] = k;
      s[1] = v;
    } else if (e === undefined) {
      m.entries.set(o, [k, v]);
    } else {
      m.spilled++;
      m.entries.set(h ?? hashKey(m.keyType, k), [k, v]);
    }
    return;
  }
  const h = hashKey(m.keyType, k);
  const e = m.entries.get(h);
  if (e !== undefined) {
    // gc stores the new key too (NeedKeyUpdate): m[+0] = v after m[-0]
    // leaves the key +0. For other keys the two are indistinguishable.
    e[0] = k;
    e[1] = v;
  } else m.entries.set(h, [k, v]);
}

export function mapDelete(m, k) {
  if (m === null) return;
  if (m.direct) {
    m.entries.delete(k);
    return;
  }
  const o = objKey(m, k);
  if (o !== undefined) {
    if (objEntry(m, o, k) !== undefined) {
      m.entries.delete(o);
      return;
    }
    if (m.spilled === 0) return;
  }
  m.entries.delete(hashKey(m.keyType, k));
}

export function mapLen(m) {
  return m === null ? 0 : m.entries.size;
}

export function mapClear(m) {
  if (m !== null) {
    m.entries.clear();
    m.spilled = 0;
  }
}

// mapRange iterates over live [key, value] entries; entries deleted during
// iteration are not produced, entries added may or may not be (both allowed
// by the Go spec).
export function mapRange(m) {
  if (m === null) return noEntries.values();
  return m.direct ? m.entries.entries() : m.entries.values();
}

const noEntries = [];
