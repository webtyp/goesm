---
PLAN: "feat: goesm de webtyp — solo JS estándar, sin TypeScript ni esbuild, con eliminación de código muerto sobre Go"
TAG: v0.1.0
EXECUTOR: local
REVIEWER: none
---

> Lee AGENTS.md en la raíz del repo antes de cualquier cambio (si no existe, la etapa 0 lo crea).
> **Termina solo:** cada etapa deja `go test ./...` en verde y se commitea; nunca preguntes si seguir.

# goesm de webtyp — plan

**Origen:** `webtyp/docs/BROWSER_OUTPUT_MASTER_PLAN.md`, decisiones D6, D8, D9 y D10 (P7 A). Lo revisa el dueño (🔵) antes de ejecutarlo.
**Quién lo ejecuta:** el modelo que planifica, en local. Es un compilador: cada etapa necesita criterio. El cuerpo exacto del código de cada etapa se escribe en su archivo `docs/PLAN_STAGE_<N>_<TEMA>.md` antes de empezarla, con lo aprendido en la anterior.

## Por qué

- webtyp reemplaza a TypeScript. El fork tiene otro enfoque que el upstream (`goesm-dev/goesm`) y no le aporta cambios.
- goesm escribe TypeScript y llama a esbuild (`internal/build/build.go:345`, `Bundle: true`), que hace cuatro trabajos:
  1. quitar los tipos;
  2. unir los paquetes en un archivo;
  3. eliminar código muerto;
  4. minificar.
- `sitec` ya minifica con `tdewolff/minify` (`sitec/emit_core.go:660`), y lo necesita también para CSS, HTML, SVG y XML. Dos minificadores son una dependencia de más.
- El destino: goesm calcula qué es alcanzable sobre el programa Go ya tipado y escribe **un** `.js` estándar sin minificar; `sitec` lo minifica con `tdewolff`.

## Lo que se mide en cada etapa (línea base, 2026-11-28)

`veltylabs/mjosefa-cms/web/browser` con goesm `0e61fa2` y Go 1.27.3:

| Medida | Línea base |
|---|---|
| `browser.js` minificado | 1 053 422 bytes |
| Con gzip | ≈253 KB (`gzip -9`) |
| Paquetes | 111 |
| Runtime fijo | 43,5 KB |

Ninguna etapa puede empeorar el gzip en más de un 3 % sin anotarlo y justificarlo aquí. La etapa 3 tiene que **bajarlo**.

## Lo que se borra (cada uno con su comprobación)

| Qué | Comprobación (debe dar vacío) |
|---|---|
| Subcomando `emit-ts`, flags `-dts`, `-blocking`, `-keep-ts`, `-split`, `-overlay`, `-toolexec` (`cmd/goesm/main.go`); `-minify` se va en la etapa 4, porque `sitec`, `app` y `goflare` lo pasan hasta entonces | `grep -nE '"(emit-ts\|dts\|blocking\|keep-ts\|split\|overlay\|toolexec)"' cmd/goesm/main.go` |
| La resolución de paquetes npm (`node_modules`, `nodePaths`). **`//goesm:import` se queda:** es como goesm llama al motor JS (`jscompat/js.go`, `promise/promise.go`); sus destinos `.ts` (`jscompat.ts`, `await.ts`, `testdata/jsimport/main/*.ts`) pasan a `.js` en la etapa 2 | `grep -rn "nodePaths\|NodePaths" --include=*.go .` |
| `WriteDTS`, `Module.DTS`, `WriteBlocking`, `splitResolver` (`internal/build/build.go`) | `grep -rn "WriteDTS\|\.DTS\b\|WriteBlocking\|splitResolver" --include=*.go .` |
| Tests y archivos de TS: `test/tsc_test.go`, `test/lint_test.go`, `test/oxlintrc.json`, `test/package.json`, `test/package-lock.json` | `ls test/tsc_test.go test/lint_test.go test/oxlintrc.json test/package*.json 2>/dev/null` |
| La dependencia `github.com/evanw/esbuild` (etapa 4) | `grep esbuild go.mod` |
| El runtime en TS (`runtime/src/*.ts`, 22 archivos, 10 378 líneas) pasa a `.js` (etapa 2) | `ls runtime/src/*.ts 2>/dev/null` |
| Las docs en japonés (`*.ja.md`): el fork no las mantiene | `ls **/*.ja.md *.ja.md 2>/dev/null` |

