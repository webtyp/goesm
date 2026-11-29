//go:build !wasm

package goesm_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"webtyp.com/goesm"
)

// TestBuild_ModuleRunsInNode builds testdata/example/main through the public
// API and runs the module: Result() of the example is 3.
func TestBuild_ModuleRunsInNode(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not found in PATH")
	}
	res, err := goesm.Build(goesm.Options{Dir: filepath.Join("testdata", "example", "main")})
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "main.mjs")
	if err := os.WriteFile(file, res.JS, 0o644); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command("node", "--input-type=module", "-e", `const m = await import(process.argv[1]); console.log(m.Result())`, file).CombinedOutput()
	if err != nil {
		t.Fatalf("node: %v\n%s", err, out)
	}
	if got := strings.TrimSpace(string(out)); got != "3" {
		t.Errorf("Result() = %s, want 3", got)
	}
}

// TestBuild_CompileErrorNamesPosition reports a Go error with its position.
func TestBuild_CompileErrorNamesPosition(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "go.mod"), []byte("module example.com/bad\n\ngo 1.27\n"), 0o644)
	os.WriteFile(filepath.Join(dir, "main.go"), []byte("package main\n\nfunc main() { undefinedName() }\n"), 0o644)
	_, err := goesm.Build(goesm.Options{Dir: dir})
	if err == nil || !strings.Contains(err.Error(), "main.go:3") {
		t.Fatalf("err = %v, want a diagnostic at main.go:3", err)
	}
}

// TestBuild_ModuleCarriesLicense: the module starts with the copyright of
// goesm and Go and the license text of LICENSE, in a /*! */ comment that
// survives minification; the license asks that it travel with the code.
func TestBuild_ModuleCarriesLicense(t *testing.T) {
	res, err := goesm.Build(goesm.Options{Dir: filepath.Join("testdata", "example", "main"), ShortNames: true})
	if err != nil {
		t.Fatal(err)
	}
	head, _, ok := strings.Cut(string(res.JS), "*/")
	if !ok || !strings.HasPrefix(head, "/*!") {
		t.Fatalf("module does not start with a /*! */ comment:\n%.200s", res.JS)
	}
	license, err := os.ReadFile("LICENSE")
	if err != nil {
		t.Fatal(err)
	}
	_, terms, _ := strings.Cut(string(license), "\n\n") // after the copyright line
	for _, want := range []string{"Copyright (c) 2026 The goesm Authors", "Copyright 2009 The Go Authors", terms} {
		if !strings.Contains(head, want) {
			t.Errorf("notice lacks %.60q", want)
		}
	}
}

// TestBuild_ImportedByNamesImporters: the result says which packages bring
// each import into the module.
func TestBuild_ImportedByNamesImporters(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "go.mod"), []byte("module example.com/imp\n\ngo 1.27\n"), 0o644)
	os.WriteFile(filepath.Join(dir, "main.go"), []byte("package main\n\nimport \"strconv\"\n\nfunc main() { println(strconv.Itoa(1)) }\n"), 0o644)
	res, err := goesm.Build(goesm.Options{Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	by := res.ImportedBy["strconv"]
	if !slices.Contains(by, "example.com/imp") {
		t.Errorf(`ImportedBy["strconv"] = %v, want it to include example.com/imp`, by)
	}
}

// TestBuild_SizesByPackage gives the weight of each package after dead code
// is removed: the program's own package, a package it calls and the runtime
// are there, and together they are the module minus the license notice.
func TestBuild_SizesByPackage(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "go.mod"), []byte("module example.com/size\n\ngo 1.27\n"), 0o644)
	os.WriteFile(filepath.Join(dir, "main.go"), []byte("package main\n\nimport \"strconv\"\n\nfunc main() { println(strconv.Itoa(1)) }\n"), 0o644)
	res, err := goesm.Build(goesm.Options{Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	total := 0
	for _, pkg := range []string{"example.com/size", "strconv", "@goesm/runtime"} {
		if res.Sizes[pkg] <= 0 {
			t.Errorf("Sizes[%q] = %d, want > 0 (sizes: %v)", pkg, res.Sizes[pkg], res.Sizes)
		}
	}
	for _, n := range res.Sizes {
		total += n
	}
	if total > len(res.JS) || total < len(res.JS)/2 {
		t.Errorf("sizes add up to %d, module is %d bytes", total, len(res.JS))
	}
}
