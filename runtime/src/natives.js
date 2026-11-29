// Natives: the implementations of standard library functions that have no Go
// body (assembly, linkname, or a goesm replacement in internal/natives that
// leaves the body to the runtime), and of the few whose Go body goesm does
// not lower (internal/natives overrides).
//
// Generated code imports this module as $natives. Each native is an export
// named after the function's types.Func.FullName,
// "native$" + the name with every character other than letters, digits and
// _ replaced by "$": internal/bytealg.IndexByte is
// native$internal$bytealg$IndexByte. goesm reads the export names from this
// file, so a missing native is reported at compile time, and esbuild drops
// the natives a program does not call. A native of a function with several
// results returns them as an array, which the function moves into the
// result registers (results.ts).
//
// The set is fixed and owned by goesm.

// natives.ts is a separate module (@goesm/runtime/natives) that uses the
// runtime only through its public module, so split builds share one runtime.
import {
  GoMap,
  addressOf,
  boxOf,
  go,
  GoPanic,
  Goexit,
  Iface,
  Kind,
  ProgramExit,
  Slice,
  assign,
  chanLen,
  copy,
  exitProcess,
  fromJSString,
  hostNodeFS,
  ifaceKeyString,
  implementsIface,
  isAggregate,
  load,
  toJSString,
  writeConsole,
  writeStd,
  writeSyncAll,
  makeSlice,
  mapLen,
  numGoroutine,
  runtimePanic,
  sizeOf,
  store,
  panic,
  append,
  tBool,
  tFloat32,
  tFloat64,
  tInt,
  tInt16,
  tInt32,
  tInt8,
  tString,
  tUint,
  tUint16,
  tUint32,
  tUint8,
  alignOf,
  arrayElemRef,
  arrayOf,
  bytesToString,
  c64,
  chanCap,
  chanOf,
  close,
  encodeRune,
  equal,
  fieldRef,
  canonical,
  funcOf,
  icall,
  makeChan,
  makeMap,
  mapClear,
  mapDelete,
  mapLookup,
  mapOf,
  mapRange,
  mapSet,
  methodKey,
  newPtr,
  plainPanic,
  ptrTo,
  runesToString,
  select,
  slice,
  sliceArray,
  sliceClear,
  sliceData,
  sliceElemRef,
  sliceLit,
  sliceToArrayPtr,
  sliceOf,
  stringToBytes,
  stringToRunes,
  getG,
  setGLSPropagate,
  ptrAt,
  topString,
  goThrown,
  typeArgsName,
  $R,
  tuple,
  untuple,
  jsNull,
  toRef,
  fromRef,
  isASCII,
  noteASCII,
  setHTTPServer,
  hostListen,
  hostBuiltin,
  decodeRuneAt,
} from "./index.js";

import {
  fmtFixed,
  fmtShortest,
  formatFloat64,
  mayTie,
  parseFloat64,
  roundToEven,
  sprintf,
  tieScale,
} from "./fmt.js";

// ---- runtime ----

export function native$runtime$Goexit() {
  throw new Goexit();
}

export const native$runtime$NumGoroutine = numGoroutine;

// hostYield runs f in a new goroutine from a host task, after the microtasks
// (the runnable goroutines) and the timers and I/O callbacks that are due:
// setImmediate under Node.js, Bun and Deno, a MessageChannel elsewhere (no
// clamping, unlike setTimeout), setTimeout as the last resort.
const hostTask = (() => {
  const g = globalThis;
  if (typeof g.setImmediate === "function") return (cb) => g.setImmediate(cb);
  if (typeof g.MessageChannel === "function") {
    const queue = [];
    let ch = null;
    return (cb) => {
      if (ch === null) {
        ch = new g.MessageChannel();
        ch.port1.onmessage = () => queue.shift() ();
      }
      queue.push(cb);
      ch.port2.postMessage(null);
    };
  }
  return (cb) => setTimeout(cb, 0);
})();

export function native$runtime$hostYield(f) {
  hostTask(() => go(f, []));
}

export function native$runtime$GetTraceContextFromGLS() { return getG().traceContext; }
export function native$runtime$GetBaggageContainerFromGLS() { return getG().baggage; }
export function native$runtime$SetTraceContextToGLS(v) { getG().traceContext = v; }
export function native$runtime$SetBaggageContainerToGLS(v) { getG().baggage = v; }
export const native$runtime$setGLSPropagate = setGLSPropagate;

// ---- iter ----

// The coroutines of iter.Pull (internal/natives/patch/iter). newcoro starts
// f on a goroutine of its own that waits for the first coroswitch, and
// coroswitch hands control to the other side by resolving the Promise it
// waits on, then waits on one of its own: two Promises per value pulled,
// instead of the channel operations and wait queues of goroutines.

export function native$iter$newcoro(f) {
  const c = { inside: false, wakeIn: null, wakeOut: null };
  const started = new Promise((resolve) => { c.wakeIn = resolve; });
  go(async () => {
    await started;
    try {
      await f(c);
    } finally {
      // Also on runtime.Goexit: control returns to the last switcher when
      // the coroutine ends.
      c.inside = false;
      const wake = c.wakeOut ;
      c.wakeOut = null;
      wake();
    }
  });
  return c;
}

export function native$iter$coroswitch(c) {
  if (c.inside) {
    c.inside = false;
    const wake = c.wakeOut ;
    return new Promise((resolve) => { c.wakeIn = resolve; wake(); });
  }
  c.inside = true;
  const wake = c.wakeIn ;
  return new Promise((resolve) => { c.wakeOut = resolve; wake(); });
}

// A sequence that is a function literal calling yield only directly, and
// blocking on nothing else, carries a generator of its body as $gen (see the
// lowering's seqGenerator), and Pull steps that instead: yield is a
// generator yield, unless the state's d (stop) makes it return false.

export function native$iter$seqGen(seq) {
  const gen = seq.v?.$gen;
  if (gen === undefined) return null;
  const s = { d: false, k: null };
  return { it: gen(s), s, v: null, started: false };
}

export function native$iter$genNext(g) {
  g.started = true;
  const r = g.it.next(true);
  if (r.done) return false;
  g.v = r.value;
  return true;
}

export function native$iter$genValue(g) {
  return g.v;
}

export function native$iter$genKey(g) {
  return g.s.k;
}

export function native$iter$genStop(g) {
  g.s.d = true;
  if (g.started) g.it.next(false); // runs to the end: yield no longer waits
}

// ---- math and internal/strconv: float bits ----

const scratch = /* @__PURE__ */ new DataView(new ArrayBuffer(8));

export function native$math$Float64bits(f) {
  scratch.setFloat64(0, f);
  return scratch.getBigUint64(0);
}

export function native$math$Float64frombits(b) {
  scratch.setBigUint64(0, b);
  return scratch.getFloat64(0);
}

export function native$math$Float32bits(f) {
  scratch.setFloat32(0, f);
  return scratch.getUint32(0);
}

export function native$math$Float32frombits(b) {
  scratch.setUint32(0, b);
  return scratch.getFloat32(0);
}

// ---- math: functions with exactly specified results ----
//
// IEEE 754 fixes these results (Sqrt is correctly rounded), so the JS
// builtins return what Go's code would, much faster than its bit
// manipulation on BigInt (natives.Override).

export const native$math$archFloor = Math.floor;
export const native$math$archCeil = Math.ceil;
export const native$math$archTrunc = Math.trunc;
export const native$math$Floor = Math.floor;
export const native$math$Ceil = Math.ceil;
export const native$math$Trunc = Math.trunc;
export const native$math$Sqrt = Math.sqrt;

// Round rounds half away from zero.
export function native$math$Round(x) {
  const t = Math.trunc(x);
  return Math.abs(x - t) >= 0.5 ? t + Math.sign(x) : t;
}

// RoundToEven rounds half to even. (Go's body shifts by a uint difference
// that wraps around, which an int-sized number does not.)
export function native$math$RoundToEven(x) {
  const t = Math.trunc(x);
  const d = Math.abs(x - t);
  return d > 0.5 || (d === 0.5 && t % 2 !== 0) ? t + Math.sign(x) : t;
}

// Abs, Signbit and Copysign go through the bits only for NaN, whose sign
// bit the JS operators do not keep.
export function native$math$Abs(x) {
  if (x === x) return Math.abs(x);
  scratch.setFloat64(0, x);
  scratch.setUint8(0, scratch.getUint8(0) & 0x7f);
  return scratch.getFloat64(0);
}

export function native$math$Signbit(x) {
  if (x === x) return x < 0 || (x === 0 && 1 / x < 0);
  scratch.setFloat64(0, x);
  return (scratch.getUint8(0) & 0x80) !== 0;
}

export function native$math$Copysign(f, sign) {
  if (f === f && sign === sign) return sign < 0 || (sign === 0 && 1 / sign < 0) ? -Math.abs(f) : Math.abs(f);
  scratch.setFloat64(0, sign);
  const s = scratch.getUint8(0) & 0x80;
  scratch.setFloat64(0, f);
  scratch.setUint8(0, (scratch.getUint8(0) & 0x7f) | s);
  return scratch.getFloat64(0);
}

export function native$math$Inf(sign) {
  return sign >= 0 ? Infinity : -Infinity;
}

// Mod is fmod: JS's % computes the remainder exactly, with the sign of x,
// and has Go's special cases (NaN for an infinite x or a zero y, x for an
// infinite y).
export function native$math$Mod(x, y) {
  return x % y;
}

// Max and Min: an infinity of the right sign wins over NaN in Go, and
// Math.max and Math.min already order -0 below +0.
export function native$math$Max(x, y) {
  return x === Infinity || y === Infinity ? Infinity : Math.max(x, y);
}

export function native$math$Min(x, y) {
  return x === -Infinity || y === -Infinity ? -Infinity : Math.min(x, y);
}

const smallestNormal = 2.2250738585072014e-308;

// Frexp and Ldexp are Go's frexp and ldexp, with the exponent field set in
// the high 32 bits of the float (DataView is big-endian by default).
export function native$math$Frexp(f) {
  if (f === 0 || f !== f || f === Infinity || f === -Infinity) return [f, 0];
  let exp = 0;
  if (Math.abs(f) < smallestNormal) {
    f *= 4503599627370496; // 2^52
    exp = -52;
  }
  scratch.setFloat64(0, f);
  const hi = scratch.getUint32(0);
  exp += ((hi >>> 20) & 0x7ff) - 1022;
  scratch.setUint32(0, ((hi & 0x800fffff) | (1022 << 20)) >>> 0);
  return [scratch.getFloat64(0), exp];
}

export function native$math$Ldexp(frac, exp) {
  if (frac === 0 || frac !== frac || frac === Infinity || frac === -Infinity) return frac;
  if (Math.abs(frac) < smallestNormal) {
    frac *= 4503599627370496;
    exp -= 52;
  }
  scratch.setFloat64(0, frac);
  const hi = scratch.getUint32(0);
  exp += ((hi >>> 20) & 0x7ff) - 1023;
  if (exp < -1075) return frac < 0 ? -0 : 0; // underflow
  if (exp > 1023) return frac < 0 ? -Infinity : Infinity; // overflow
  let m = 1;
  if (exp < -1022) {
    // a denormal: one rounding, by the multiplication
    exp += 53;
    m = 1.1102230246251565e-16; // 2^-53
  }
  scratch.setUint32(0, ((hi & 0x800fffff) | ((exp + 1023) << 20)) >>> 0);
  return m * scratch.getFloat64(0);
}

// Modf: the integer part is the truncation, and both parts keep the sign of
// f (Modf(-2) = -2, -0).
export function native$math$Modf(f) {
  if (f === 0) return [f, f];
  const i = Math.trunc(f);
  const frac = f - i;
  return [i, frac === 0 && f < 0 ? -0 : frac];
}

export const native$internal$strconv$float64bits = native$math$Float64bits;
export const native$internal$strconv$float64frombits = native$math$Float64frombits;
export const native$internal$strconv$float32bits = native$math$Float32bits;

// formatBits formats u (negated first if neg) in base, the strconv way:
// appended to dst, or as a string.
export function native$internal$strconv$formatBits(
  dst, u, base, neg, append_,
) {
  if (base < 2 || base === 10 || base > 36) {
    panic(new Iface(tString, "strconv: illegal AppendInt/FormatInt base"));
  }
  const s = (neg ? "-" + BigInt.asUintN(64, -u).toString(base) : u.toString(base));
  if (!append_) return [null, s];
  const b = new Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return [append(dst, b, () => 0), ""];
}
export const native$internal$strconv$float32frombits = native$math$Float32frombits;

