// Package build connects the pipeline: Go frontend (loader) -> semantic
// lowering (lower) -> one standard JS module per package -> link (one ES
// module with only what the program reaches) -> optional minification
// (tdewolff/minify).
package build

import (
	"bytes"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	minifier "webtyp.com/minify/v2"
	jsmin "webtyp.com/minify/v2/js"

	"webtyp.com/goesm/internal/link"
	"webtyp.com/goesm/internal/loader"
	"webtyp.com/goesm/internal/lower"
	goesmruntime "webtyp.com/goesm/runtime"
)

// Options for a build.
type Options struct {
	Dir      string   // working directory (module root or below)
	Patterns []string // Go package patterns, e.g. ./main
	OutDir   string   // output directory (default "dist")
	Minify   bool
}

// Result describes the outputs.
type Result struct {
	Outputs  []string // written JS files
	Warnings []string // see Lowered.Warnings
}

// DiagError carries diagnostics from one pipeline layer.
type DiagError struct {
	Layer string
	Lines []string
}

func (e *DiagError) Error() string { return strings.Join(e.Lines, "\n") }

// Lowered is the result of the frontend and the semantic lowering.
type Lowered struct {
	Mods    []*lower.Module
	Entries []string // import paths of the root packages, in the order of the patterns
	// Warnings name standard library and dependency functions that goesm
	// cannot lower yet; they were replaced by stubs that panic when called.
	Warnings []string
	// Cached is the number of modules taken from the module cache (see
	// modCache) instead of being lowered.
	Cached int
	// Prog is the analysed program (see lower.Program.Blocking).
	Prog *lower.Program
}

// Lower runs the Go frontend and the semantic lowering.
func Lower(dir string, patterns []string) (*Lowered, error) {
	return LowerOverlay(dir, nil, patterns)
}

// LowerOverlay is Lower with an overlay (see Options.Overlay).
func LowerOverlay(dir string, overlay map[string][]byte, patterns []string) (*Lowered, error) {
	prog, err := loader.LoadOverlay(dir, overlay, patterns...)
	if err != nil {
		if le, ok := err.(*loader.Error); ok {
			var lines []string
			for _, d := range le.Diags {
				lines = append(lines, d.String())
			}
			return nil, &DiagError{Layer: "go", Lines: lines}
		}
		return nil, err
	}
	if len(prog.Roots) == 0 {
		return nil, fmt.Errorf("goesm: no packages to build")
	}
	var entries []string
	for _, r := range prog.Roots {
		entries = append(entries, r.PkgPath)
	}
	lp := lower.NewProgram(prog.Fset, prog.All, prog.Std)
	lp.Deps = prog.Deps
	lp.SetEntries(entries)
	opts := lower.Options{Entries: entries}
	var mods []*lower.Module
	cached := 0
	if c := openCache(); c != nil {
		mods, cached = lowerCached(c, lp, prog.Std, overlay, opts)
	} else {
		mods = lp.LowerAll(opts)
	}
	if len(lp.Diags) > 0 {
		var lines []string
		for _, d := range lp.SortedDiags() {
			lines = append(lines, d.String())
		}
		return nil, &DiagError{Layer: "goesm", Lines: lines}
	}
	l := &Lowered{Mods: mods, Entries: entries, Cached: cached, Prog: lp}
	for _, d := range lp.SortedWarns() {
		l.Warnings = append(l.Warnings, d.String())
	}
	return l, nil
}

// jsPath is where the module of a Go package is written below jsDir.
func jsPath(jsDir, importPath string) string {
	return filepath.Join(jsDir, filepath.FromSlash(lower.ModuleFile(importPath)))
}

// WriteJS writes generated modules and the embedded runtime to dir: the
// module of Go package p at p.js and the runtime at @goesm/runtime/*.js
// (see lower.ModuleFile), for internal/link to join.
func WriteJS(dir string, mods []*lower.Module) error {
	for _, m := range mods {
		p := jsPath(dir, m.Path)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			return err
		}
		ts := m.JS
		for _, f := range m.Files {
			// //goesm:import of a file: relative to where the module is.
			if old, rel := lower.JSImportSpecifier(p, f); old != "" {
				ts = strings.ReplaceAll(ts, old, rel)
			}
		}
		if err := os.WriteFile(p, []byte(ts), 0o644); err != nil {
			return err
		}
	}
	return fs.WalkDir(goesmruntime.Files, "src", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := goesmruntime.Files.ReadFile(path)
		if err != nil {
			return err
		}
		out := filepath.Join(dir, filepath.FromSlash(filepath.Dir(lower.RuntimeFile)), filepath.Base(path))
		if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
			return err
		}
		return os.WriteFile(out, data, 0o644)
	})
}

