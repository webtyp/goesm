//go:build integration && !wasm

package test

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"

	"webtyp.com/goesm/internal/build"
)

// TestBundleSize builds small libraries minified and checks that the bundle
// keeps only what they use: package variables with side-effect-free
// initializers (unicode's tables) and defined types with their methods are
// declared with pure expressions, which the bundler drops when unused, method
// tables list only the methods that can be called dynamically, with the
// functions only of those reachable code calls, and the runtime is imported
// only by name.
func TestBundleSize(t *testing.T) {
	for _, c := range []struct {
		pkg string
		max int // bytes
	}{
		{"./add", 12_000}, // 71 KB when entry modules re-exported the whole runtime as $runtime
		// 363 KB when unicode's tables and every type were kept, 29 KB
		// with CaseRanges, which the engine's case mapping does without.
		{"./upper", 20_000},
		// 133 KB; 36 KB with slices' pdqsortOrdered, which sort.Ints of
		// a []int does without.
		{"./sorted", 28_000},
		// 158 KB when method tables listed every method and package
		// variables kept their initializers (internal/cpu, syscall/js).
		{"./timeonly", 48_000},
		// 568 KB when the method tables kept example.com/tree's Dump,
		// which only Dump calls, with fmt, and with unicode's category
		// and script tables, which regexp/syntax needs only for \p; 223
		// KB with regexp's parser and engines, which a pattern known at
		// compile time and translated to a RegExp does not need.
		{"./regex", 60_000},
		// A pattern regexp's engines match, without the tables. Its
		// earlier pattern, (\w+)@(\w+), became a RegExp and the case
		// stopped testing the engines.
		{"./regexgo", 160_000},
		// 35 KB when the runtime's printing of panic values kept every
		// Error method, NumError's with strconv.Quote and its tables.
		{"./atoi", 20_000},
		// 210 KB with regexp's parser and engines.
		{"./datere", 40_000},
		// 215 KB when the initializers of an imported package's
		// variables compiling constant patterns ran though nothing used
		// the variables, keeping regexp with its parser and engines.
		{"./unusedre", 16_000},
		// 2.6 MB with the Transport's own connections (TLS, HTTP/2,
		// X.509), which a program giving no Transport a dialer of its own
		// does not use, as it sends its requests with fetch; 979 KB with
		// the Transport's dialing of connections for its idle pool and its
		// Proxy, ProxyFromEnvironment, which only dialing calls, with
		// their async callers.
		{"./httpget", 700_000},
		// 553 KB with encoding/json, json v2 and jsontext, which the
		// runtime's decoder does without.
		// 28 KB when the initializers of encoding/json, reflect and
		// net/netip (unique.Make), internal/godebug and syscall (the
		// host's fs) ran in a program that imports them through another
		// package and uses none of what they set up.
		{"./unusedinit", 34_000}, // encoding/json's init stays: goesm compiles the standard library's as it is
		// 121 KB when the methods of every type its packages convert to
		// an interface type were kept, Dump with fmt, though only values
		// of type any, which hold no *item, reach JavaScript.
		{"./ifacehandle", 32_000},
		// 390 KB when importing net/http for its constants ran the
		// initializers of the host's feature checks (syscall/js reads),
		// GODEBUG settings, the server's registration with the host,
		// crypto/x509's anyPolicyOID (fmt for a panic) and os.Stdin
		// (a case of runtime.GOOS for the BSDs), and when every
		// //go:linkname provider was kept, net/textproto's
		// readMIMEHeader with fmt.
		// tdewolff/minify writes the same code up to 7% larger than esbuild
		// did (120 KB then).
		{"./httpstatus", 125_000},
	} {
		t.Run(c.pkg[2:], func(t *testing.T) {
			out := t.TempDir()
			res, err := build.Build(build.Options{Dir: testdata("bundlesize"), Patterns: []string{c.pkg}, OutDir: out, Minify: true})
			if err != nil {
				t.Fatal(err)
			}
			for _, o := range res.Outputs {
				if filepath.Ext(o) == ".js" {
					size := codeSize(t, o)
					t.Logf("%s: %d bytes", c.pkg, size)
					if size > c.max {
						t.Errorf("%s: bundle is %d bytes, more than %d", c.pkg, size, c.max)
					}
					return
				}
			}
			t.Fatal("no JS output")
		})
	}
}

// codeSize is the size of the bundle at path without the license notice it
// opens with (a /*! */ comment of fixed size, runtime.Notice): the limits
// measure the program's code.
func codeSize(t *testing.T, path string) int {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.HasPrefix(b, []byte("/*!")) {
		if i := bytes.Index(b, []byte("*/")); i >= 0 {
			b = bytes.TrimPrefix(b[i+2:], []byte("\n"))
		}
	}
	return len(b)
}