// formatDecimal and itoa are strconv's base 10 (patch
// internal/strconv/itoa.go), through String below 2^53 (beyond, it writes
// the shortest digits that read back, not all of them).
export function native$internal$strconv$formatDecimal(u, neg) {
  const s = u < 9007199254740992n ? String(Number(u)) : u.toString();
  return neg ? "-" + s : s;
}

// strconv.IsPrint beyond Latin-1, and the graphic runes it leaves out
// (patch strconv/quote.go): the engine's Unicode tables instead of Go's.
const printRune = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const spaceRune = /^\p{Zs}$/u;
export function native$strconv$isPrint(r) {
  return r >= 0 && r <= 0x10ffff && printRune.test(String.fromCodePoint(r));
}
export function native$strconv$isSpace(r) {
  return r >= 0 && r <= 0x10ffff && spaceRune.test(String.fromCodePoint(r));
}

// strings.ToUpper and ToLower of ASCII strings (see the strings patch). A Go
// string holds bytes as UTF-16 code units below 256.
export const native$strings$isASCII = isASCII;
// utf8.ValidString of an ASCII string (see the unicode/utf8 patch).
export const native$unicode$utf8$isASCII = isASCII;
// strings.Replacer (patch strings/replace.go) as one RegExp, a character
// class when the olds are single bytes. Alternation tries the olds in
// argument order, as Go does. An empty old matches where no earlier old does; Go then
// still tries the olds after it at the same place, which the optional group
// does here.
export function native$strings$replacerOf(oldnew) {
  const n = oldnew === null ? 0 : oldnew.$length;
  const news = new Map();
  const olds = [];
  let empty = -1;
  let bytes = true;
  for (let i = 0; i + 1 < n; i += 2) {
    const o = oldnew .$array[oldnew .$offset + i];
    if (news.has(o)) continue;
    news.set(o, oldnew .$array[oldnew .$offset + i + 1]);
    if (o === "") {
      empty = olds.length;
      continue;
    }
    olds.push(o.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"));
    bytes &&= o.length === 1;
  }
  let src;
  if (empty >= 0) {
    const after = olds.slice(empty).join("|");
    src = olds.slice(0, empty).concat(after ? "(" + after + ")?" : "").join("|");
  } else if (olds.length === 0) {
    return null;
  } else {
    src = bytes ? "[" + olds.join("") + "]" : olds.join("|");
  }
  return { re: new RegExp(src, "g"), news, empty: empty >= 0 ? news.get("") : null };
}

export function native$strings$replaceAll(r, s) {
  if (r === null) return s;
  if (r.empty === null) return s.replace(r.re, (m) => r.news.get(m));
  return s.replace(r.re, (m, after) =>
    typeof after === "string" ? r.empty + r.news.get(after) : m === "" ? r.empty : r.news.get(m),
  );
}

export function native$strings$upperASCII(s) {
  const u = s.toUpperCase();
  noteASCII(u);
  return u;
}
export function native$strings$lowerASCII(s) {
  const l = s.toLowerCase();
  noteASCII(l);
  return l;
}

// unicode.ToUpper and ToLower beyond ASCII (see the unicode patch). The
// engine's mapping is the full one: where it gives several runes, Go's simple
// mapping is the rune itself, except for U+0130 (to i) and the Greek letters
// with ypogegrammeni (to the ones with prosgegrammeni).
export function native$unicode$lowerRune(r) {
  if (r < 0 || r > 0x10ffff) return r;
  const l = String.fromCodePoint(r).toLowerCase();
  const c = l.codePointAt(0) ;
  if (l.length === (c > 0xffff ? 2 : 1)) return c;
  return r === 0x130 ? 0x69 : r;
}
export function native$unicode$upperRune(r) {
  if (r < 0 || r > 0x10ffff) return r;
  const u = String.fromCodePoint(r).toUpperCase();
  const c = u.codePointAt(0) ;
  if (u.length === (c > 0xffff ? 2 : 1)) return c;
  if (r >= 0x1f80 && r <= 0x1faf && (r & 15) < 8) return r + 8;
  return r === 0x1fb3 || r === 0x1fc3 || r === 0x1ff3 ? r + 9 : r;
}

// slices.Sort of integers and strings (see the slices patch). A Go string's
// code units are its bytes, so the default sort's order is Go's; integers
// are sorted as numbers in a typed array, an Int32Array when they fit, which
// the engines sort faster than a Float64Array.
export function native$slices$sortBuiltin(i) {
  const t = i.t.elem , x = i.v;
  let tmp;
  const n = x === null ? 0 : x.$length;
  switch (t.kind) {
    case Kind.String:
      if (n < 2) return true;
      if (x .$offset === 0 && n === x .$array.length) {
        (x .$array).sort(); // the whole backing array, in place
        return true;
      }
      tmp = (x .$array).slice(x .$offset, x .$offset + n);
      break;
    case Kind.Int: case Kind.Int8: case Kind.Int16: case Kind.Int32:
    case Kind.Uint: case Kind.Uint8: case Kind.Uint16: case Kind.Uint32: case Kind.Uintptr:
      if (n < 2) return true;
      if (x .$array instanceof Uint8Array) {
        x .$array.subarray(x .$offset, x .$offset + n).sort();
        return true;
      }
      tmp = int32Copy(x .$array, x .$offset, n) ?? new Float64Array(n);
      break;
    case Kind.Int64:
      if (n < 2) return true;
      tmp = new BigInt64Array(n);
      break;
    case Kind.Uint64:
      if (n < 2) return true;
      tmp = new BigUint64Array(n);
      break;
    default:
      return false;
  }
  const a = x .$array, off = x .$offset;
  if (t.kind !== Kind.String && !(tmp instanceof Int32Array)) for (let i = 0; i < n; i++) tmp[i] = a[off + i];
  tmp.sort();
  for (let i = 0; i < n; i++) a[off + i] = tmp[i];
  return true;
}

// int32Copy is a[off:off+n] in an Int32Array, or null if a value does not
// fit.
function int32Copy(a, off, n) {
  const r = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const v = a[off + i];
    if ((v | 0) !== v) return null;
    r[i] = v;
  }
  return r;
}

// fmt.Sprintf's fast path (see the fmt patch).
export function native$fmt$indexPercent(s, from) {
  return s.indexOf("%", from);
}
// fmtInt and fmtUint format an int or a uint (JS numbers) for the verb
// %d or %v (base 10), %x or %X (base 16), or return "" for other verbs and
// with a precision.
export function native$fmt$fmtInt(v, verb, prec) {
  const base = prec >= 0 ? 0 : verb === 100 || verb === 118 ? 10 : verb === 120 || verb === 88 ? 16 : 0; // d v x X
  if (base === 0) return "";
  const s = Number.isSafeInteger(v) ? v.toString(base) : BigInt.asIntN(64, BigInt(v)).toString(base);
  return verb === 88 ? s.toUpperCase() : s;
}
export function native$fmt$fmtUint(v, verb, prec) {
  const base = prec >= 0 ? 0 : verb === 100 || verb === 118 ? 10 : verb === 120 || verb === 88 ? 16 : 0;
  if (base === 0) return "";
  const s = Number.isSafeInteger(v) && v >= 0 ? v.toString(base) : BigInt.asUintN(64, BigInt(v)).toString(base);
  return verb === 88 ? s.toUpperCase() : s;
}
// fmt's fast paths (see the fmt patch and fmt.ts).
export const native$fmt$fmtFixed = fmtFixed;
export const native$fmt$fmtShortest = fmtShortest;

// strconv's FormatFloat, AppendFloat and ParseFloat of a float64, where
// the lowering calls them (strconvcall.go).
export const native$strconv$formatFloat64JS = formatFloat64;
export const native$strconv$parseFloat64JS = parseFloat64;
export function native$fmt$jsSprintf(format, a) {
  const s = sprintf(format, a);
  return s === null ? ["", false] : [s, true];
}

// regexp's matching with a RegExp (see the regexp patch and
// internal/lower/regexpjs.go). The RegExp, over UTF-16 code units with
// the runes above U+FFFF spelled as surrogate pairs, matches an ASCII
// string as it is and another string decoded as Go decodes it, each
// invalid byte becoming U+FFFD, and positions are mapped back to bytes. The
// latest string decoded is kept for the searches that follow on it.
const regexps = new Map();
let rxLast = "", rxASCII = true, rxText = "", rxOffs = null;

