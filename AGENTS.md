# AGENTS.md — goesm

<!-- webtyp:base — copied from devskills skill agents-md; do not edit here -->
## Ecosystem rules — read before any change

`docs/PLAN.md` is the spec: no design judgment; anything unclear is a question in the PR, not a guess.

- Public API: typed (no `any`/`interface{}`), explicit, minimal; never export a symbol only a test uses.
- One intent, one path: the old path is deleted in the same change. No silent fallback, `TODO`, commented code or stub.
- Fail at compile time, else a loud diagnostic — never silently. Zero values deny.
- A defect in a dependency is reported, never wrapped or patched here.
- No string literals in logic: named constants. The same logic never lives in two repos: import the package the plan names; if you find an existing one the plan does not name that already does what you are about to write, say so in the PR instead of writing it.
- `cmd/*/main.go`: parse flags, inject, print/exit only. stdout = data, stderr = logs, exit codes are the contract.
- WASM code: `webtyp/fmt`, `webtyp/time`, `webtyp/json` instead of stdlib; no `map`; `dom.Element` embedded by value.
- `css.go`, `svg.go`, `js.go`, `html.go` carry `//go:build !wasm`; no `ssr.go`, no `front.go`.
- Build tags: `wasm`/`!wasm` only when the API does not exist on that platform; `browser`/`!browser` when the file belongs to another binary One main per folder, no destination tag: `web/browser/main.go` → `web/public/browser.wasm`, `web/server/main.go` → `web/server/server`, `web/edge/main.go` → `web/edge/edge.wasm`.
- Code and keys in English; UI text is `lang.Text`, translations live in `lang.json`.
- Tests cover behaviour and domain rules, never the look (CSS, colours, markup order, class strings). In `tests/` (external package), real stack with fakes only at the edge; run `gotest`.
- Docs (`README.md`, `docs/*`) updated with the API; permanent docs never link `docs/PLAN.md`.
- Before the PR: `git diff --stat main` lists every file of the plan's stages, and nothing the plan did not order is deleted.
<!-- /webtyp:base -->

## Este repo

- **Qué es:** el compilador de Go a JS de webtyp. Es un fork de `github.com/goesm-dev/goesm` (BSD-3-Clause, `LICENSE` sin cambios) con otro enfoque: no aporta cambios al upstream. El último plan ejecutado en local es `docs/LAST_PLAN_EXECUTED.md`.
- **Solo JS estándar:** nada de TypeScript ni de herramientas de npm. La salida es un módulo ES sin minificar; minifica `sitec` con `tdewolff/minify`.
- **Es tooling de servidor:** la stdlib de Go es legítima aquí. No la cambies por `webtyp/fmt`, `webtyp/time` ni ningún reemplazo de navegador.
- **`runtime/src/` y `promise/`, `jscompat/` son JS que corre en el navegador:** se escriben a mano y se prueban ejecutando programas en `node` (`test/programs_test.go`).
- **Verificación con una app real:** `veltylabs/mjosefa-cms/web/browser` se compila con `goesm build -minify` y se compara el gzip del JS antes y después (skill **wasm**, «Measure what the browser downloads»).
- **Pruebas pesadas con tope de memoria:** la suite de integración (`go test -tags integration ./...`) compila decenas de programas en paralelo y arranca `node`; el 2026-11-28 llevó a VS Code a un OOM (7 GB). Córrela así: `systemd-run --user --scope -p MemoryMax=5G go test -tags integration -p 2 -parallel 2 ./...`.
- **Versión de Go:** `go.mod` pide Go 1.27.4: todo binario que enlace goesm usa esa stdlib o una más nueva.
- **Sin `encoding/json` propio:** goesm compila el de la stdlib tal cual; no se agregan parches ni atajos para él. webtyp usa `webtyp.com/json` en el navegador y `sitec` falla si se alcanza `encoding/json`.
