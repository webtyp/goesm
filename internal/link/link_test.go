//go:build !wasm

package link

import (
	"os"
	"path/filepath"
	"testing"
)

// TestBytesByFile counts each kept statement in the source file its lines
// came from; a removed statement counts nowhere, and a statement no source
// line names stays under the module.
func TestBytesByFile(t *testing.T) {
	dir := t.TempDir()
	src := "" +
		"function used() {\n" + // 0
		"  return 1;\n" + //       1  a.go
		"}\n" + //                 2
		"function dead() {\n" + // 3
		"  return 2;\n" + //       4  b.go
		"}\n" + //                 5
		"console.log(used());\n" // 6  no file
	if err := os.WriteFile(filepath.Join(dir, "m.js"), []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	res, err := Link(dir, filepath.Join(dir, "m.js"), Options{LineFiles: map[string][]string{
		"m.js": {"", "a.go", "", "", "b.go", "", ""},
	}})
	if err != nil {
		t.Fatal(err)
	}
	if res.BytesByFile["m.js/a.go"] == 0 {
		t.Errorf("a.go keeps used(): %v", res.BytesByFile)
	}
	if n := res.BytesByFile["m.js/b.go"]; n != 0 {
		t.Errorf("b.go keeps %d bytes, want 0: dead() is removed", n)
	}
	if res.BytesByFile["m.js"] == 0 {
		t.Errorf("the console.log statement has no file and stays under the module: %v", res.BytesByFile)
	}
	if got := res.BytesByFile["m.js/a.go"] + res.BytesByFile["m.js"]; got != res.Sizes["m.js"] {
		t.Errorf("files add up to %d, module keeps %d", got, res.Sizes["m.js"])
	}
}