export function native$regexp$execJS(src, s, pos, ncap) {
  let e = regexps.get(src);
  if (e === undefined) {
    e = [new RegExp(src, "g"), null];
    regexps.set(src, e);
  }
  if (s !== rxLast) {
    rxLast = s;
    rxASCII = isASCII(s);
    if (!rxASCII) {
      const units = [], offs = [];
      for (let i = 0; i < s.length;) {
        const r = decodeRuneAt(s, i), w = $R.r1;
        if (r > 0xffff) {
          units.push(0xd800 + ((r - 0x10000) >> 10), 0xdc00 + ((r - 0x10000) & 0x3ff));
          offs.push(i, i);
        } else {
          units.push(r);
          offs.push(i);
        }
        i += w;
      }
      offs.push(s.length);
      let t = "";
      for (let i = 0; i < units.length; i += 8192) t += String.fromCharCode(...units.slice(i, i + 8192));
      rxText = t;
      rxOffs = Uint32Array.from(offs);
    }
  }
  const t = rxASCII ? s : rxText, offs = rxASCII ? null : rxOffs ;
  let start = pos;
  if (offs !== null) {
    // The code unit at byte offset pos, the start of a rune.
    let lo = 0, hi = offs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offs[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    start = lo;
  }
  const re = ncap > 2 ? (e[1] ??= new RegExp(src, "dg")) : e[0];
  re.lastIndex = start;
  let m = re.exec(t);
  // An empty match can fall between the halves of a surrogate pair, where
  // no rune boundary is.
  while (m !== null && offs !== null && m.index > 0 && offs[m.index] === offs[m.index - 1]) {
    re.lastIndex = m.index + 1;
    m = re.exec(t);
  }
  if (m === null) return null;
  const at = (i) => (offs === null ? i : offs[i]);
  const out = [];
  if (ncap > 2) {
    const ind = m.indices ;
    for (let i = 0; i < ncap >> 1; i++) {
      const g = ind[i];
      if (g === undefined) out.push(-1, -1);
      else out.push(at(g[0]), at(g[1]));
    }
  } else if (ncap > 0) {
    out.push(at(m.index), at(m.index + m[0].length));
  }
  return sliceLit(out);
}

// strings.Split with a separator and strings.Join (see the strings patch).
export function native$strings$splitAll(s, sep) {
  return sliceLit(s.split(sep));
}
export function native$strings$joinAll(elems, sep) {
  if (elems === null || elems.$length === 0) return "";
  const a = elems.$array;
  if (elems.$offset === 0 && elems.$length === a.length) return a.join(sep);
  return a.slice(elems.$offset, elems.$offset + elems.$length).join(sep);
}

// strings.TrimSpace's ASCII part (see the strings patch): the engine's
// trim, whose white space below 256 is Go's ASCII white space and the byte
// 0xA0, which a Go string can hold alone and the loop leaves alone.
export function native$strings$trimASCIISpace(s) {
  if (s.indexOf("\xa0") < 0) return s.trim();
  let lo = 0, hi = s.length;
  for (let c = s.charCodeAt(lo); lo < hi && (c === 0x20 || (c >= 0x09 && c <= 0x0d)); c = s.charCodeAt(++lo));
  for (let c = s.charCodeAt(hi - 1); hi > lo && (c === 0x20 || (c >= 0x09 && c <= 0x0d)); c = s.charCodeAt(--hi - 1));
  return s.substring(lo, hi);
}

// strings.TrimSpace's Unicode part (see the strings patch): the white space
// of Go's unicode.IsSpace, as UTF-8, at either end. A rune's encoding at
// the start or the end of a string is what DecodeRuneInString and
// DecodeLastRuneInString read there.
const unicodeSpace = [
  "\t", "\n", "\v", "\f", "\r", " ", "\xc2\x85", "\xc2\xa0", "\xe1\x9a\x80", "\xe2\x80\x80", "\xe2\x80\x81", "\xe2\x80\x82",
  "\xe2\x80\x83", "\xe2\x80\x84", "\xe2\x80\x85", "\xe2\x80\x86", "\xe2\x80\x87", "\xe2\x80\x88", "\xe2\x80\x89",
  "\xe2\x80\x8a", "\xe2\x80\xa8", "\xe2\x80\xa9", "\xe2\x80\xaf", "\xe2\x81\x9f", "\xe3\x80\x80",
];
export function native$strings$trimUnicodeSpace(s) {
  let lo = 0, hi = s.length;
  outer: while (lo < hi) {
    for (const w of unicodeSpace) {
      if (hi - lo >= w.length && s.startsWith(w, lo)) {
        lo += w.length;
        continue outer;
      }
    }
    break;
  }
  outer: while (hi > lo) {
    for (const w of unicodeSpace) {
      if (hi - lo >= w.length && s.endsWith(w, hi)) {
        hi -= w.length;
        continue outer;
      }
    }
    break;
  }
  return s.substring(lo, hi);
}

// strings.Split with an empty separator (see the strings patch): the
// string's runes as DecodeRuneInString reads them, an invalid byte alone.
export function native$strings$explodeAll(s) {
  const a = [];
  for (let i = 0; i < s.length;) {
    decodeRuneAt(s, i);
    const w = $R.r1;
    a.push(s.substring(i, i + w));
    i += w;
  }
  return sliceLit(a);
}

// strings.Builder's WriteByte (see the strings patch).
export function native$strings$byteString(c) {
  return String.fromCharCode(c);
}

// pow10 is internal/strconv's pow10Tab[p-pow10Min] (see the patch of
// uscale.go), computed as pow10gen.go does: the 128-bit mantissa of 10**p,
// scaled so that its high bit is set and rounded up, as hi and the
// negated lo.
const pow10s = new Map();
export function native$internal$strconv$pow10(p) {
  let r = pow10s.get(p);
  if (r !== undefined) return r;
  const n = 10n ** BigInt(Math.abs(p));
  const bits = n.toString(2).length;
  let d, exact;
  if (p >= 0) {
    const be = 128 - bits;
    d = be >= 0 ? n << BigInt(be) : n >> BigInt(-be);
    exact = be >= 0 || d << BigInt(-be) === n;
  } else {
    // 2**be / 10**-p in [2**127, 2**128): 10**-p is not a power of 2.
    const num = 1n << BigInt(127 + bits);
    d = num / n;
    exact = d * n === num;
  }
  const mask = (1n << 64n) - 1n;
  let hi = d >> 64n, lo = d & mask;
  if (!exact) {
    lo = (lo + 1n) & mask;
    if (lo === 0n) hi++;
  }
  if (lo !== 0n) {
    hi++;
    lo = (1n << 64n) - lo;
  }
  r = [hi & mask, lo];
  pow10s.set(p, r);
  return r;
}

export function native$internal$strconv$itoa(i) {
  return Number.isSafeInteger(i) ? String(i) : BigInt.asIntN(64, BigInt(i)).toString();
}

// ftoaDigits writes the decimal digits of the float64 val to buf for
// strconv's fmtEFG (patch internal/strconv/ftoa.go): the shortest digits
// that read back as val if prec < 0, else val correctly rounded to prec
// digits for fmt ('e': prec+1 significant digits, 'g': prec, 'f': prec
// after the point). It returns the decimal point position and the number of
// digits without trailing zeros, or ok == false (zero, NaN, ±Inf, or beyond
// toFixed's and toExponential's range), where the Go code formats val.
//
// The engine's Number formatting gives the same digits as Go's ftoa64 (on
// uint64, BigInts under goesm), except on exact ties: it rounds them up,
// Go to even.
export function native$internal$strconv$ftoaDigits(
  buf, val, fmt, prec,
) {
  if (val === 0 || !Number.isFinite(val)) return [0, 0, false];
  const x = Math.abs(val);
  let t, dp;
  if (prec < 0) {
    t = x.toExponential();
    const e = t.indexOf("e");
    dp = +t.slice(e + 1) + 1;
    t = t.slice(0, e);
  } else if (fmt === 102) { // 'f'
    if (prec > 100 || x >= 1e21) return [0, 0, false];
    t = x.toFixed(prec);
    if (mayTie(x, prec) && tieScale(x) === prec) t = roundToEven(t);
    const p = t.indexOf(".");
    dp = p < 0 ? t.length : p;
  } else {
    const n = fmt === 101 || fmt === 69 ? prec + 1 : Math.max(prec, 1); // 'e', 'E'
    if (n > 101) return [0, 0, false];
    t = x.toExponential(n - 1);
    const e = t.indexOf("e");
    const exp = +t.slice(e + 1);
    t = t.slice(0, e);
    if (tieScale(x) === n - 1 - exp) t = roundToEven(t);
    dp = exp + 1;
  }
  const a = buf .$array, o = buf .$offset;
  let nd = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c === 46) continue; // '.'
    if (nd === 0 && c === 48) { dp--; continue; } // leading '0'
    a[o + nd++] = c;
  }
  while (nd > 0 && a[o + nd - 1] === 48) nd--;
  return nd === 0 ? [0, 0, true] : [dp, nd, true];
}

// ---- math/bits (64-bit) ----
//
// The Go code is exact on BigInts too, but works bit by bit or in 32-bit
// halves; these use the two 32-bit halves and the engine's clz32 or BigInt
// multiplication and division directly.

const M64 = (1n << 64n) - 1n;
const lo32 = (x) => Number(x & 0xffffffffn);
const hi32 = (x) => Number(x >> 32n);
const ctz32 = (x) => 31 - Math.clz32(x & -x);
const pop32 = (x) => {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
};
const rev32 = (x) => {
  x = ((x >>> 1) & 0x55555555) | ((x & 0x55555555) << 1);
  x = ((x >>> 2) & 0x33333333) | ((x & 0x33333333) << 2);
  x = ((x >>> 4) & 0x0f0f0f0f) | ((x & 0x0f0f0f0f) << 4);
  return revBytes32(x);
};
const revBytes32 = (x) => ((x << 24) | ((x & 0xff00) << 8) | ((x >>> 8) & 0xff00) | (x >>> 24)) >>> 0;
const join = (hi, lo) => (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);

export function native$math$bits$Len64(x) {
  const h = hi32(x);
  return h !== 0 ? 64 - Math.clz32(h) : 32 - Math.clz32(lo32(x));
}

export function native$math$bits$LeadingZeros64(x) {
  return 64 - native$math$bits$Len64(x);
}

export function native$math$bits$TrailingZeros64(x) {
  const l = lo32(x);
  if (l !== 0) return ctz32(l);
  const h = hi32(x);
  return h !== 0 ? 32 + ctz32(h) : 64;
}

export function native$math$bits$OnesCount64(x) {
  return pop32(lo32(x)) + pop32(hi32(x));
}

export function native$math$bits$RotateLeft64(x, k) {
  const s = BigInt(k & 63);
  return s === 0n ? x : ((x << s) & M64) | (x >> (64n - s));
}

export function native$math$bits$Reverse64(x) {
  return join(rev32(lo32(x)), rev32(hi32(x)));
}

export function native$math$bits$ReverseBytes64(x) {
  return join(revBytes32(lo32(x)), revBytes32(hi32(x)));
}

export function native$math$bits$Add64(x, y, carry) {
  const s = x + y + carry;
  return [s & M64, s >> 64n];
}

export function native$math$bits$Sub64(x, y, borrow) {
  const d = x - y - borrow;
  return [d & M64, d < 0n ? 1n : 0n];
}

export function native$math$bits$Mul64(x, y) {
  const p = x * y;
  return [p >> 64n, p & M64];
}

export function native$math$bits$Div64(hi, lo, y) {
  if (y === 0n) runtimePanic("integer divide by zero");
  if (y <= hi) runtimePanic("integer overflow");
  const n = (hi << 64n) | lo;
  return [n / y, n % y];
}

export function native$math$bits$Rem64(hi, lo, y) {
  if (y === 0n) runtimePanic("integer divide by zero");
  return ((hi << 64n) | lo) % y;
}

// ---- math/bits (32-bit) ----
//
// Exact on numbers: sums stay below 2^34, and products and dividends are
// taken in 16-bit halves (Hacker's Delight mulhu, divlu).

export function native$math$bits$Add32(x, y, carry) {
  const s = x + y + carry;
  return [s >>> 0, s > 0xffffffff ? 1 : 0];
}

export function native$math$bits$Sub32(x, y, borrow) {
  const d = x - y - borrow;
  return [d >>> 0, d < 0 ? 1 : 0];
}

export function native$math$bits$Mul32(x, y) {
  const xl = x & 0xffff, xh = x >>> 16, yl = y & 0xffff, yh = y >>> 16;
  const t = xh * yl + ((xl * yl) >>> 16);
  const w = (t & 0xffff) + xl * yh;
  return [xh * yh + (t >>> 16) + (w >>> 16), Math.imul(x, y) >>> 0];
}

function div32(hi, lo, y) {
  // hi < y, so each 16-bit step's dividend is below 2^48 and its quotient
  // digit below 2^16.
  const n1 = hi * 0x10000 + (lo >>> 16);
  const q1 = Math.floor(n1 / y);
  const n0 = (n1 - q1 * y) * 0x10000 + (lo & 0xffff);
  const q0 = Math.floor(n0 / y);
  return [q1 * 0x10000 + q0, n0 - q0 * y];
}

export function native$math$bits$Div32(hi, lo, y) {
  if (y === 0) runtimePanic("integer divide by zero");
  if (y <= hi) runtimePanic("integer overflow");
  return div32(hi, lo, y);
}

export function native$math$bits$Rem32(hi, lo, y) {
  if (y === 0) runtimePanic("integer divide by zero");
  return div32(hi % y, lo, y)[1];
}

// ---- multi-precision arithmetic ----
//
// The inner loops of math/big's and crypto/internal/fips140/bigmod's
// multiplications, on 32-bit words (both use 32-bit words under goesm).
// Their Go bodies go through bits.Mul32 and bits.Add32, whose results are
// tuples; here each word product is taken as two exact float products.

const B32 = 4294967296, INV32 = 1 / B32, INV16 = 1 / 65536;

// mulAdd32 sets z[i] = x[i]*y + a[i] + carry for i < n (a may be null for
// zeros) and returns the final carry. a[i] and x[i] are read before z[i] is
// written, so z may alias them.
//
// The words are split with Math.floor and multiplications by powers of
// two, all exact: truncating a number past 2^31 to an integer (b & 0xffff,
// s >>> 0) and dividing are slower, and the carry from one word to the next
// waits on them.
function mulAdd32(
  za, zo, n, xa, xo, y,
  aa, ao, c,
) {
  const yl = y & 0xffff, yh = y >>> 16;
  for (let i = 0; i < n; i++) {
    const xi = xa[xo + i];
    // x*y = (bh*2^16 + bl)*2^16 + a with a, b < 2^48; c < 2^33, so s < 2^49.
    const a = xi * yl, b = xi * yh;
    const bh = Math.floor(b * INV16), bl = b - bh * 65536;
    const s = a + bl * 65536 + (aa === null ? 0 : aa[ao + i]) + c;
    const hi = Math.floor(s * INV32);
    za[zo + i] = s - hi * B32;
    c = bh + hi;
  }
  return c;
}

const sliceLen = (s) => (s === null ? 0 : s.$length);

// math/big.mulAddVWW_g(z, x []Word, y, r Word) (c Word): z = x*y + r.
export function native$math$big$mulAddVWW_g(z, x, y, r) {
  const n = sliceLen(z);
  if (sliceLen(x) !== n) panic(new Iface(tString, "mulAddVWW len"));
  if (n === 0) return r;
  return mulAdd32(z .$array, z .$offset, n, x .$array, x .$offset, y, null, 0, r);
}

// math/big.addMulVVWW_g(z, x, y []Word, m, a Word) (c Word): z = x + y*m + a.
export function native$math$big$addMulVVWW_g(z, x, y, m, a) {
  const n = sliceLen(z);
  if (sliceLen(x) !== n || sliceLen(y) !== n) panic(new Iface(tString, "addMulVVWW len"));
  if (n === 0) return a;
  return mulAdd32(z .$array, z .$offset, n, y .$array, y .$offset, m, x .$array, x .$offset, a);
}

