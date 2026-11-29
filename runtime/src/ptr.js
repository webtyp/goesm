// Pointers.
//
// Representation (chosen by the lowering from the pointee's static type):
//   *Struct, *Array  -> the struct object / JS array itself. Struct and array
//                       values are mutable JS objects that are copied on Go
//                       value copies, so the object identity *is* the address.
//   anything else    -> an object with a `v` accessor: a Cell for variables
//                       whose address is taken, or a FieldPtr / IndexPtr for
//                       &s.f / &a[i]. `*p` is `p.v`, `*p = x` is `p.v = x`.
//
// Pointer identity is preserved (&x == &x, &s.f == &s.f) by caching the
// derived pointer objects. A pointer is not an integer here; unsafe.Pointer
// arithmetic would need the planned ArrayBuffer-backed memory model.

import { indexError, plainPanic, runtimePanic } from "./panic.js";
import { Slice } from "./slice.js";
import { isAggregate } from "./types.js";

export class Cell {
  constructor(v) {
    this.v = v;
  }
}

export function cell(v) {
  return new Cell(v);
}

class FieldPtr {
  constructor(o, k) {
    this.o = o;
    this.k = k;
  }
  get v() { return this.o[this.k]; }
  set v(x) { this.o[this.k] = x; }
}

class IndexPtr {
  constructor(a, i) {
    this.a = a;
    this.i = i;
  }
  get v() { return this.a[this.i]; }
  set v(x) { this.a[this.i] = x; }
}

// fieldPtrTarget returns the object and property a field pointer refers to.
export function fieldPtrTarget(p) {
  return p instanceof FieldPtr ? { o: (p).o, k: (p).k } : undefined;
}

// indexPtrTarget returns the array and index an element pointer refers to.
export function indexPtrTarget(p) {
  return p instanceof IndexPtr ? { a: (p).a, i: (p).i } : undefined;
}

// The pointers made into an object are kept on it, under a symbol (which JS
// code does not see), so that equal addresses are equal pointers.
const ptrsOf = Symbol("ptrs");

function ptrs(o) {
  let m = o[ptrsOf];
  if (m === undefined) o[ptrsOf] = m = new Map();
  return m;
}

function cached(o, k, p) {
  const m = ptrs(o);
  const q = m.get(k);
  if (q !== undefined) return q;
  m.set(k, p);
  return p;
}

export function fieldPtr(o, k) {
  if (o === null) runtimePanic("invalid memory address or nil pointer dereference");
  const m = ptrs(o);
  let p = m.get(k);
  if (p === undefined) m.set(k, (p = new FieldPtr(o, k)));
  return p;
}

// arrayViews maps the arrays that view part of another array (see
// sliceToArrayPtr) to what they view.
export const arrayViews = new WeakMap();

export function arrayElemPtr(a, i) {
  if (i < 0 || i >= a.length) indexError(i, a.length);
  const v = arrayViews.get(a);
  if (v !== undefined) {
    a = v.a;
    i += v.off;
  }
  const m = ptrs(a);
  let p = m.get(i);
  if (p === undefined) m.set(i, (p = new IndexPtr(a, i)));
  return p;
}

export function sliceElemPtr(s, i) {
  const n = s === null ? 0 : s.$length;
  if (i < 0 || i >= n) indexError(i, n);
  return arrayElemPtr(s .$array, s .$offset + i);
}

// sameElem is &s[i] == &t[j] of slices (elemAddrEq in the lowering):
// whether the elements are one, through the array views too, without
// making the pointers.
export function sameElem(s, i, t, j) {
  const n = s === null ? 0 : s.$length;
  if (i < 0 || i >= n) indexError(i, n);
  const m = t === null ? 0 : t.$length;
  if (j < 0 || j >= m) indexError(j, m);
  let a = s .$array;
  let x = s .$offset + i;
  const v = arrayViews.get(a);
  if (v !== undefined) {
    a = v.a;
    x += v.off;
  }
  let b = t .$array;
  let y = t .$offset + j;
  const w = arrayViews.get(b);
  if (w !== undefined) {
    b = w.a;
    y += w.off;
  }
  return a === b && x === y;
}

// fieldRef, arrayElemRef and sliceElemRef are &o.k, &a[i] and &s[i] without
// the cache that keeps pointer identity, for pointers that are only loaded
// from and stored to (reflect's addressable Values); canonical returns the
// cached pointer equal to one of them, for when it becomes a Go value.
export function fieldRef(o, k) {
  if (o === null) runtimePanic("invalid memory address or nil pointer dereference");
  return new FieldPtr(o, k);
}

export function arrayElemRef(a, i) {
  if (i < 0 || i >= a.length) indexError(i, a.length);
  const v = arrayViews.get(a);
  if (v !== undefined) {
    a = v.a;
    i += v.off;
  }
  return new IndexPtr(a, i);
}

export function sliceElemRef(s, i) {
  const n = s === null ? 0 : s.$length;
  if (i < 0 || i >= n) indexError(i, n);
  return arrayElemRef(s .$array, s .$offset + i);
}

export function canonical(p) {
  if (p instanceof FieldPtr) return cached((p).o, (p).k, p);
  if (p instanceof IndexPtr) return cached((p).a, (p).i, p);
  return p;
}

// &o.k, &a[i] and &s[i] for an element of a type parameter's type t: a
// pointer to an aggregate is the object itself.
export function tpFieldAddr(t, o, k) {
  if (!isAggregate(t)) return fieldPtr(o, k);
  if (o === null) runtimePanic("invalid memory address or nil pointer dereference");
  return o[k];
}

export function tpArrayElemAddr(t, a, i) {
  const p = arrayElemPtr(a, i);
  return isAggregate(t) ? a[i] : p;
}

