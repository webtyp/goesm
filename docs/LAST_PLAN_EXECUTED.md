---
PLAN: "feat: BytesByPackage and BytesByFile — what each package and each Go file keeps in the module"
---

> Lee `AGENTS.md` en la raíz antes de cualquier cambio.

# Peso por archivo Go en el módulo (D15 de BROWSER_OUTPUT)

## Por qué

`Result.Sizes` (v0.1.1) da los bytes que cada **paquete** conserva después de quitar código muerto. Para decidir qué recortar en `definitionc` (D15) hace falta saber cuánto conserva **cada archivo**: `definition.go` y `definition_gen.go` viven en el mismo paquete que el resto del módulo, y el número por paquete los mezcla.

## Ecosystem search

- `goesm.Result.Sizes` (paquete → bytes): existe; se renombra y se extiende aquí.
- `internal/lower/writer.go` ya registra, para cada línea generada, la posición Go de origen (`genMapping`); desde que salieron los source maps (etapa 4) nadie la lee.
- `internal/link` ya sabe qué statements conserva y cuántos bytes ocupan (`link.Result.Sizes`, por módulo).
- Nada más en webtyp ni veltylabs mide el JS por archivo Go. Decisión: **extender goesm**.

## Design gate

### 1. Arte previo

- **esbuild**, metafile: `outputs[path].inputs[path].bytesInOutput`, los bytes de cada archivo de entrada dentro de cada salida — https://esbuild.github.io/api/#metafile (leído 2026-11-29).
- **Rollup**, `OutputChunk.modules[id].renderedLength` / `originalLength`, por módulo — https://rollupjs.org/plugin-development/#generatebundle (leído 2026-11-29; la página da el tipo, no la prosa).
- **webpack**, stats: `size` de cada módulo, «Estimated size of the module in bytes» — https://webpack.js.org/api/stats/ (leído 2026-11-29).

Los tres reportan bytes **por archivo de entrada después del tree shaking**, como un mapa. goesm sigue el mismo estándar: un mapa archivo → bytes conservados. Diferencia: un archivo Go no es un módulo JS (un paquete Go es un módulo), así que el mapa por archivo se calcula desde las posiciones Go de cada statement, no desde el módulo.

### 2. Nombres (prueba del novato)

- `Sizes` no dice de qué ni de qué unidad. Se renombra a **`BytesByPackage`** (import path → bytes).
- Nuevo: **`BytesByFile`** (`"<import path>/<archivo>.go"` → bytes). Un statement sin posición Go (el runtime, el pegamento que genera goesm) cuenta en la clave del paquete, por ejemplo `"@goesm/runtime"`.

```go
res, _ := goesm.Build(goesm.Options{Dir: "web/browser"})
res.BytesByPackage["github.com/veltylabs/site_content"]                 // 48 164
res.BytesByFile["github.com/veltylabs/site_content/definition_gen.go"]  // lo que queda de él
```

### 3. Ledger de complejidad

```
Conceptos que aprende quien lo usa     +1 (por archivo) / −0
Archivos que toca para medir            0
Líneas en el llamador                   0 (lee un mapa)
Formas de hacer lo mismo                0 (Sizes se renombra, no queda al lado)
```

### 4. Dónde va

En goesm: el linker es el único que sabe qué statements sobreviven, y `lower` el único que sabe de qué archivo Go vino cada uno. Ningún otro repo puede calcularlo. Sin acoplamiento nuevo: `sitec` no lo usa; lo lee quien mide (este master, una prueba de presupuesto).

### 5. Qué borra

- El nombre `Sizes` (publicado en v0.1.1; consumidores: cero).
- La necesidad de la sonda temporal con source maps de la fase 0 de BROWSER_OUTPUT: queda como API.

## Etapas

1. **`lower`:** cada `Module` lleva, además del JS, la lista de rangos de líneas → archivo Go (desde los `genMapping` que el writer ya junta). Test: un paquete de dos archivos da dos rangos con sus nombres.
2. **`link`:** al imprimir, suma los bytes de cada statement conservado al archivo de su primera línea con posición, o al paquete si no tiene. `link.Result` gana `BytesByFile`. Test en `internal/link`: dos archivos, uno con una función muerta; el muerto no suma.
3. **`goesm.Result`:** `Sizes` → `BytesByPackage`, y nuevo `BytesByFile`. `TestBuild_SizesByPackage` pasa a `TestBuild_BytesByPackageAndFile`: la suma por archivo de un paquete más su clave propia es igual a su `BytesByPackage`.
4. **Docs:** README (bloque de uso), `docs/diagrams/BUILD_FLOW.md` (paso 6), CHANGELOG.

**Entrega:** `gotest` verde; `goesm build` de `misitio/web/browser` da `BytesByFile` con `definition_gen.go` de `site_content`; la suma por archivo cuadra con `BytesByPackage`.