// hexByte[b] is the byte b in two hexadecimal digits.
const hexByte = /* @__PURE__ */ Array.from({ length: 256 }, (_, b) => (b < 16 ? "0" : "") + b.toString(16));

// limbsBig returns the number whose little-endian uint32 limbs are s.
function limbsBig(s) {
  const n = sliceLen(s);
  if (n === 0) return 0n;
  const a = s .$array, o = s .$offset;
  let hex = "0x";
  for (let i = n - 1; i >= 0; i--) {
    const l = a[o + i];
    hex += hexByte[l >>> 24] + hexByte[(l >>> 16) & 0xff] + hexByte[(l >>> 8) & 0xff] + hexByte[l & 0xff];
  }
  return BigInt(hex);
}

// setLimbs writes v, which is below 2^(32 * len(s)), to the limbs of s.
function setLimbs(s, v) {
  const n = sliceLen(s);
  if (n === 0) return;
  const a = s .$array, o = s .$offset;
  const hex = v.toString(16).padStart(n * 8, "0");
  for (let i = 0, end = hex.length; i < n; i++, end -= 8) a[o + i] = parseInt(hex.slice(end - 8, end), 16);
}

// crypto/internal/fips140/bigmod.rrVarTime(rr, m []uint32): rr = 2^(64 *
// len(m)) mod m, the Montgomery constant of a public modulus
// (NewPublicModulus).
export function native$crypto$internal$fips140$bigmod$rrVarTime(rr, m) {
  setLimbs(rr, (1n << BigInt(64 * sliceLen(m))) % limbsBig(m));
}

// crypto/internal/fips140/bigmod.expVarTime(out, x []uint32, e uint, m
// []uint32): out = x^e mod m, for public values (ExpPublicVarTime). Like
// ExpShortVarTime, it squares and multiplies from the exponent's top bit,
// here on BigInts, and gives x for e = 0.
export function native$crypto$internal$fips140$bigmod$expVarTime(out, x, e, m) {
  const mod = limbsBig(m);
  const base = limbsBig(x) % mod;
  let r = base;
  const bits = e.toString(2);
  for (let i = 1; i < bits.length; i++) {
    r = (r * r) % mod;
    if (bits.charCodeAt(i) === 49) r = (r * base) % mod;
  }
  setLimbs(out, r);
}

// crypto/internal/fips140/bigmod.addMulVVW(z, x []uint32, y uint32)
// (carry uint32): z += x*y.
export function native$crypto$internal$fips140$bigmod$addMulVVW(z, x, y) {
  const n = sliceLen(z);
  if (n - 1 < 0 || n - 1 >= sliceLen(x)) runtimePanic(n - 1 < 0 ? `index out of range [${n - 1}]` : `index out of range [${n - 1}] with length ${sliceLen(x)}`);
  return mulAdd32(z .$array, z .$offset, n, x .$array, x .$offset, y, z .$array, z .$offset, 0);
}

// ---- crypto/internal/fips140/sha3 ----

// keccakF1600Generic(da *[200]byte) permutes the Keccak state, the 25
// little-endian 64-bit lanes of da. Go's body works on uint64 lanes, which
// are BigInts here; this does the same permutation on each lane's low and
// high 32 bits, so SHA-3 and SHAKE (and ML-KEM and ML-DSA, which use them)
// never touch a BigInt.
const keccakLo = /* @__PURE__ */ new Int32Array(25);
const keccakHi = /* @__PURE__ */ new Int32Array(25);
const keccakBLo = /* @__PURE__ */ new Int32Array(25);
const keccakBHi = /* @__PURE__ */ new Int32Array(25);
// The round constants' high and low halves.
const keccakRCHi = /* @__PURE__ */ Int32Array.of(
  0, 0, 0x80000000, 0x80000000, 0, 0, 0x80000000, 0x80000000, 0, 0, 0, 0,
  0, 0x80000000, 0x80000000, 0x80000000, 0x80000000, 0x80000000, 0, 0x80000000, 0x80000000, 0x80000000, 0, 0x80000000,
);
const keccakRCLo = /* @__PURE__ */ Int32Array.of(
  0x00000001, 0x00008082, 0x0000808a, 0x80008000, 0x0000808b, 0x80000001, 0x80008081, 0x00008009,
  0x0000008a, 0x00000088, 0x80008009, 0x8000000a, 0x8000808b, 0x0000008b, 0x00008089, 0x00008003,
  0x00008002, 0x00000080, 0x0000800a, 0x8000000a, 0x80008081, 0x00008080, 0x80000001, 0x80008008,
);
// The rotation of each lane (index x + 5y) and where ρ and π move it.
const keccakRot = /* @__PURE__ */ Int32Array.of(0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14);
const keccakPi = /* @__PURE__ */ (() => {
  const p = new Int32Array(25);
  for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) p[x + 5 * y] = y + 5 * ((2 * x + 3 * y) % 5);
  return p;
})();

export function native$crypto$internal$fips140$sha3$keccakF1600Generic(da) {
  const lo = keccakLo, hi = keccakHi, bLo = keccakBLo, bHi = keccakBHi;
  for (let i = 0, o = 0; i < 25; i++, o += 8) {
    lo[i] = da[o] | (da[o + 1] << 8) | (da[o + 2] << 16) | (da[o + 3] << 24);
    hi[i] = da[o + 4] | (da[o + 5] << 8) | (da[o + 6] << 16) | (da[o + 7] << 24);
  }
  for (let round = 0; round < 24; round++) {
    // θ: each lane takes the parity of two columns, one of them rotated by 1.
    for (let x = 0; x < 5; x++) {
      bLo[x] = lo[x] ^ lo[x + 5] ^ lo[x + 10] ^ lo[x + 15] ^ lo[x + 20];
      bHi[x] = hi[x] ^ hi[x + 5] ^ hi[x + 10] ^ hi[x + 15] ^ hi[x + 20];
    }
    for (let x = 0; x < 5; x++) {
      const pl = bLo[(x + 4) % 5], ph = bHi[(x + 4) % 5];
      const nl = bLo[(x + 1) % 5], nh = bHi[(x + 1) % 5];
      const dl = pl ^ ((nl << 1) | (nh >>> 31));
      const dh = ph ^ ((nh << 1) | (nl >>> 31));
      for (let y = 0; y < 25; y += 5) {
        lo[x + y] ^= dl;
        hi[x + y] ^= dh;
      }
    }
    // ρ and π: rotate each lane and move it.
    for (let i = 0; i < 25; i++) {
      const r = keccakRot[i], l = lo[i], h = hi[i], j = keccakPi[i];
      if (r === 0) {
        bLo[j] = l;
        bHi[j] = h;
      } else if (r < 32) {
        bLo[j] = (l << r) | (h >>> (32 - r));
        bHi[j] = (h << r) | (l >>> (32 - r));
      } else if (r === 32) {
        bLo[j] = h;
        bHi[j] = l;
      } else {
        const q = r - 32;
        bLo[j] = (h << q) | (l >>> (32 - q));
        bHi[j] = (l << q) | (h >>> (32 - q));
      }
    }
    // χ
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x++) {
        const a = x + y, b = ((x + 1) % 5) + y, c = ((x + 2) % 5) + y;
        lo[a] = bLo[a] ^ (~bLo[b] & bLo[c]);
        hi[a] = bHi[a] ^ (~bHi[b] & bHi[c]);
      }
    }
    // ι
    lo[0] ^= keccakRCLo[round];
    hi[0] ^= keccakRCHi[round];
  }
  for (let i = 0, o = 0; i < 25; i++, o += 8) {
    const l = lo[i], h = hi[i];
    da[o] = l & 0xff;
    da[o + 1] = (l >>> 8) & 0xff;
    da[o + 2] = (l >>> 16) & 0xff;
    da[o + 3] = l >>> 24;
    da[o + 4] = h & 0xff;
    da[o + 5] = (h >>> 8) & 0xff;
    da[o + 6] = (h >>> 16) & 0xff;
    da[o + 7] = h >>> 24;
  }
}

// ---- crypto/internal/fips140/mldsa ----

// The field arithmetic of ML-DSA (mod q = 8380417, Montgomery form with
// R = 2^32) forms uint64 products of uint32s, BigInts here. These are Go's
// functions with the products on 32-bit halves, exact for every uint32
// input, and without data-dependent branches, like Go's.
const mldsaQ = 8380417;
const mldsaQNegInv = 4236238847;
let mulHi = 0;
let mulLo = 0;

// mul32 sets mulHi and mulLo to the high and low 32 bits of a * b.
function mul32(a, b) {
  const al = a & 0xffff, ah = a >>> 16, bl = b & 0xffff, bh = b >>> 16;
  const ll = al * bl, lh = al * bh, hl = ah * bl;
  const mid = (ll >>> 16) + (lh & 0xffff) + (hl & 0xffff);
  mulLo = ((mid << 16) | (ll & 0xffff)) >>> 0;
  mulHi = (ah * bh + (lh >>> 16) + (hl >>> 16) + (mid >>> 16)) >>> 0;
}

// fieldReduceOnce(a uint32) fieldElement: a - q if a >= q, else a.
export function native$crypto$internal$fips140$mldsa$fieldReduceOnce(a) {
  const d = a - mldsaQ;
  return (d - Math.floor(d * 2.3283064365386963e-10) * mldsaQ) >>> 0;
}

// montgomeryReduce is fieldMontgomeryReduce(hi<<32 | lo).
function mldsaMontgomeryReduce(hi, lo) {
  const t = Math.imul(lo, mldsaQNegInv) >>> 0;
  mul32(t, mldsaQ);
  const carry = Math.floor((lo + mulLo) * 2.3283064365386963e-10);
  return native$crypto$internal$fips140$mldsa$fieldReduceOnce((hi + mulHi + carry) >>> 0);
}

export function native$crypto$internal$fips140$mldsa$fieldFromMontgomery(a) {
  return mldsaMontgomeryReduce(0, a);
}

export function native$crypto$internal$fips140$mldsa$fieldMontgomeryMul(a, b) {
  mul32(a, b);
  return mldsaMontgomeryReduce(mulHi, mulLo);
}

export function native$crypto$internal$fips140$mldsa$fieldMontgomeryMulSub(a, b, c) {
  mul32(a, (b - c + mldsaQ) >>> 0);
  return mldsaMontgomeryReduce(mulHi, mulLo);
}

export function native$crypto$internal$fips140$mldsa$fieldMontgomeryAddMul(a, b, c, d) {
  mul32(a, b);
  const h = mulHi, l = mulLo;
  mul32(c, d);
  const lo = l + mulLo;
  const carry = Math.floor(lo * 2.3283064365386963e-10);
  return mldsaMontgomeryReduce((h + mulHi + carry) >>> 0, lo >>> 0);
}

// ---- maps, slices ----

// maps.clone(m any) any: a shallow copy (keys and values are assigned, so
// aggregates are copied).
export function native$maps$clone(m) {
  if (m === null || m.v === null) return m;
  const src = m.v, t = m.t;
  const dst = new GoMap(src.keyType);
  for (const [k, v] of mapRange(src)) mapSet(dst, copy(t.key , k), copy(t.elem , v));
  return boxOf(t, dst);
}

// slices.overlaps compares element addresses in Go: here, backing arrays and
// index ranges.
export function native$slices$overlaps(_e, a, b) {
  return a !== null && b !== null && a.$length > 0 && b.$length > 0 && a.$array === b.$array &&
    a.$offset < b.$offset + b.$length && b.$offset < a.$offset + a.$length;
}

// ---- internal/abi ----

export function native$internal$abi$NoEscape(p) {
  return p;
}

export function native$internal$abi$Escape(_t, x) {
  return x;
}

// ---- internal/bytealg ----

export function native$internal$bytealg$IndexByte(b, c) {
  if (b === null) return -1;
  const a = b.$array, o = b.$offset;
  for (let i = 0; i < b.$length; i++) if (a[o + i] === c) return i;
  return -1;
}

export function native$internal$bytealg$IndexByteString(s, c) {
  return s.indexOf(String.fromCharCode(c));
}

export function native$internal$bytealg$Compare(x, y) {
  const lx = x === null ? 0 : x.$length, ly = y === null ? 0 : y.$length;
  for (let i = 0; i < Math.min(lx, ly); i++) {
    const a = x .$array[x .$offset + i], b = y .$array[y .$offset + i];
    if (a !== b) return a < b ? -1 : 1;
  }
  return lx === ly ? 0 : lx < ly ? -1 : 1;
}

