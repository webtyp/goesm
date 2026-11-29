// Functions the Go program imports with //goesm:import.

export function greet(name) {
  return `こんにちは、${name}さん`;
}

export function sum(xs) {
  return xs.reduce((a, b) => a + b, 0);
}

export function describe(item) {
  return `${item.name}: ${item.price} [${(item.tags ?? []).join(",")}]`;
}

export function makeItems(n) {
  return Array.from({ length: n }, (_, i) => ({ name: `item${i}`, price: (i + 1) * 100, tags: i % 2 ? ["odd"] : null }));
}

export function parsePrice(s) {
  const n = Number(s);
  if (Number.isNaN(n)) throw new Error(`not a price: ${s}`);
  return n;
}

export function mustBePositive(n) {
  if (n <= 0) throw new RangeError(`${n} is not positive`);
}

export async function later(ms, v) {
  await new Promise((r) => setTimeout(r, ms));
  return v + "!";
}

export async function rejectLater() {
  await new Promise((r) => setTimeout(r, 1));
  throw new Error("rejected");
}

export function mapStrings(xs, f) {
  return xs.map((x, i) => f(x, i));
}

export function join(sep, ...parts) {
  return parts.map(String).join(sep);
}

export function bytes(n) {
  return Uint8Array.from({ length: n }, (_, i) => i * 3);
}

export function byteSum(b) {
  return b.reduce((a, x) => a + x, 0);
}

export function big(x) {
  return x * 2n;
}

export function divmod(a, b) {
  return [Math.floor(a / b), a % b];
}

export function counts(words) {
  const m = {};
  for (const w of words) m[w] = (m[w] ?? 0) + 1;
  return m;
}

export function decode(s) {
  return JSON.parse(s);
}

export class Counter {
  n = 0;
  add(d) {
    return (this.n += d);
  }
}

export const VERSION = "1.2.3";

export default function shout(s) {
  return s.toUpperCase();
}

export function stringify(v) {
  return JSON.stringify(v);
}

export function keys(m) {
  return Object.keys(m).sort().join(",") + " " + (Object.getPrototypeOf(m) === Object.prototype);
}

export function throwValue(v) {
  throw v;
}

export function nullable(n) {
  return n === null ? null : `n=${n}`;
}

export function optional(on) {
  return on ? { note: "あり", n: 1.5 } : { note: null };
}

export function nextDay(d) {
  return new Date(d.getTime() + 24 * 60 * 60 * 1000);
}

export function isoDates(ts, at) {
  return ts.map((d) => d.toISOString()).join(" ") + " " + JSON.stringify(at);
}

export function restamp(s) {
  return { Time: new Date(s.Time.getTime() + 1000), Name: s.Name + "!" };
}
