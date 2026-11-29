//go:build !wasm

package build

import (
	"os"
	"path/filepath"
	"testing"

	"webtyp.com/goesm/internal/lower"
)

// TestWriteTSRelativeImports checks that WriteJS makes the specifier of a
// //goesm:import file relative, and leaves a string literal equal to the
// file's path as it is.
func TestWriteJSRelativeImports(t *testing.T) {
	dir := t.TempDir()
	lib := filepath.Join(dir, "src", "lib.js")
	ts := `import { f } from "` + filepath.ToSlash(lib) + `";` + "\n" +
		`const path = "` + filepath.ToSlash(lib) + `";` + "\n"
	m := &lower.Module{Path: "example.com/app", JS: ts, Native: true, Files: []string{lib}}
	out := filepath.Join(dir, "out")
	if err := WriteJS(out, []*lower.Module{m}); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(filepath.Join(out, "example.com", "app.js"))
	if err != nil {
		t.Fatal(err)
	}
	want := `import { f } from "../../src/lib.js";` + "\n" +
		`const path = "` + filepath.ToSlash(lib) + `";` + "\n"
	if string(got) != want {
		t.Errorf("WriteJS wrote\n%s\nwant\n%s", got, want)
	}
}