// Strings hold one byte per UTF-16 code unit, so JS order is byte order.
export function native$internal$bytealg$abigen_runtime_cmpstring(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function native$internal$bytealg$MakeNoZero(n) {
  return makeSlice(n, n, () => 0);
}

// ---- sync/atomic ----
//
// Goroutines share one thread and never preempt each other, so the atomic
// operations are plain loads and stores through the pointer (a Cell or a
// field pointer: p.v).

const ld = (p) => p.v;
const st = (p, v) => { p.v = v; };
const swap = (p, v) => { const old = p.v; p.v = v; return old; };
const cas = (p, old, v) => {
  if (p.v !== old) return false;
  p.v = v;
  return true;
};
const add = (w) => (p, d) => (p.v = w(p.v + d));
const and = (w) => (p, m) => { const old = p.v; p.v = w(typeof old === "bigint" ? old & m : Number(BigInt(old) & BigInt(m))); return old; };
const or = (w) => (p, m) => { const old = p.v; p.v = w(typeof old === "bigint" ? old | m : Number(BigInt(old) | BigInt(m))); return old; };
const i32 = (x) => x | 0, u32 = (x) => x >>> 0, n64 = (x) => x;
const i64 = (x) => BigInt.asIntN(64, x), u64 = (x) => BigInt.asUintN(64, x);

export function native$sync$atomic$sameType(x, y) {
  return x.t === y.t;
}
export const native$sync$atomic$LoadInt32 = ld, native$sync$atomic$LoadInt64 = ld, native$sync$atomic$LoadUint32 = ld,
  native$sync$atomic$LoadUint64 = ld, native$sync$atomic$LoadUintptr = ld, native$sync$atomic$LoadPointer = ld;
export const native$sync$atomic$StoreInt32 = st, native$sync$atomic$StoreInt64 = st, native$sync$atomic$StoreUint32 = st,
  native$sync$atomic$StoreUint64 = st, native$sync$atomic$StoreUintptr = st, native$sync$atomic$StorePointer = st;
export const native$sync$atomic$SwapInt32 = swap, native$sync$atomic$SwapInt64 = swap, native$sync$atomic$SwapUint32 = swap,
  native$sync$atomic$SwapUint64 = swap, native$sync$atomic$SwapUintptr = swap, native$sync$atomic$SwapPointer = swap;
export const native$sync$atomic$CompareAndSwapInt32 = cas, native$sync$atomic$CompareAndSwapInt64 = cas,
  native$sync$atomic$CompareAndSwapUint32 = cas, native$sync$atomic$CompareAndSwapUint64 = cas,
  native$sync$atomic$CompareAndSwapUintptr = cas, native$sync$atomic$CompareAndSwapPointer = cas;
export const native$sync$atomic$AddInt32 = /* @__PURE__ */ add(i32), native$sync$atomic$AddUint32 = /* @__PURE__ */ add(u32),
  native$sync$atomic$AddInt64 = /* @__PURE__ */ add(i64), native$sync$atomic$AddUint64 = /* @__PURE__ */ add(u64), native$sync$atomic$AddUintptr = /* @__PURE__ */ add(n64);
export const native$sync$atomic$AndInt32 = /* @__PURE__ */ and(i32), native$sync$atomic$AndUint32 = /* @__PURE__ */ and(u32),
  native$sync$atomic$AndInt64 = /* @__PURE__ */ and(i64), native$sync$atomic$AndUint64 = /* @__PURE__ */ and(u64), native$sync$atomic$AndUintptr = /* @__PURE__ */ and(n64);
export const native$sync$atomic$OrInt32 = /* @__PURE__ */ or(i32), native$sync$atomic$OrUint32 = /* @__PURE__ */ or(u32),
  native$sync$atomic$OrInt64 = /* @__PURE__ */ or(i64), native$sync$atomic$OrUint64 = /* @__PURE__ */ or(u64), native$sync$atomic$OrUintptr = /* @__PURE__ */ or(n64);

// ---- internal/reflectlite ----
//
// A reflectlite *rtype is a runtime type descriptor; a Value's ptr is the JS
// value itself, or (flagAddr) a pointer to it.

export function native$internal$reflectlite$ifaceType(i) {
  return i === null ? null : i.t;
}

export function native$internal$reflectlite$ifaceValue(i) {
  return i === null ? null : i.v;
}

export function native$internal$reflectlite$asIface(x) {
  return x;
}

export function native$internal$reflectlite$typeName(t) {
  if (t.named) return typeArgsName(t);
  if (t.kind === Kind.UnsafePointer) return "Pointer";
  // Predeclared types are named; composite literal types are not.
  return t.kind <= Kind.Complex128 || t.kind === Kind.String ? t.str : "";
}

export function native$internal$reflectlite$typePkgPath(t) {
  if (t.kind === Kind.UnsafePointer) return "unsafe";
  return t.named ? t.pkgPath : "";
}

export const native$internal$reflectlite$typeSize = sizeOf;

export function native$internal$reflectlite$typeKind(t) {
  return t.kind;
}

export function native$internal$reflectlite$typeString(t) {
  return topString(t);
}

export function native$internal$reflectlite$typeComparable(t) {
  switch (t.kind) {
    case Kind.Slice: case Kind.Map: case Kind.Func:
      return false;
    case Kind.Array:
      return native$internal$reflectlite$typeComparable(t.elem );
    case Kind.Struct:
      return t.fields.every((f) => native$internal$reflectlite$typeComparable(f.type));
  }
  return true;
}

export function native$internal$reflectlite$typeElem(t) {
  return t.elem;
}

export function native$internal$reflectlite$implements(iface, t) {
  if (iface.kind !== Kind.Interface) return false;
  if (t.kind === Kind.Interface) {
    return iface.imethods.every((m) => t.imethods.some((n) => n.name === m.name && n.pkgPath === m.pkgPath && n.type === m.type));
  }
  return implementsIface(t, iface);
}

export function native$internal$reflectlite$directlyAssignable(dst, src) {
  if (dst === src) return true;
  if ((dst.named && src.named) || dst.kind !== src.kind) return false;
  if (dst.kind === Kind.Chan && src.dir === 3 && dst.elem === src.elem) return true;
  return dst.underlying === src.underlying;
}

export function native$internal$reflectlite$load(t, p) {
  return load(t, p);
}

export function native$internal$reflectlite$store(t, p, x) {
  store(t, p, x);
}

// convert returns x (of type src) as a value of type dst for assignment:
// boxed into an interface, and a copy for aggregates.
export function native$internal$reflectlite$convert(dst, src, x) {
  return dst.kind === Kind.Interface && src.kind !== Kind.Interface ? boxOf(src, copy(src, x)) : copy(src, x);
}

export function native$internal$reflectlite$length(t, x) {
  switch (t.kind) {
    case Kind.Array: return t.len;
    case Kind.Slice: return x === null ? 0 : x.$length;
    case Kind.String: return x.length;
    case Kind.Map: return mapLen(x);
    case Kind.Chan: return chanLen(x);
  }
  return 0;
}

// swapper swaps slice elements by value: aggregates are copied in place, so
// pointers to elements keep pointing at their slots.
export function native$internal$reflectlite$swapper(t, s) {
  const e = t.elem ;
  return (i, j) => {
    const n = s === null ? 0 : s.$length;
    if (i < 0 || i >= n) runtimePanic(`index out of range [${i}] with length ${n}`);
    if (j < 0 || j >= n) runtimePanic(`index out of range [${j}] with length ${n}`);
    const a = s .$array, o = s .$offset;
    if (isAggregate(e)) {
      const tmp = copy(e, a[o + i]);
      assign(e, a[o + i], a[o + j]);
      assign(e, a[o + j], tmp);
    } else {
      const tmp = a[o + i];
      a[o + i] = a[o + j];
      a[o + j] = tmp;
    }
  };
}

// ---- reflect ----
//
// Like reflectlite: a reflect *rtype is a runtime type descriptor and a
// Value's ptr is the JS value itself, or (flagAddr) a goesm pointer to it.
// int64 and uint64 cross as bigint, the other integers as numbers.

export const native$reflect$ifaceType = native$internal$reflectlite$ifaceType;
export const native$reflect$ifaceValue = native$internal$reflectlite$ifaceValue;
export const native$reflect$asIface = native$internal$reflectlite$asIface;
export const native$reflect$typeName = native$internal$reflectlite$typeName;
export const native$reflect$typePkgPath = native$internal$reflectlite$typePkgPath;
export const native$reflect$typeSize = sizeOf;
export const native$reflect$typeAlign = alignOf;
export const native$reflect$typeKind = native$internal$reflectlite$typeKind;
export const native$reflect$typeString = native$internal$reflectlite$typeString;
export const native$reflect$typeComparable = native$internal$reflectlite$typeComparable;
export const native$reflect$typeElem = native$internal$reflectlite$typeElem;
export const native$reflect$implements = native$internal$reflectlite$implements;
export const native$reflect$directlyAssignable = native$internal$reflectlite$directlyAssignable;
export const native$reflect$load = native$internal$reflectlite$load;
export const native$reflect$store = native$internal$reflectlite$store;
export const native$reflect$assignConvert = native$internal$reflectlite$convert;
export const native$reflect$length = native$internal$reflectlite$length;
export const native$reflect$swapper = native$internal$reflectlite$swapper;
export const native$reflect$copyValue = copy;
export const native$reflect$equal = equal;
export const native$reflect$newPtr = newPtr;

export function native$reflect$box(t, x) {
  return t.kind === Kind.Interface ? x : boxOf(t, copy(t, x));
}

export function native$reflect$typeKey(t) { return t.key; }
export function native$reflect$typeLen(t) { return t.len; }
export function native$reflect$typeNumField(t) { return t.fields.length; }
export function native$reflect$typeNumIn(t) { return t.params.length; }
export function native$reflect$typeIn(t, i) { return t.params[i]; }
export function native$reflect$typeNumOut(t) { return t.results.length; }
export function native$reflect$typeOut(t, i) { return t.results[i]; }
export function native$reflect$typeVariadic(t) { return t.variadic; }

// goesm numbers channel directions send 1, receive 2; reflect the reverse.
function chanDir(d) {
  return d === 1 ? 2 : d === 2 ? 1 : d;
}

export function native$reflect$typeChanDir(t) { return chanDir(t.dir); }

export function native$reflect$typeField(t, i) {
  let off = 0;
  for (let j = 0; j < i; j++) {
    const ft = t.fields[j].type;
    const a = alignOf(ft);
    off = Math.ceil(off / a) * a + sizeOf(ft);
  }
  const f = t.fields[i];
  const a = alignOf(f.type);
  off = Math.ceil(off / a) * a;
  return [f.name, f.pkgPath, f.type, f.tag, f.embedded, off];
}

const methodLists = new WeakMap();

// methodList is t's methods in reflect's order (by name): an interface's
// methods, or the exported methods of t's method set.
function methodList(t) {
  let ms = methodLists.get(t);
  if (ms === undefined) {
    ms = [];
    if (t.kind === Kind.Interface) {
      for (const m of t.imethods) ms.push({ name: m.name, pkgPath: m.pkgPath, type: m.type, key: methodKey(m.name, m.pkgPath) });
    } else {
      for (const [key, impl] of t.methods) {
        if (!key.includes(".")) ms.push({ name: key, pkgPath: "", type: impl.type, key });
      }
    }
    ms.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    methodLists.set(t, ms);
  }
  return ms;
}

export function native$reflect$typeNumMethod(t) { return methodList(t).length; }

export function native$reflect$typeMethod(t, i) {
  const m = methodList(t)[i];
  return [m.name, m.pkgPath, m.type];
}

export function native$reflect$methodValue(t, x, i) {
  const m = methodList(t)[i];
  if (t.kind === Kind.Interface) return (...a) => icall(x, m.key, ...a);
  const fn = t.methods.get(m.key) .fn;
  const recv = copy(t, x);
  return (...a) => fn(recv, ...a);
}

export function native$reflect$methodExpr(t, i) {
  const fn = t.methods.get(methodList(t)[i].key) .fn;
  return (r, ...a) => fn(r, ...a);
}

const isIntKind = (k) => k >= Kind.Int && k <= Kind.Uintptr;
const isFloatKind = (k) => k === Kind.Float32 || k === Kind.Float64;
const isComplexKind = (k) => k === Kind.Complex64 || k === Kind.Complex128;

export function native$reflect$convertible(dst, src) {
  if (native$internal$reflectlite$directlyAssignable(dst, src) || native$internal$reflectlite$implements(dst, src)) return true;
  const dk = dst.kind, sk = src.kind;
  if ((isIntKind(dk) || isFloatKind(dk)) && (isIntKind(sk) || isFloatKind(sk))) return true;
  if (isComplexKind(dk) && isComplexKind(sk)) return true;
  const plainElem = (t) => !t.elem .named || t.elem .pkgPath === "";
  if (dk === Kind.String) {
    if (isIntKind(sk)) return true;
    if (sk === Kind.Slice && plainElem(src) && (src.elem .kind === Kind.Uint8 || src.elem .kind === Kind.Int32)) return true;
  }
  if (sk === Kind.String && dk === Kind.Slice && plainElem(dst) && (dst.elem .kind === Kind.Uint8 || dst.elem .kind === Kind.Int32)) return true;
  if (sk === Kind.Slice && dk === Kind.Array && dst.elem === src.elem) return true;
  if (sk === Kind.Slice && dk === Kind.Pointer && dst.elem .kind === Kind.Array && dst.elem .elem === src.elem) return true;
  if (dst.underlying === src.underlying) return true;
  if (dk === Kind.Pointer && sk === Kind.Pointer && !dst.named && !src.named && dst.elem .underlying === src.elem .underlying) return true;
  return false;
}

export function native$reflect$convertValue(dst, src, x) {
  const dk = dst.kind, sk = src.kind;
  if (dk === Kind.Interface) return sk === Kind.Interface ? x : boxOf(src, copy(src, x));
  if (isIntKind(dk) && isIntKind(sk)) return intOf(dst, BigInt(x));
  if (isIntKind(dk) && isFloatKind(sk)) return intOf(dst, floatToBigInt(x));
  if (isFloatKind(dk) && (isIntKind(sk) || isFloatKind(sk))) {
    const f = Number(x);
    return dk === Kind.Float32 ? Math.fround(f) : f;
  }
  if (isComplexKind(dk) && isComplexKind(sk)) return dk === Kind.Complex64 ? c64(x) : x;
  if (dk === Kind.String) {
    if (isIntKind(sk)) {
      const r = BigInt(x);
      return encodeRune(r < 0n || r > 0x10ffffn ? 0xfffd : Number(r));
    }
    if (sk === Kind.Slice) return src.elem .kind === Kind.Int32 ? runesToString(x) : bytesToString(x);
    return x;
  }
  if (dk === Kind.Slice && sk === Kind.String) return dst.elem .kind === Kind.Int32 ? stringToRunes(x) : stringToBytes(x);
  if (dk === Kind.Array && sk === Kind.Slice) {
    const a = new Array(dst.len);
    for (let i = 0; i < dst.len; i++) a[i] = copy(dst.elem , x.$array[x.$offset + i]);
    return a;
  }
  if (dk === Kind.Pointer && sk === Kind.Slice) {
    if (x === null) return null;
    if (x.$array instanceof Uint8Array && x.$length >= dst.elem .len) return sliceToArrayPtr(x, dst.elem .len);
    if (x.$offset === 0 && x.$array.length === dst.elem .len) return x.$array;
    plainPanic("reflect: converting a slice to an array pointer that does not share its whole backing array is not supported by goesm");
  }
  return copy(src, x);
}

// intOf wraps the integer x to the width of integer type t.
function intOf(t, x) {
  switch (t.kind) {
    case Kind.Int64: return BigInt.asIntN(64, x);
    case Kind.Uint64: return BigInt.asUintN(64, x);
    case Kind.Int: return Number(BigInt.asIntN(64, x));
    case Kind.Uint: case Kind.Uintptr: return Number(BigInt.asUintN(64, x));
    case Kind.Int32: return Number(BigInt.asIntN(32, x));
    case Kind.Int16: return Number(BigInt.asIntN(16, x));
    case Kind.Int8: return Number(BigInt.asIntN(8, x));
    case Kind.Uint32: return Number(BigInt.asUintN(32, x));
    case Kind.Uint16: return Number(BigInt.asUintN(16, x));
    case Kind.Uint8: return Number(BigInt.asUintN(8, x));
  }
  return Number(x);
}

function floatToBigInt(f) {
  return Number.isFinite(f) ? BigInt(Math.trunc(f)) : 0n;
}

export function native$reflect$valueInt(_t, x) { return BigInt(x); }
export function native$reflect$valueUint(_t, x) { return BigInt(x); }
export function native$reflect$makeInt(t, x) { return intOf(t, x); }
export function native$reflect$makeUint(t, x) { return intOf(t, x); }

function identity(x) { return x; }
export const native$reflect$asBool = identity;
export const native$reflect$asFloat = identity;
export const native$reflect$asComplex = identity;
export const native$reflect$asString = identity;
export const native$reflect$asBytes = identity;
export const native$reflect$fromBool = identity;
export const native$reflect$fromFloat = identity;
export const native$reflect$fromComplex = identity;
export const native$reflect$fromString = identity;
export const native$reflect$fromBytes = identity;
export const native$reflect$fromUint8 = identity;

export function native$reflect$zero(t) { return t.zero(); }

export function native$reflect$isNil(x) { return x === null || x === undefined; }

export function native$reflect$capacity(t, x) {
  if (t.kind === Kind.Chan) return chanCap(x);
  return x === null ? 0 : x.$capacity;
}

export function native$reflect$fieldAddr(t, p, i) {
  const f = t.fields[i];
  if (p === null) runtimePanic("invalid memory address or nil pointer dereference");
  return isAggregate(f.type) ? p[f.prop] : fieldRef(p, f.prop);
}

export function native$reflect$fieldValue(t, x, i) {
  return x[t.fields[i].prop];
}

export function native$reflect$elemAddr(t, x, i) {
  const agg = isAggregate(t.elem );
  if (t.kind === Kind.Array) return agg ? x[i] : arrayElemRef(x, i);
  return agg ? x.$array[x.$offset + i] : sliceElemRef(x, i);
}

// canonPtr makes an addressable Value's pointer (fieldAddr, elemAddr) a Go
// pointer value with the identity &x has.
export const native$reflect$canonPtr = canonical;

export function native$reflect$elemValue(_t, x, i) { return x[i]; }

export function native$reflect$sliceValue(t, x, i, j, k) {
  return t.kind === Kind.Array ? sliceArray(x, i, j, k) : slice(x, i, j, k);
}

export function native$reflect$sameSlice(x, y) {
  return x === y || (x !== null && y !== null && x.$array === y.$array && x.$offset === y.$offset);
}

export function native$reflect$makeSlice(t, n, c) {
  return makeSlice(n, c, t.elem .zero);
}

export function native$reflect$appendValue(t, s, x) {
  return append(s, [x], t.elem .zero, t.elem );
}

export function native$reflect$grow(t, s, n) {
  const len = s === null ? 0 : s.$length;
  const zeros = new Array(n);
  for (let i = 0; i < n; i++) zeros[i] = t.elem .zero();
  const r = append(s, zeros, t.elem .zero, t.elem );
  return slice(r, 0, len, r .$capacity);
}

export function native$reflect$clearValue(t, x) {
  if (t.kind === Kind.Map) mapClear(x);
  else sliceClear(x, t.elem .zero, t.elem );
}

export function native$reflect$makeMap(t) { return makeMap(t.key ); }

export function native$reflect$mapIndex(m, k) {
  const v = mapLookup(m, k, () => undefined);
  return [v, $R.r1];
}

export function native$reflect$mapSet(m, k, x) { mapSet(m, k, x); }
export function native$reflect$mapDelete(m, k) { mapDelete(m, k); }

export function native$reflect$mapKeys(m) {
  const keys = [];
  for (const [k] of mapRange(m)) keys.push(k);
  return keys.length === 0 ? null : sliceLit(keys);
}

export function native$reflect$mapIter(m) { return mapRange(m); }

export function native$reflect$mapNext(it) {
  const r = it.next();
  return r.done ? [null, null, false] : [r.value[0], r.value[1], true];
}

export function native$reflect$makeChan(t, n) { return makeChan(n, t.elem .zero); }

export function native$reflect$trySend(ch, x) {
  return select([[ch, true, x]], true)[0] === 0;
}

export function native$reflect$tryRecv(ch) {
  const [i, v, ok] = select([[ch, false, undefined]], true);
  return i === 0 ? [v, ok, true] : [undefined, false, false];
}

export function native$reflect$chanClose(ch) { close(ch); }

export function native$reflect$callFunc(t, fn, args) {
  const a = args === null ? [] : args.$array.slice(args.$offset, args.$offset + args.$length);
  const r = fn(...a);
  if (r instanceof Promise) {
    plainPanic("reflect: Call of a function that blocks is not supported by goesm");
  }
  const n = t.results.length;
  return n === 0 ? null : sliceLit(n === 1 ? [r] : tuple(r, n));
}

export function native$reflect$makeFunc(t, impl) {
  const n = t.results.length;
  return (...a) => {
    const r = impl(sliceLit(a));
    if (n === 0) return undefined;
    const out = r .$array.slice(r .$offset, r .$offset + r .$length);
    return n === 1 ? out[0] : untuple(out);
  };
}

// pointerID stands in for an address: a stable number per object.
export function native$reflect$pointerID(t, x) {
  if (t.kind === Kind.Slice) {
    if (x === null) return 0;
    return addressOf(x.$array) + x.$offset * sizeOf(t.elem );
  }
  return addressOf(x);
}

export function native$reflect$unsafePointer(t, x) {
  if (t.kind === Kind.Slice) return sliceData(x, isAggregate(t.elem ));
  return x;
}

export const native$reflect$pointerAt = ptrAt;
export function native$reflect$ptrTo(t) { return ptrTo(t); }
export function native$reflect$sliceOf(t) { return sliceOf(t); }
export function native$reflect$mapOf(k, e) { return mapOf(k, e); }
export function native$reflect$arrayOf(n, e) { return arrayOf(e, n); }
export function native$reflect$chanOf(dir, e) { return chanOf(e, chanDir(dir)); }

export function native$reflect$funcOf(ins, outs, variadic) {
  const arr = (s) => (s === null ? [] : s.$array.slice(s.$offset, s.$offset + s.$length));
  return funcOf(arr(ins), arr(outs), variadic);
}

// ---- syscall/js ----
//
// goesm's syscall/js (internal/natives/goroot/syscall/js) holds JavaScript
// values as they are. Go's nil (the zero Value) is undefined, so JavaScript
// null needs a sentinel (jsNull, toRef and fromRef in interop.ts).

// jsArgs converts the arguments of Value.Call, Invoke and New as js.ValueOf
// does: the common ones here, the others through valueOf (Go's ValueOf).
// ValueOf matches the predeclared types only, not types defined from them.
function jsArgs(args, valueOf) {
  const n = args === null ? 0 : args.$length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = args .$array[args .$offset + i];
    if (x === null) {
      out[i] = null;
      continue;
    }
    const t = x.t;
    if (t === tInt || t === tFloat64 || t === tBool || t === tInt32 || t === tUint8 || t === tUint || t === tFloat32 ||
      t === tInt8 || t === tInt16 || t === tUint16 || t === tUint32) {
      out[i] = x.v;
    } else if (t === tString) {
      out[i] = toJSString(x.v);
    } else if (t.name === "Value" && t.pkgPath === "syscall/js") {
      out[i] = fromRef(x.v.ref);
    } else {
      out[i] = fromRef(valueOf(x));
    }
  }
  return out;
}