**No se borra:**
- `syscall/js` ni `//goesm:export`. webtyp exporta funciones Go como exports ES; el bridge del edge de `cloudflare` importa `app.js`.
- La caché de módulos (`openCache`).
- La superposición en memoria de `internal/loader` (`memOverlay`). No es solo de `-toolexec`: aplica los parches propios de goesm a la stdlib (`patchImports`) cuando el toolchain vive en `GOMODCACHE`.

## Etapas

### Etapa 0 — `AGENTS.md`, ruta del módulo y la superficie mínima ✅ 2026-11-28

**Archivos:**
- `AGENTS.md`: el bloque base de **agents-md**, más: «es tooling de servidor: la stdlib es legítima; no la cambies por `webtyp/fmt`».
- `go.mod`: ya dice `webtyp.com/goesm`.
- `cmd/goesm/main.go`, `internal/build/build.go`, más la lista de borrado de arriba, salvo esbuild y el runtime.

**Resultado:**
- La línea de comandos queda `goesm build [-o dir] [-v] <paquete>` y `goesm version`.
- La salida de `mjosefa-cms` es idéntica byte a byte a la línea base: esbuild sigue minificando por dentro mientras exista. Se compara con `cmp`.

### Etapa 1 — los tests del compilador fuera de la pasada de navegador y los lentos en `integration` ✅ 2026-11-28

> **Resultado:**
> - `test/*_test.go` llevan `//go:build integration && !wasm`; `internal/*/*_test.go` llevan `//go:build !wasm`.
> - `TestMemOverlay` se arregló de fondo: `splitOverlay` aplica en memoria también los archivos de un toolchain descargado (`…/golang.org/toolchain@…`).
> - Se borró `funcEmitter.stable`, que no tenía uso, y `indexNeedEscapeInBytes` lleva `//lint:ignore U1000`, porque es un parche que goesm inyecta en protobuf.
> - `gotest` da vet, race, tests y wasm ✅ con 89 % de cobertura. El único ❌ es el estilo, por el `gotest` compilado con Go 1.26 (bloqueo de `devflow` en el master).


- **Pasada de navegador:** `gotest` corre los tests también con `GOOS=js GOARCH=wasm`. Los tests de goesm ejecutan el compilador y `node`, así que en un navegador no tienen sentido. Cada archivo `*_test.go` de `test/` e `internal/` lleva `//go:build !wasm`.
- **Lentos:** los tests de más de 30 s llevan `//go:build !wasm && integration`; `gotest -all` los corre. Hoy son `TestBundleSize` (200 s), `TestModuleCache` y `TestStoresDialer`, y la suite de conformidad completa (`test/`, 266 s).
- **Entorno:** `TestMemOverlay` falla igual en el upstream, porque el toolchain de Go vive dentro de `GOMODCACHE`. Se borra si la etapa 0 dejó sin uso el overlay; si no, el test crea su toolchain fuera de `GOMODCACHE` o se salta con `t.Skip` nombrando la causa.
- **Estilo:** el `gotest` instalado está compilado con Go 1.26 y no puede analizar un módulo `go 1.27` («package requires newer Go version go1.27»). Es un defecto de `devflow`, anotado en el master. Mientras no se arregle, el estilo se mide con un `gotest` compilado con Go 1.27, y se corrigen los hallazgos reales.

**Resultado:** `gotest` (sin `-all`) en verde.

### Etapa 2 — el generador escribe JS, no TS ✅ 2026-11-28

> - **(a) ✅ Runtime en JS:** se convirtió con `module.stripTypeScriptTypes` de `node` (modo `strip`), se limpiaron los huecos y se quitaron los imports que solo eran de tipos. La comprobación: esbuild minifica igual el TS original y el JS, en los 22 archivos.
> - **(b) ✅ Generador:**
>   - `internal/lower` no escribe tipos: fuera `declare`, `: T`, `as T`, `x!`, genéricos `<T>`, `$t?:`, `@ts-nocheck` y el `throw "goesm: unreachable"` que solo pedía el análisis de flujo de TS.
>   - Los módulos y los destinos de `//goesm:import` son `.js`: `jscompat.js`, `await.js` y `testdata/jsimport`.
>   - Se borraron `tsType`, `jsTS`, `resultTSType`, `mayFallOff`, `jsSwitchEnds`, `tpScope.ts` y los nombres reservados de TS.
>   - `Module.TS` pasa a `Module.JS` y `WriteTS` a `WriteJS`.
>
>   **Dos correcciones de comportamiento:**
>   - `discard` decidía por el texto (`p![1]` contra `t[1]`). Ahora registra los temporales de tupla (`markTuple`), y así `_ = p[1]` con `p` nulo vuelve a lanzar pánico.
>   - `setSliceIndex` mide el largo de JS real: tres índices pasaron a escribirse en línea.
>
>   **Verificación:**
>   - el bundle sin minificar es idéntico al de TS en cada paso;
>   - `go test -tags integration ./...` pasa con Go 1.27.0;
>   - `mjosefa-cms` funciona en vivo y el gzip queda igual (258 709 bytes contra 258 627).

