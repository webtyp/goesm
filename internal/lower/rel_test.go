//go:build !wasm

package lower

import "testing"

func TestRelSpecifier(t *testing.T) {
	for _, c := range [][3]string{
		{"example.com/app/main", "example.com/app/mathx.js", "./mathx.js"},
		{"example.com/app/main", RuntimeFile, "../../@goesm/runtime/index.js"},
		{"strings", "internal/bytealg.js", "./internal/bytealg.js"},
		{"internal/bytealg", "strings.js", "../strings.js"},
		{"strings", RuntimeFile, "./@goesm/runtime/index.js"},
		{"a/b", "a/b/c.js", "./b/c.js"},
		{"a/b/c", "a/b.js", "../b.js"},
	} {
		if got := relSpecifier(c[0], c[1]); got != c[2] {
			t.Errorf("relSpecifier(%q, %q) = %q, want %q", c[0], c[1], got, c[2])
		}
	}
}