// A JavaScript exception becomes a js.Error; a Go panic or Goexit raised by
// Go code called back from JavaScript keeps unwinding.
function jsThrown(e) {
  if (e instanceof GoPanic || e instanceof Goexit || e instanceof ProgramExit) throw e;
  return [toRef(e), false];
}

export function native$syscall$js$nullRef() {
  return jsNull;
}

export function native$syscall$js$globalRef() {
  return globalThis;
}

export function native$syscall$js$boolVal(b) {
  return b;
}

export function native$syscall$js$floatVal(f) {
  return f;
}

export function native$syscall$js$stringVal(s) {
  return toJSString(s);
}

export function native$syscall$js$valueEqual(v, w) {
  return fromRef(v) === fromRef(w);
}

export function native$syscall$js$valueIsNaN(v) {
  return typeof v === "number" && v !== v;
}

export function native$syscall$js$valueType(v) {
  const x = fromRef(v);
  if (x === undefined) return 0;
  if (x === null) return 1;
  switch (typeof x) {
    case "boolean": return 2;
    case "number": return 3;
    case "string": return 4;
    case "symbol": return 5;
    case "function": return 7;
  }
  return 6; // objects and bigints, as in wasm_exec.js
}

export function native$syscall$js$valueGet(v, p) {
  return native$syscall$js$valueGetJS(v, toJSString(p));
}

