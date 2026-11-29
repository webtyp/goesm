<img src="docs/img/badges.svg">

# goesm

Compiles a Go `main` package into **one ES module**, without WebAssembly. webtyp uses it for the page (`web/browser`) and the Cloudflare Worker (`web/edge`), through `sitec`.

It is a fork of [goesm-dev/goesm](https://github.com/goesm-dev/goesm) (BSD-3-Clause) with the TypeScript output, esbuild, npm resolution, source maps and code splitting removed. What is left is one path: Go → JavaScript → one module with only the code the program reaches.

## Use

As a library (how `sitec` calls it):

```go
res, err := goesm.Build(goesm.Options{Dir: "web/browser", ShortNames: true})
// res.JS          one ES module, not minified; starts with the license notice in /*! */
// res.Warnings    standard library functions the program may call that goesm cannot lower yet (they panic)
// res.ImportedBy  package → packages that import it: who brings encoding/json, net, … into the module
// res.BytesByPackage  package → bytes it keeps after dead code is removed ("@goesm/runtime" for the runtime)
// res.BytesByFile     "<package>/<file>.go" → bytes that Go file keeps; code no file produced stays under "<package>"
```

Minifying is the caller's job: `sitec.BuildBrowserModule` and `sitec.BuildESModule` minify with `webtyp.com/minify` and refuse `encoding/json` (and, for the page, server-only packages) using `ImportedBy`.

As a command, for looking at the output:

```sh
go run webtyp.com/goesm/cmd/goesm build [-o dist] [-minify] [-v] ./web/browser
```

`-v` lists the functions that are not supported yet.

`-why-async '<function>'` prints why a function became `async`, call by call down to the operation that blocks, and writes nothing:

```sh
go run webtyp.com/goesm/cmd/goesm build -why-async '(*webtyp.com/json.jsonReader).String' ./web/browser
```

## Requirements

- Go 1.27.4. The loader pins `GOTOOLCHAIN` to the Go goesm was built with, so go/types and the standard library source always match.
- No Node.js or npm: the runtime (`runtime/src/*.js`) is embedded and linked into the module.

## What it compiles

- **Language:** all of Go: closures, structs, slices, maps, pointers, interfaces, generics (including generic methods), `defer`/`panic`/`recover`, goroutines, channels, `select`, range over functions, package initialization order.
- **Standard library:** compiled from Go's own source, `encoding/json` included (webtyp code uses `webtyp.com/json` instead; `sitec` refuses `encoding/json` in a module). The packages tied to the gc runtime (`runtime`, `reflect`, `sync`, `syscall/js`) are goesm's own Go source; functions without a Go body live in the runtime.
- **Calling JavaScript:** `//goesm:import "./file.js" name` on a function without a body ([docs/js-imports.md](docs/js-imports.md)). `node:`, `bun:` and `cloudflare:` specifiers stay imports of the module.
- **Called from JavaScript:** the exported functions of the entry package are exports of the module ([docs/js-exports.md](docs/js-exports.md)).

Not like native Go (details in [ARCHITECTURE.md §11](ARCHITECTURE.md#11-implemented--not-implemented--differences-from-native-go)):

- `int` and `uint` are JS numbers: exact below 2^53, they do not wrap on 64-bit overflow. `int64` and `uint64` are exact.
- Goroutines are cooperative on one thread; a function that may block is an `async` function.
- Recursion is as deep as the JS engine's stack: `encoding/json` overflows it on input nested close to Go's 10 000 levels.

## How it works

```text
Go package ─► loader (go/packages, go/types) ─► lower (Go → JS per package, blocking analysis)
          ─► link (one module, dead code removed by references) ─► Result{JS, Warnings, ImportedBy, BytesByPackage, BytesByFile}
```

The diagram with each step is [docs/diagrams/BUILD_FLOW.md](docs/diagrams/BUILD_FLOW.md); the design, value representation and runtime are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): pipeline, value representation, goroutines, standard library, differences from Go
- [docs/diagrams/BUILD_FLOW.md](docs/diagrams/BUILD_FLOW.md): the build, step by step
- [docs/js-imports.md](docs/js-imports.md) and [docs/js-exports.md](docs/js-exports.md): crossing between Go and JavaScript
- [docs/concurrency.md](docs/concurrency.md): goroutines on one JavaScript thread
- [docs/dom.md](docs/dom.md): the DOM from Go with `syscall/js`
- [docs/go-and-js.md](docs/go-and-js.md): where Go and JavaScript compute differently, and package `jscompat`
- [docs/conformance.md](docs/conformance.md): Go's own test suite through goesm
- [bench/README.md](bench/README.md): the upstream benchmark (its numbers were measured on the upstream, with esbuild; not re-run in this fork)
- [AGENTS.md](AGENTS.md): rules for changing this repository

## Tests

```sh
gotest                      # compiler tests run natively, the output runs in node
go test -tags integration ./test/...   # the slow suites: programs, use cases, bundle sizes
```

## License

BSD 3-Clause ([LICENSE](LICENSE)), as the upstream. Every module goesm writes starts with the notice of goesm and of Go, whose standard library it contains.