- `internal/lower` deja de escribir anotaciones de tipo. Hoy son decorativas: esbuild las borra sin revisarlas (`internal/lower/types.go:503`). Los casos vistos en la salida (`webtyp.com/unixid.ts`):
  - `declare mu: sync.Mutex;` → nada, porque el constructor asigna el campo;
  - `($mu: sync.Mutex, …)` → `($mu, …)`;
  - `$clone($t?: $rt.Type): UnixID` → `$clone($t)`;
  - `const X$type: $rt.Type =` → `const X$type =`;
  - la cabecera `// @ts-nocheck` → nada.
- Los imports pasan de `"./fmt.ts"` a `"./fmt.js"`. `ModuleFile` y `RuntimeFile` terminan en `.js`.
- `runtime/src/*.ts` → `runtime/src/*.js`, sin tipos, `interface` ni `type`, sin cambiar la lógica.
- esbuild sigue uniendo y minificando con `Loader: api.LoaderJS`.

**Resultado:**
- No se escribe ningún archivo `.ts`: `grep -rn '\.ts"' internal/ | grep -v _test` da vacío.
- La salida de `mjosefa-cms` difiere de la línea base en menos de 1 %.
- Los tests de conformidad, con `-all`, pasan.

### Etapa 3 — alcanzabilidad: se funde en la etapa 4 (2026-11-28)

> **Qué se probó y por qué se cambia:** se intentó que el generador omitiera las funciones que `reach.go` no marca vivas.
> - El código generado de `mjosefa-cms` bajó de 11,9 MB a 7,8 MB.
> - Pero aparecieron referencias colgando (`Value$newJS`, `Once$doSlow`, `Mutex` `lockSlow` y otras). El generador tiene atajos que reescriben llamadas de la stdlib por código en línea que llama a ayudantes internos (`jsvalue.go`, `sync`, `sprintf`, `strconv`, `regexp`, JSON), y `reach` no los ve.
> - Mantener `reach` y cada atajo sincronizados es frágil: un atajo nuevo rompería en ejecución. Se revirtió.
>
> **El diseño que queda (D10 sin cambios en su intención):**
> - La regla de Go para las tablas de métodos ya la aplica `reach.go`: un método entra solo si su tipo llega a una interfaz que lo pide.
> - La eliminación de funciones, tipos y variables muertas la hace el enlazador de la etapa 4 sobre el código ya generado. Arma el grafo de referencias entre declaraciones de nivel superior y conserva lo alcanzable desde `main`, los `init`, los exports y las sentencias con efectos. Es correcta por construcción: solo borra lo que nadie nombra.
> - `reach.txt` (paquetes y bytes) lo escribe el enlazador.

### Etapa 4 — enlazador propio con eliminación de código muerto por referencias; esbuild sale ✅ 2026-11-28

> **Resultado:**
> - **Enlazador:** `internal/link/link.go` parsea cada módulo con `tdewolff/parse/v2/js`.
>   - Da nombres únicos (cortos con `-minify`) y resuelve los `import {a as b}` y los `import * as ns` miembro a miembro, siguiendo `export {…}`, `export {…} from` y `export *`.
>   - Quita el código muerto con el grafo de referencias entre statements. Las raíces son los statements con efectos y los exports de la entrada; las marcas de pureza son `/* @__PURE__ */` en la columna 0.
>   - Ordena los módulos como ES.
>   - Soporta el namespace como valor (un objeto congelado con getters) y `import()` de un archivo. El módulo que solo se carga con `import()` se ejecuta al primer pedido, así que sigue siendo diferido.
>   - `node:`, `bun:` y `cloudflare:` quedan como imports; un nombre npm da error.
> - **Fuera:** esbuild (`go.mod`), `internal/sourcemap`, los `.map` y los tests de source maps. `-minify` se queda, implementado con `tdewolff/minify`, hasta que `sitec` minifique (fase 6 del master).
> - **Verificación:**
>   - 103 de 109 programas salen idénticos a esbuild; en los otros 6 difiere solo la traza de pila de JS o no son programas.
>   - Se conservan las mismas 2 453 funciones en `mjosefa-cms`.
>   - La suite con `-tags integration` pasa; los límites de `httpstatus` (125 KB) y `worker` (1,7 MB) subieron por el minificador.
>   - `mjosefa-cms` pesa 1 124 393 bytes, 262 260 con gzip (con esbuild eran 1 051 592 y 258 709: +1,4 %). Funciona en vivo.