export function native$syscall$js$valueGetJS(v, name) {
  return toRef(fromRef(v)[name]);
}

export function native$syscall$js$valueSet(v, p, x) {
  Reflect.set(fromRef(v), toJSString(p), fromRef(x));
}

export function native$syscall$js$valueDelete(v, p) {
  Reflect.deleteProperty(fromRef(v), toJSString(p));
}

export function native$syscall$js$valueIndex(v, i) {
  return toRef(fromRef(v)[i]);
}

export function native$syscall$js$valueSetIndex(v, i, x) {
  Reflect.set(fromRef(v), i, fromRef(x));
}

// x is a JavaScript value (Value.setJS, setIndexJS).
export function native$syscall$js$valueSetJS(v, name, x) {
  setProperty(fromRef(v), name, x);
}

export function native$syscall$js$valueSetIndexJS(v, i, x) {
  const o = fromRef(v);
  try {
    o[i] = x;
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    Reflect.set(o, i, x);
  }
}

// setProperty sets o[k] = x as Value.Set does (valueSetIndexJS is the same
// for indices, kept apart so that each stays monomorphic), which ignores an assignment
// that fails (a read-only property, a frozen object, a Proxy whose set trap
// returns false) as Reflect.set does. An assignment is several times faster
// than Reflect.set, but in strict code it throws a TypeError for those, so
// Reflect.set makes the assignment again then; a setter that threw the
// TypeError throws it again from there.
function setProperty(o, k, x) {
  try {
    o[k] = x;
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    Reflect.set(o, k, x);
  }
}

export function native$syscall$js$valueLength(v) {
  return Number(fromRef(v).length);
}

// Value.Call calls a method of any value but undefined and null, a
// primitive's being its wrapper object's, as in JavaScript; Go's syscall/js
// panics with a ValueError for primitives.
export function native$syscall$js$valueCall(v, m, args, valueOf) {
  const a = jsArgs(args, valueOf);
  try {
    const o = fromRef(v);
    if (o == null) return [undefined, false];
    const f = native$syscall$js$valueGet(v, m);
    return [toRef(Reflect.apply(fromRef(f), o, a)), true];
  } catch (e) {
    return jsThrown(e);
  }
}

export function native$syscall$js$valueInvoke(v, args, valueOf) {
  const a = jsArgs(args, valueOf);
  try {
    return [toRef(Reflect.apply(fromRef(v), undefined, a)), true];
  } catch (e) {
    return jsThrown(e);
  }
}

export function native$syscall$js$valueNew(v, args, valueOf) {
  const a = jsArgs(args, valueOf);
  try {
    return [toRef(Reflect.construct(fromRef(v), a)), true];
  } catch (e) {
    return jsThrown(e);
  }
}

// The arguments of these are a JavaScript array of JavaScript values
// (Value.callJS, invokeJS and newJS).
export function native$syscall$js$valueCallJS(v, name, args) {
  try {
    const o = fromRef(v);
    if (o == null) return [undefined, false];
    const f = o[name];
    return [toRef(Reflect.apply(f, o, args)), true];
  } catch (e) {
    return jsThrown(e);
  }
}

export function native$syscall$js$valueInvokeJS(v, args) {
  try {
    return [toRef(Reflect.apply(fromRef(v), undefined, args)), true];
  } catch (e) {
    return jsThrown(e);
  }
}

export function native$syscall$js$valueNewJS(v, args) {
  try {
    return [toRef(Reflect.construct(fromRef(v), args)), true];
  } catch (e) {
    return jsThrown(e);
  }
}

export function native$syscall$js$valueFloat(v) {
  return v;
}

export function native$syscall$js$valueTruthy(v) {
  return !!fromRef(v);
}

export function native$syscall$js$valueString(v) {
  return fromJSString(String(fromRef(v)));
}

export function native$syscall$js$valueInstanceOf(v, t) {
  return fromRef(v) instanceof fromRef(t);
}

function isByteArray(x) {
  return x instanceof Uint8Array || x instanceof Uint8ClampedArray;
}

export function native$syscall$js$copyBytesToGo(dst, src) {
  const a = fromRef(src);
  if (!isByteArray(a)) return [0, false];
  const n = Math.min(dst === null ? 0 : dst.$length, a.length);
  for (let i = 0; i < n; i++) dst .$array[dst .$offset + i] = a[i];
  return [n, true];
}

export function native$syscall$js$copyBytesToJS(dst, src) {
  const a = fromRef(dst);
  if (!isByteArray(a)) return [0, false];
  const n = Math.min(a.length, src === null ? 0 : src.$length);
  for (let i = 0; i < n; i++) a[i] = src .$array[src .$offset + i];
  return [n, true];
}

// fn returns its result as a one-element slice, so a js.Value holding a
// Promise is told apart from the Promise of a Go function that blocks: the
// former is returned to JavaScript as it is, with its own resolution.
export function native$syscall$js$makeFunc(
  fn,
  value,
  args,
  result,
) {
  const out = (x) => fromRef(result(x));
  return function (...a) {
    const refs = a.map(toRef);
    let r;
    try {
      r = fn(value(toRef(this)), args(new Slice(refs, 0, refs.length, refs.length)));
    } catch (e) {
      throw goThrown(e); // a nil dereference is a TypeError until here
    }
    // A Go function that blocks was lowered to an async function; one that
    // does not returns its result as is.
    return r instanceof Promise ? r.then(out, (e) => { throw goThrown(e); }) : out(r);
  };
}

// ---- the host's fs and process, for package syscall ----
//
// Package syscall reaches files through an fs object with Node's callback
// API, which Go's wasm_exec.js puts in globalThis.fs. goesm hands package
// syscall its own (patch/syscall/fs_js.go), even if the host has a global fs
// (as wasm_exec.js users set up): it calls back before returning, which lets
// goesm lower syscall.fsCall as synchronous (internal/natives: syncFuncs), so
// writing to os.Stdout does not make callers async. A host fs with Node's
// asynchronous callbacks would break that.

function enosys() {
  const err = new Error("not implemented");
  (err).code = "ENOSYS";
  return err;
}

const fsCalls = [
  "open", "close", "read", "write", "fstat", "stat", "lstat", "readdir", "mkdir", "unlink", "rmdir",
  "chmod", "fchmod", "chown", "fchown", "lchown", "utimes", "rename", "truncate", "ftruncate",
  "readlink", "link", "symlink", "fsync",
];

let theFS = null;

// hostValue gives package syscall the host's fs, process and path
// (patch/syscall/fs_js.go). v is the js.Value to set.
export function native$syscall$hostValue(v, name) {
  v.ref = toRef(name === "fs" ? hostFS() : name === "path" ? hostPath() : name === "Uint8Array" ? Uint8Array : (globalThis).process ?? hostProcess());
}
export function native$syscall$hostFlag(name) {
  const c = hostFS().constants[name];
  return typeof c === "number" ? c : -1;
}

// hostPath is node:path for syscall's jsPath.resolve, as wasm_exec_node.js
// provides it; without one (browsers) paths stay as they are.
function hostPath() {
  return hostBuiltin("path") ?? { resolve: (p) => p };
}

function hostFS() {
  if (theFS === null) {
    const fs = hostNodeFS();
    theFS = fs ? nodeFS(fs) : consoleFS();
  }
  return theFS;
}

// nodeFS adapts the synchronous API of node:fs (Node, Bun, Deno) to the
// callback API.
function nodeFS(fs) {
  const shim = { constants: fs.constants };
  for (const name of fsCalls) {
    shim[name] = (...args) => {
      const cb = args.pop();
      // Integer flags and modes reach here as numbers that JavaScriptCore
      // may hold as doubles, which Bun's fs rejects ("The value of "flags"
      // is out of range") once the code is optimized.
      if (name === "open") {
        args[1] |= 0;
        args[2] |= 0;
      } else if (name === "mkdir" || name === "chmod" || name === "fchmod") {
        args[1] |= 0;
      }
      let r;
      try {
        r = name === "write" ? writeSyncAll(fs, args[0], args[1], args[2], args[3], args[4]) : fs[name + "Sync"](...args);
      } catch (e) {
        cb(e);
        return;
      }
      cb(null, r);
    };
  }
  return shim;
}

// consoleFS is a browser's file system: as in wasm_exec.js, standard output
// and standard error go to the console line by line, and everything else
// fails with ENOSYS.
function consoleFS() {
  const shim = {
    constants: { O_WRONLY: -1, O_RDWR: -1, O_CREAT: -1, O_TRUNC: -1, O_APPEND: -1, O_EXCL: -1, O_DIRECTORY: -1 },
    write(fd, buf, off, len, pos, cb) {
      if ((fd !== 1 && fd !== 2) || pos !== null) {
        cb(enosys());
        return;
      }
      writeConsole(fd, buf.subarray(off, off + len));
      cb(null, len);
    },
  };
  for (const name of fsCalls) {
    if (!(name in shim)) shim[name] = (...args) => args[args.length - 1](enosys());
  }
  return shim;
}

let theProcess = null;

function hostProcess() {
  theProcess ??= {
    getuid: () => -1, getgid: () => -1, geteuid: () => -1, getegid: () => -1,
    getgroups: () => { throw enosys(); },
    pid: -1, ppid: -1,
    umask: () => { throw enosys(); },
    cwd: () => { throw enosys(); },
    chdir: () => { throw enosys(); },
  };
  return theProcess;
}

// ---- syscall and os: the process ----

const gproc = (globalThis).process;

function goStrings(xs) {
  const a = xs.map(fromJSString);
  return new Slice(a, 0, a.length, a.length);
}

// The environment is the host's at start-up; package syscall keeps its own
// copy, so Setenv does not change the host's.
export function native$syscall$runtime_envs() {
  const env = gproc?.env;
  return goStrings(env ? Object.keys(env).map((k) => k + "=" + env[k]) : []);
}

export function native$syscall$runtimeSetenv(_k, _v) {}
export function native$syscall$runtimeUnsetenv(_k) {}
export function native$syscall$runtimeClearenv() {}

// fmt's printStd (patch fmt/print.go): Print and Println without os.File.
export function native$fmt$writeStd(fd, s) {
  try {
    writeStd(fd, s);
    return "";
  } catch (e) {
    return e?.code === "EBADF" ? "file already closed" : String(e?.message ?? e);
  }
}

// ---- internal/godebug and runtime/debug ----

// GODEBUG settings come from the host's environment at start-up; goesm has
// no default GODEBUG of its own, and no runtime metrics.
export function native$internal$godebug$writeStderr(b) {
  if (b === null) return;
  let s = "";
  for (let i = 0; i < b.$length; i++) s += String.fromCharCode(b.$array[b.$offset + i]);
  writeStd(2, s);
}
// crypto/internal/fips140's service indicator and crypto/fips140's bypass
// flag are per-goroutine in gc; goroutines never run in parallel here, and
// both are only set and read within one synchronous call.
let fipsIndicator = 0, fipsBypass = false;
export function native$crypto$internal$fips140$getIndicator() { return fipsIndicator; }
export function native$crypto$internal$fips140$setIndicator(x) { fipsIndicator = x; }
export function native$crypto$internal$fips140$fatal(msg) {
  writeStd(2, "fatal error: " + msg + "\n");
  return exitProcess(2);
}
export function native$crypto$internal$fips140$alias$AnyOverlap(x, y) {
  return x !== null && y !== null && x.$length > 0 && y.$length > 0 && x.$array === y.$array &&
    x.$offset < y.$offset + y.$length && y.$offset < x.$offset + x.$length;
}
export const native$vendor$golang$org$x$crypto$internal$alias$AnyOverlap = native$crypto$internal$fips140$alias$AnyOverlap;
// weak pointers: a weak handle per pointer (weak.Make(p) == weak.Make(p)),
// holding a WeakRef where the host has one.
const weakHandles = new WeakMap();
export function native$weak$runtime_registerWeakPointer(p) {
  let h = weakHandles.get(p);
  if (h === undefined) {
    const W = (globalThis).WeakRef;
    h = { ref: W ? new W(p) : { deref: () => p } };
    weakHandles.set(p, h);
  }
  return h;
}
export function native$weak$runtime_makeStrongFromWeak(h) {
  return h.ref.deref() ?? null;
}

