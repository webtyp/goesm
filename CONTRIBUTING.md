# Contributing to goesm


Thanks for helping. goesm is experimental, so issues that show a Go program behaving differently under goesm than under native Go are as welcome as code.

## Principles

* **Go is the authority.** Parsing, module resolution and type checking come from the Go toolchain (go/packages + go/types). goesm never adds its own syntax, module system or type system; if `go vet` accepts a package, that is the input goesm has to handle.
* **Native Go is the reference.** A behaviour is correct when it matches `go run`. Known differences are listed in [ARCHITECTURE.md](ARCHITECTURE.md) §11 and pinned by `TestKnownGaps`.
* **No compiler plugins.** Importing a dependency never runs code inside goesm. The standard library replacements and natives are a fixed set inside goesm that applies only to `$GOROOT/src` (ARCHITECTURE.md §10).
* **Output is one plain ES module.** The browser and Cloudflare Workers are the targets; the tests run the output in Node.js, so the runtime uses no Node-only API outside `host.js`.
* **Performance matters.** goesm exists as a faster alternative to WebAssembly, so weigh the speed of the generated JavaScript when choosing a representation.

## Setup

Go 1.27.4 and Node.js 22.18+ (the tests run the output in it); Bun is optional. `mise install` sets up the versions pinned in `mise.toml`.

## Tests

```sh
gotest                                   # the gate gopush runs
go test -tags integration ./test/...     # the slow suites
```

| test | checks |
| --- | --- |
| `TestGolden` | every parameterless exported function in `testdata/semantics/{basics,generics,goroutines,panics,stdlibuse}` returns the same value under native Go and in the ESM goesm builds |
| `TestJS` | `test/js/*.test.mjs` (node:test) against built bundles |
| `TestKnownGaps` | the documented differences from native Go still exist (`testdata/semantics/gaps`) |
| `TestExamples` | `examples/*` run under Node.js, and Bun when it is installed, and print their `output.txt` |
| `TestPrograms` | the commands in `testdata/programs` print the same output and exit with the same status under native Go and goesm (Node.js and Bun) |
| `TestFetch` | HTTP clients use `fetch`, also through a Transport with a plain `net.Dialer`, and a custom dialer is still called (`testdata/fetch`, against a local server) |
| `TestUseCase*` | the programs in `testdata/usecases` behave as natively: command-line tools, a build tool, popular libraries, an HTTP server, a Cloudflare Workers fetch handler |
| `TestStdlibStatus -v` | reports which standard library packages lower and how many functions are stubs |
| `TestModuleCache*` | modules taken from the module cache are byte for byte the ones lowering produces, and a change of whole-program facts re-lowers the dependencies it affects (see ARCHITECTURE.md) |

CI also checks `gofmt -l .` and `go vet ./...`.

The tests in `test/` share one module cache in a temporary directory, so most of them take the standard library's modules from it. Set `GOESMCACHE=off` to lower every package anew, or `GOESMCACHE=<dir>` to keep the cache between runs.

### Go conformance suite

`TestGoConformance` builds the `// run` tests of the Go distribution's `test/` directory with goesm and compares their output with the `.out` files, as Go's own test runner does. It is opt-in because it builds about 1000 programs:

```sh
GOESM_CONFORMANCE=1 go test ./test -run TestGoConformance -v
GOESM_CONFORMANCE=1 GOESM_CONFORMANCE_RUN='^ken/' go test ./test -run TestGoConformance -v   # a subset
```

It needs the `test/` directory of a full Go distribution; the Go that `mise install` sets up has it, toolchains downloaded through `GOTOOLCHAIN` do not. To reproduce one failing case, copy it into a fresh module and compare with native Go:

```sh
mkdir /tmp/case && cp "$(go env GOROOT)/test/ken/chan.go" /tmp/case/main.go
cd /tmp/case && go mod init case && go run . > native.txt 2>&1
goesm build ./ && node dist/case.js > goesm.txt 2>&1
diff native.txt goesm.txt
```

See [docs/conformance.md](docs/conformance.md) for the variables, the baseline in `test/conformance/passing.txt` and how to update it.

## Pull requests

* **Every semantic fix comes with a golden fixture**: add a parameterless exported function reproducing the bug to a package under `testdata/semantics/`, so `TestGolden` compares it with native Go. If the fix makes a conformance test pass, update the baseline too.
* If goesm still differs from native Go on purpose, add the case to `testdata/semantics/gaps` and to ARCHITECTURE.md §11 instead.
* Documentation is in English only.
* Run `gotest` before publishing; publish with `gopush` (never `git push`).

## License

goesm is released under the [BSD 3-Clause License](LICENSE). By contributing, you agree that your contributions are licensed under it.
