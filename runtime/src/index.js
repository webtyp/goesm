// @goesm/runtime: the semantic support library for TypeScript lowered from Go.
//
// Generated code imports this module as `$rt`. The runtime only implements Go
// semantics that JS does not have natively; it never decides Go typing
// questions, which goesm settles at compile time with go/types.

export * from "./types.js";
export * from "./results.js";
export * from "./iface.js";
export * from "./panic.js";
export * from "./slice.js";
export * from "./map.js";
export * from "./ptr.js";
export * from "./string.js";
export * from "./int.js";
export * from "./chan.js";
export * from "./interop.js";
export * from "./complex.js";
export * from "./host.js";
export * from "./print.js";
export * from "./unsafe.js";
export { errText, fmtF, fmtFloatF, fmtNumberInt, fmtShortest, plainErr, quoteText } from "./fmt.js";

export * from "./http.js";