export function tpSliceElemAddr(t, s, i) {
  const p = sliceElemPtr(s, i);
  return isAggregate(t) ? s .$array[s .$offset + i] : p;
}

// Generic helpers for code whose pointee type is a type parameter.
export function newPtr(t) {
  return isAggregate(t) ? t.zero() : new Cell(t.zero());
}

// newPtrOf is new(v) for a value v of type t (already copied).
export function newPtrOf(t, v) {
  return isAggregate(t) ? v : new Cell(v);
}

export function load(t, p) {
  if (p === null) runtimePanic("invalid memory address or nil pointer dereference");
  return isAggregate(t) ? p : p.v;
}

export function store(t, p, v) {
  if (p === null) runtimePanic("invalid memory address or nil pointer dereference");
  if (isAggregate(t)) assign(t, p, v);
  else p.v = v;
}

// tpAddr is &x for a variable x of a type parameter's type t whose address is
// taken: x is a Cell, and a pointer to an aggregate is the object itself.
export function tpAddr(t, x) {
  return isAggregate(t) ? x.v : x;
}

// tpSet assigns v to such a variable, in place for an aggregate so that
// pointers to it observe the change.
export function tpSet(t, x, v) {
  if (isAggregate(t)) assign(t, x.v, v);
  else x.v = v;
}

// assign copies aggregate value src into the existing object dst in place, so
// pointers to dst observe the change.
export function assign(t, dst, src) {
  if (t.kind === 25 /* Struct */) dst.$set(src, t);
  else for (let i = 0; i < src.length; i++) {
    if (isAggregate(t.elem )) assign(t.elem , dst[i], src[i]);
    else dst[i] = src[i];
  }
}

// deref is the implicit dereference of a *struct / *array, which is the
// aggregate object itself: it only checks for nil.
export function deref(p) {
  if (p === null) runtimePanic("invalid memory address or nil pointer dereference");
  return p;
}

// derefMethod is the receiver dereference of a value method called through a
// method expression or method table with a *T receiver; a nil pointer panics
// like Go's panicwrap.
export function derefMethod(p, msg) {
  if (p === null) plainPanic(msg);
  return p;
}

// nilFunc stands in for a nil function value at a call: calling it is the
// nil dereference panic (after the arguments were evaluated, as in Go).
export function nilFunc() {
  runtimePanic("invalid memory address or nil pointer dereference");
}

// zeroSizePtrEq compares pointers to zero-size values (struct{}, [0]int).
// Like gc, which gives them all the address runtime.zerobase, two non-nil
// pointers are equal.
export function zeroSizePtrEq(a, b) {
  return a === null ? b === null : b !== null;
}

const addresses = new WeakMap();
const pointers = new Map();
const forgetAddress = /* @__PURE__ */ new FinalizationRegistry((a) => pointers.delete(a));
let nextAddress = 0xc000010000;

// addressOf stands in for uintptr(unsafe.Pointer(p)): a stable number per
// pointer object, distinct for distinct pointers. There is no memory behind
// it: arithmetic on it means nothing, but unsafe.Pointer of the number
// (fromAddress) is the pointer again.
export function addressOf(p) {
  if (p === null || p === undefined || (typeof p !== "object" && typeof p !== "function")) return 0;
  let a = addresses.get(p);
  if (a === undefined) {
    a = nextAddress;
    nextAddress += 0x1000;
    addresses.set(p, a);
    pointers.set(a, new WeakRef(p));
    forgetAddress.register(p, a);
  }
  return a;
}

// fromAddress is unsafe.Pointer(a) for a uintptr a: the pointer addressOf
// gave a, or nil for 0.
export function fromAddress(a) {
  if (a === 0) return null;
  const p = pointers.get(a)?.deref();
  if (p === undefined) runtimePanic("goesm: unsafe.Pointer of a uintptr that is not the address of a live pointer (goesm has no address space)");
  return p;
}

// embedFS builds the embed.FS value of a //go:embed variable: entries are
// [name, data] in embed's search order, directories named "dir/".
export function embedFS(fsType, entries) {
  const fsys = fsType.zero();
  const filesField = fsType.fields[0]; // files *[]file
  const fileType = filesField.type.elem .elem ;
  const [nameProp, dataProp] = [fileType.fields[0].prop, fileType.fields[1].prop];
  const files = entries.map(([name, data]) => {
    const f = fileType.zero();
    f[nameProp] = name;
    f[dataProp] = data;
    return f;
  });
  fsys[filesField.prop] = new Cell(new Slice(files, 0, files.length, files.length));
  return fsys;
}

// //go:linkname symbols (see internal/lower/linkname.go): the functions
// packages provide to pulls in other packages, and the result-less calls
// made before the providing package was initialized.
const linkSyms = new Map();
const linkQueue = new Map();

export function linkProvide(sym, fn) {
  linkSyms.set(sym, fn);
  const q = linkQueue.get(sym);
  if (q === undefined) return;
  linkQueue.delete(sym);
  const run = (i) => {
    for (; i < q.length; i++) {
      const r = fn(...q[i]);
      if (r instanceof Promise) return r.then(() => run(i + 1));
    }
  };
  return run(0);
}

export function linkCall(sym, args, deferrable) {
  const fn = linkSyms.get(sym);
  if (fn !== undefined) return fn(...args);
  if (deferrable) {
    let q = linkQueue.get(sym);
    if (q === undefined) linkQueue.set(sym, (q = []));
    q.push(args);
    return undefined;
  }
  plainPanic(`goesm: ${sym} called through //go:linkname before its package was initialized`);
}

// withSeqGen gives the function literal f of a sequence its generator g,
// which iter.Pull steps instead of running f on a coroutine (see the
// lowering's seqGenerator).
export function withSeqGen(f, g) {
  (f).$gen = g;
  return f;
}