// Linked is a program linked into one ES module.
type Linked struct {
	JS       []byte // not minified; starts with runtime.Notice in a /*! */ comment
	Entry    string // import path of the package built
	Warnings []string
	// ImportedBy maps each package the program imports, directly or not, to
	// the packages that import it, sorted.
	ImportedBy map[string][]string
	// BytesByPackage is what each package keeps after dead code is removed,
	// in bytes of unminified output, by import path; the runtime is
	// "@goesm/runtime".
	BytesByPackage map[string]int
	// BytesByFile splits BytesByPackage by Go file, "<import path>/<file>.go";
	// what no Go file produced stays under the import path alone.
	BytesByFile map[string]int
}

// Link lowers the package pattern in dir and links it into one ES module.
// shortNames gives the top-level names the shortest names (link.Options).
func Link(dir string, patterns []string, shortNames bool) (*Linked, error) {
	l, err := Lower(dir, patterns)
	if err != nil {
		return nil, err
	}
	if len(l.Entries) != 1 {
		return nil, fmt.Errorf("goesm: a bundle starts from one package, got %d; build them one by one", len(l.Entries))
	}
	entry := l.Entries[0]
	jsDir, err := os.MkdirTemp("", "goesm-js-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(jsDir)
	if err := WriteJS(jsDir, l.Mods); err != nil {
		return nil, err
	}
	lineFiles := map[string][]string{}
	for _, m := range l.Mods {
		lineFiles[lower.ModuleFile(m.Path)] = m.LineFiles
	}
	res, err := link.Link(jsDir, jsPath(jsDir, entry), link.Options{ShortNames: shortNames, LineFiles: lineFiles})
	if err != nil {
		return nil, &DiagError{Layer: "link", Lines: []string{err.Error()}}
	}
	js := append([]byte("/*!\n"+goesmruntime.Notice+"*/\n"), res.JS...)
	return &Linked{JS: js, Entry: entry, Warnings: l.Warnings, ImportedBy: importedBy(l.Prog), BytesByPackage: packageSizes(res.Sizes), BytesByFile: packageSizes(res.BytesByFile)}, nil
}

// packageSizes turns the linker's keys (module file p.js, the runtime's
// files below @goesm/runtime/, optionally followed by /<file>.go) into
// import paths: "p", "p/file.go", "@goesm/runtime".
func packageSizes(byModule map[string]int) map[string]int {
	out := map[string]int{}
	for key, n := range byModule {
		key = filepath.ToSlash(key)
		if strings.HasPrefix(key, runtimePkg+"/") {
			key = runtimePkg
		} else if mod, file, ok := strings.Cut(key, ".js/"); ok {
			key = mod + "/" + file
		} else {
			key = strings.TrimSuffix(key, ".js")
		}
		out[key] += n
	}
	return out
}

// runtimePkg is the module directory of the embedded runtime.
const runtimePkg = "@goesm/runtime"

// importedBy inverts the import graph of the program's packages.
func importedBy(p *lower.Program) map[string][]string {
	m := map[string][]string{}
	for _, pkg := range p.Pkgs {
		for path := range pkg.Imports {
			m[path] = append(m[path], pkg.PkgPath)
		}
	}
	for _, by := range m {
		sort.Strings(by)
	}
	return m
}

// Build runs the whole pipeline and writes OutDir/<package name>.js,
// minified with tdewolff/minify when opts.Minify is set.
func Build(opts Options) (*Result, error) {
	if opts.OutDir == "" {
		opts.OutDir = "dist"
	}
	ln, err := Link(opts.Dir, opts.Patterns, opts.Minify)
	if err != nil {
		return nil, err
	}
	code := ln.JS
	if opts.Minify {
		var b bytes.Buffer
		if err := jsmin.Minify(minifier.New(), &b, bytes.NewReader(code), nil); err != nil {
			return nil, err
		}
		code = b.Bytes()
	}
	outDir := opts.OutDir
	if !filepath.IsAbs(outDir) {
		outDir = filepath.Join(opts.Dir, outDir)
	}
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return nil, err
	}
	out := filepath.Join(outDir, ln.Entry[strings.LastIndex(ln.Entry, "/")+1:]+".js")
	if err := os.WriteFile(out, code, 0o644); err != nil {
		return nil, err
	}
	return &Result{Outputs: []string{out}, Warnings: ln.Warnings}, nil
}
