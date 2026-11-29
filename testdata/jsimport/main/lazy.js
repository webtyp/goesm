// Imported dynamically by the lazy //goesm:import directives of promises.go.
(globalThis).lazyLoaded = true;

export const name = "lazy";

export function twice(n) {
  return 2 * n;
}

export async function later(s) {
  await new Promise((r) => setTimeout(r, 1));
  return s + "!";
}