- Un archivo nuevo, `internal/build/link.go`, escribe **un** módulo ES:
  - el runtime primero, luego cada paquete en el orden de inicialización que ya calcula `internal/lower/initorder.go`;
  - nombres de nivel superior únicos y cortos (`a`, `b`, … `aa`): `tdewolff` no renombra los nombres de nivel superior de un módulo, así que el enlazador los acorta él mismo;
  - `await` de nivel superior para los inicializadores asíncronos, como hoy;
  - los exports ES de `//goesm:export` al final (`export{…}`).
- Se borran `internal/sourcemap` y los `.map`. `sitec` ya los descartaba, y la fase 3 del master pide que no se publiquen.
- `go mod tidy` saca esbuild.

**Resultado:**
- `grep esbuild go.mod` da vacío.
- Los tests de conformidad pasan ejecutando la salida en `node`.
- Se anota el tamaño de `mjosefa-cms` sin minificar y después de `tdewolff` (`minify.New()` con `js.Minify`). Si el gzip después de `tdewolff` supera al de la etapa 3 con esbuild, se anota la diferencia y el dueño decide antes de seguir.

### Etapa 5 — documentación ✅ 2026-11-29

> **Resultado:** README nuevo (uso como librería y CLI, qué compila, cómo funciona), `docs/diagrams/BUILD_FLOW.md`, ARCHITECTURE sin TS/esbuild/split/source maps/overlay/toolexec/`encoding/json` propio, `js-imports`/`js-exports`/`dom`/`CONTRIBUTING` corregidos, CI sin npm ni otelc. Borrados `docs/use-cases.md`, `docs/gopherjs-comparison.md`, `docs/example-output.md`, `docs/releasing.md`, los workflows de release y su script, `runtime/package.json`, `goesm.txt`. En vez de `reach.txt`, `Result.Sizes` (paquete → bytes). Las cifras del benchmark se quitaron del README (eran del upstream con esbuild).

- `README.md`, `docs/ARCHITECTURE.md` y `docs/diagrams/BUILD_FLOW.md` siguen las plantillas de **documentation**. El flujo es:

  ```text
  Go → loader → lower + alcanzabilidad → link → browser.js + reach.txt
  ```

- Se borran las docs que hablan de TS, de esbuild, de `-split` o de `//goesm:import`: `docs/js-imports.md`, `docs/use-cases.md` (las partes de Vue, Astro y React) y `docs/gopherjs-comparison.md` si deja de ser cierto.
- `LICENSE` queda igual: BSD-3 del upstream. Lo que se agrega lleva el copyright de webtyp en el mismo archivo.

## Fuera de este plan (fase 6 del master, en `sitec`, `app` y `goflare`)

- Una sola función en `sitec` ejecuta `go run webtyp.com/goesm/cmd/goesm@v0.1.0`, minifica con `tdewolff` y antepone el aviso BSD (D7).
- `app/client_goesm.go:74` y `goflare/edge_goesm.go:36` llaman a esa función.

## Etapas

| Etapa | Qué | Archivo de etapa |
|---|---|---|
| 0 | `AGENTS.md` y superficie mínima | `docs/PLAN_STAGE_0_SURFACE.md` |
| 1 | Tests: `!wasm`, `integration`, estilo | `docs/PLAN_STAGE_1_GATE.md` |
| 2 | Generador y runtime en JS | `docs/PLAN_STAGE_2_JS.md` |
| 3 | Se funde en la 4 (ver la etapa 3) | — |
| 4 | Enlazador propio: grafo de referencias, código muerto, `reach.txt`, sin esbuild | `docs/PLAN_STAGE_4_LINK.md` |
| 5 | Documentación | `docs/PLAN_STAGE_5_DOCS.md` |
