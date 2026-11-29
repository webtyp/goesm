# Build flow

What happens when `goesm.Build` (or `goesm build`) compiles a Go `main` package into one ES module. `sitec` calls it for the page and the Worker; it then minifies the module and checks `ImportedBy`. The branches are verified by `goesm_test.go`, `internal/build/build_test.go` and the suites in `test/` (`-tags integration` for the slow ones).

```mermaid
flowchart TD
    A[goesm.Build<br/>Options Dir, ShortNames] --> B[loader<br/>go/packages + go/types<br/>GOTOOLCHAIN pinned]
    B -->|type error| E1[DiagError layer loader]
    B --> C[lower<br/>one JS module per package<br/>blocking analysis, reachable methods]
    C -->|construct not supported| W[Warnings<br/>function panics if called]
    C --> D[module cache<br/>GOESMCACHE]
    D --> F[WriteJS<br/>package modules + embedded runtime<br/>to a temp dir]
    F --> G[link<br/>references between statements<br/>dead code removed, ES order, short names]
    G -->|import not found or npm name| E2[DiagError layer link]
    G --> H[Result<br/>JS with license notice<br/>Warnings, ImportedBy<br/>BytesByPackage, BytesByFile]
    H --> I[caller: sitec<br/>minify, refuse encoding/json<br/>page: refuse net, database/sql, os/exec]
```

1. **loader:** `go/packages` loads the package and everything it imports, with `GOOS=js GOARCH=wasm` and the toolchain goesm was built with. A type error stops the build with a `DiagError` from the `loader` layer, in the go command's format.
2. **lower:** each package becomes one JavaScript module. A whole-program analysis marks the functions that may block (they become `async`) and the interface methods that some reachable code calls (only those stay in method tables). A standard library function goesm cannot lower yet becomes a stub that panics, and its name goes to `Warnings`.
3. **module cache:** a package whose inputs did not change reuses its module from `GOESMCACHE` (`off` disables it). The output is the same with and without the cache.
4. **WriteJS:** the modules and the embedded runtime (`runtime/src/*.js`) are written to a temporary directory, as relative ES imports.
5. **link:** the linker parses every module, follows the imports from the entry, keeps only the statements reachable from the roots (statements with side effects and the entry's exports), orders the modules as ES does and gives top-level names unique, short names. `node:`, `bun:` and `cloudflare:` imports stay imports; a missing file or an npm name is a `DiagError` from the `link` layer.
6. **Result:** the module starts with the notice of goesm and Go in a `/*! */` comment. `ImportedBy` inverts the import graph; `BytesByPackage` is what each package kept, by import path, and `BytesByFile` the same by Go file: lowering records the Go file of each line it writes (`Module.LineFiles`), and the linker counts each kept statement in the file of its declaration. Statements no Go position reaches (method tables, type registrations) stay under the package.
7. **caller:** goesm does not minify for `sitec`. `sitec.BuildESModule` (Worker) minifies with `webtyp.com/minify` and refuses `encoding/json`; `sitec.BuildBrowserModule` (page) also refuses `net`, `net/http`, `database/sql` and `os/exec`, naming the library that brings them.