// crypto/internal/boring/sig's markers are empty assembly functions that
// only label the binary.
export function native$crypto$internal$boring$sig$BoringCrypto() {}
export function native$crypto$internal$boring$sig$FIPSOnly() {}
export function native$crypto$internal$boring$sig$StandardCrypto() {}
export function native$crypto$fips140$setBypass() { fipsBypass = true; }
export function native$crypto$fips140$isBypassed() { return fipsBypass; }
export function native$crypto$fips140$unsetBypass() { fipsBypass = false; }
export function native$internal$godebug$setUpdate(update) {
  update(fromJSString(""), fromJSString(gproc?.env?.GODEBUG ?? ""));
}
export function native$internal$godebug$registerMetric(_name, _read) {}
export function native$internal$godebug$setNewIncNonDefault(_f) {}

// The runtime/debug knobs have nothing to tune in a JS host: each setter
// records its value and returns the previous one.
const debugKnobs = { gcPercent: 100, maxStack: 1000000000, panicOnFault: false, maxThreads: 10000, memoryLimit: 0x7fffffffffffffffn };
export function native$runtime$debug$setGCPercent(p) {
  const old = debugKnobs.gcPercent;
  debugKnobs.gcPercent = p;
  return old;
}
export function native$runtime$debug$setMaxStack(n) {
  const old = debugKnobs.maxStack;
  debugKnobs.maxStack = n;
  return old;
}
export function native$runtime$debug$setPanicOnFault(b) {
  const old = debugKnobs.panicOnFault;
  debugKnobs.panicOnFault = b;
  return old;
}
export function native$runtime$debug$setMaxThreads(n) {
  const old = debugKnobs.maxThreads;
  debugKnobs.maxThreads = n;
  return old;
}
export function native$runtime$debug$setMemoryLimit(n) {
  const old = debugKnobs.memoryLimit;
  if (n >= 0n) debugKnobs.memoryLimit = n; // a negative limit only reads it
  return old;
}
// No garbage collection has run: the pause history is empty, and the last
// GC time, GC count and total pause (the three values after it) are zero.
export function native$runtime$debug$readGCStats(pauses) {
  pauses.v = new Slice([0n, 0n, 0n], 0, 3, 3);
}
export function native$runtime$debug$freeOSMemory() {}
export function native$runtime$debug$SetTraceback(_level) {}
export function native$runtime$debug$WriteHeapDump(_fd) {}
export function native$runtime$debug$modinfo() {
  return fromJSString("");
}

export function native$syscall$Getpagesize() {
  return 65536;
}

export function native$syscall$Exit(code) {
  return exitProcess(code);
}

export function native$syscall$now() {
  const [sec, nsec] = wallNow();
  return [sec, nsec];
}

// os.Args: the program (the script) and its arguments, as with go run.
export function native$os$runtime_args() {
  const argv = gproc?.argv;
  return goStrings(Array.isArray(argv) && argv.length > 1 ? argv.slice(1) : ["js"]);
}

export function native$os$hostExecutable() {
  const script = gproc?.argv?.[1];
  return typeof script === "string" && /^(\/|[A-Za-z]:[\\/])/.test(script) ? fromJSString(script) : "";
}

// net/http: the receiver of a (*net.Dialer).Dial or DialContext method
// value, which goesm marks (dialerMethods in internal/lower), or nil.
export function native$net$http$dialerOf(dial) {
  return dial?.$dialer ?? null;
}
export const native$net$http$dialerOfContext = native$net$http$dialerOf;

// net/http's server on the host (runtime/src/http.ts): hostSetServer
// receives the js.Func of hostServeJS, hostHandlerOf unwraps the Handler
// the runtime passes it, and hostListen starts the host's server.
export function native$net$http$hostSetServer(f) {
  setHTTPServer(fromRef(f.Value.ref));
  return true;
}

export function native$net$http$hostHandlerOf(v) {
  return fromRef(v.ref);
}

export function native$net$http$hostListen(
  id, host, port, h,
  listening, done,
) {
  return hostListen(id, toJSString(host), port, h, (ip, p) => listening(fromJSString(ip), p),
    (err) => done(err === undefined ? "" : fromJSString(err.message ?? String(err))));
}

export function native$os$runtime_beforeExit(_code) {}
export function native$os$sigpipe() {}

// os/signal: the host signals of syscall.Signal (GOOS=js numbers them
// SIGCHLD=1, SIGINT, SIGKILL, SIGTRAP, SIGQUIT, SIGTERM), heard through
// process.on, which also keeps them from terminating the process.
const signalNames = ["", "SIGCHLD", "SIGINT", "SIGKILL", "SIGTRAP", "SIGQUIT", "SIGTERM"];
const signalListeners = new Map();

export function native$os$signal$hostSignal(sig, on, deliver) {
  const name = signalNames[sig];
  if (!name || typeof gproc?.on !== "function") return;
  const old = signalListeners.get(sig);
  if (old !== undefined) {
    gproc.off(name, old);
    signalListeners.delete(sig);
  }
  if (!on || deliver === null) return;
  const listener = () => { go(deliver, [sig]); };
  try {
    gproc.on(name, listener);
    signalListeners.set(sig, listener);
  } catch {
    // A signal the host cannot handle (SIGKILL), as with the gc runtime.
  }
}

// runtime.rand, which packages reach by linkname: random uint64s from the
// host's CSPRNG, drawn a block at a time.
const randBuf = /* @__PURE__ */ new BigUint64Array(64);
let randPos = randBuf.length;
function runtimeRand() {
  if (randPos === randBuf.length) {
    const c = (globalThis).crypto;
    if (c?.getRandomValues) c.getRandomValues(randBuf);
    else for (let i = 0; i < randBuf.length; i++) randBuf[i] = (BigInt(Math.floor(Math.random() * 2 ** 32)) << 32n) | BigInt(Math.floor(Math.random() * 2 ** 32));
    randPos = 0;
  }
  return randBuf[randPos++];
}

// crypto/rand reads the host's CSPRNG (Crypto.getRandomValues) in blocks of
// at most 64 KiB.
export function native$crypto$internal$sysrand$getRandomValues(b) {
  if (b === null || b.$length === 0) return;
  const c = (globalThis).crypto;
  if (!c?.getRandomValues) runtimePanic("crypto/rand: the host has no crypto.getRandomValues");
  const buf = new Uint8Array(b.$length);
  c.getRandomValues(buf);
  for (let i = 0; i < buf.length; i++) b.$array[b.$offset + i] = buf[i];
}

export function native$crypto$internal$sysrand$fatal(msg) {
  writeStd(2, "fatal error: " + msg + "\n");
  return exitProcess(2);
}
// hash/maphash's hashes (runtime.memhash and the map hashers in gc): two
// 32-bit MurmurHash3 lanes seeded with the two halves of the seed. Go strings
// are byte strings, so a string and its bytes hash alike.
function murmurRound(h, k) {
  k = Math.imul(k, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  h ^= Math.imul(k, 0x1b873593);
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}
function murmurFinal(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return h ^ (h >>> 16);
}
function hash64(n, at, seed) {
  let h1 = Number(seed & 0xffffffffn) | 0, h2 = Number(seed >> 32n) | 0;
  let i = 0;
  for (; i + 4 <= n; i += 4) {
    const k = at(i) | (at(i + 1) << 8) | (at(i + 2) << 16) | (at(i + 3) << 24);
    h1 = murmurRound(h1, k);
    h2 = murmurRound(h2, k ^ 0x5bd1e995);
  }
  let k = 0;
  for (let j = 0; i < n; i++, j += 8) k |= at(i) << j;
  h1 = murmurRound(h1 ^ n, k);
  h2 = murmurRound(h2 ^ n, k ^ 0x5bd1e995);
  h1 = (h1 + h2) | 0;
  h2 = (h2 + h1) | 0;
  h1 = murmurFinal(h1);
  h2 = murmurFinal(h2);
  h1 = (h1 + h2) | 0;
  h2 = (h2 + h1) | 0;
  return (BigInt(h2 >>> 0) << 32n) | BigInt(h1 >>> 0);
}
export function native$hash$maphash$hashBytes(b, seed) {
  const a = b.$array, off = b.$offset;
  return hash64(b.$length, (i) => a[off + i], seed);
}
export function native$hash$maphash$hashString(s, seed) {
  return hash64(s.length, (i) => s.charCodeAt(i), seed);
}
export function native$hash$maphash$hashComparable(v, seed) {
  const s = ifaceKeyString(v);
  return hash64(s.length, (i) => s.charCodeAt(i), seed);
}

export const native$os$runtime_rand = runtimeRand;
export const native$math$rand$runtime_rand = runtimeRand;
export const native$math$rand$v2$runtime_rand = runtimeRand;
export const native$hash$maphash$runtime_rand = runtimeRand;
export const native$net$runtime_rand = runtimeRand;
export const native$unique$runtime_rand = runtimeRand;
export const native$internal$sync$runtime_rand = runtimeRand;

// ---- internal/poll ----
//
// goesm's file I/O is synchronous, so the fd mutex is never contended.

export function native$internal$poll$runtime_Semacquire(sema) {
  if (sema.v === 0) runtimePanic("goesm: internal/poll semaphore would block");
  sema.v--;
}

export function native$internal$poll$runtime_Semrelease(sema) {
  sema.v++;
}

// ---- time: clocks ----
//
// The wall clock is Date.now, refined below the millisecond by
// performance.timeOrigin + performance.now while the two agree (the host's
// clock was not set since); the monotonic clock is performance.now, in
// nanoseconds since the program started.

const perf = (globalThis).performance;
const monoStart = perf ? perf.now() : Date.now();

function monoNanos() {
  return BigInt(Math.round(((perf ? perf.now() : Date.now()) - monoStart) * 1e6) + 1);
}

function wallNow() {
  let ms = Date.now();
  if (perf && typeof perf.timeOrigin === "number") {
    const precise = perf.timeOrigin + perf.now();
    if (Math.abs(precise - ms) < 1) ms = precise;
  }
  const sec = Math.floor(ms / 1000);
  return [BigInt(sec), Math.min(Math.round((ms - sec * 1000) * 1e6), 999999999), monoNanos()];
}

export const native$time$now = wallNow;
export const native$time$runtimeNow = wallNow;
export const native$time$runtimeNano = monoNanos;

// time.localOffset (internal/natives/patch/time/zoneinfo_js.go).
export function native$time$localOffset() {
  return -new Date().getTimezoneOffset();
}

// time.localOffsetAt (internal/natives/patch/time/zoneinfo.go), in seconds:
// the host's offset at a Unix time, 0 outside the range of a Date.
export function native$time$localOffsetAt(sec) {
  return -Math.round(new Date(Number(sec) * 1000).getTimezoneOffset()) * 60 || 0;
}

// ---- time: timers ----
//
// time's timers (internal/natives/patch/time) are armed on the host's
// setTimeout. A pending timer keeps Node and Bun running, so a goroutine
// waiting for one is not a deadlock, as in Go.

const hostTimers = new Map();
let nextTimerID = 1;
const maxDelay = 2 ** 31 - 1; // setTimeout's limit, in milliseconds

export function native$time$armTimer(when, period, fire) {
  const id = nextTimerID++;
  let target = when;
  const arm = () => {
    const ms = Number(target - monoNanos()) / 1e6;
    hostTimers.set(id, setTimeout(run, Math.min(Math.max(ms, 0), maxDelay)));
  };
  const run = () => {
    const delta = monoNanos() - target;
    if (delta < 0n) return arm(); // a delay beyond setTimeout's limit
    if (period > 0n) {
      target += period * (delta / period + 1n); // drop missed ticks
      arm();
    } else {
      hostTimers.delete(id);
    }
    go(fire, [delta]);
  };
  arm();
  return id;
}

export function native$time$disarmTimer(id) {
  clearTimeout(hostTimers.get(id));
  hostTimers.delete(id);
}

export function native$time$runtimeIsBubbled() {
  return false;
}
