// Package goesm compiles a Go program to one standard ES module: Go
// semantics lowered to JavaScript, with only the code the program reaches.
// It is a library: webtyp's site compiler (sitec) imports it, so building a
// page needs no program installed besides Go.
//
//	res, err := goesm.Build(goesm.Options{Dir: "web/browser", ShortNames: true})
//	// res.JS is the module, not minified; a minifier (webtyp.com/minify) shrinks it.
package goesm

import (
	"webtyp.com/goesm/internal/build"
)

// Options for Build.
type Options struct {
	// Dir is the directory of the main package to build, inside its module.
	Dir string
	// ShortNames gives the module's top-level names the shortest names it
	// can, for output a minifier then processes: a minifier leaves the
	// top-level names of a module as they are.
	ShortNames bool
}

// Result is a built program.
type Result struct {
	// JS is one ES module, not minified. It starts with the copyright
	// notice and license of goesm and Go in a /*! */ comment, which
	// minifiers keep: the license asks that it travel with the code.
	JS []byte
	// Warnings name standard library and dependency functions the program
	// may call that goesm cannot lower yet: they panic if called.
	Warnings []string
	// ImportedBy maps each package the program imports, directly or not, to
	// the packages that import it, sorted: ImportedBy["encoding/json"] says
	// who brings encoding/json into the module.
	ImportedBy map[string][]string
	// BytesByPackage is what each package keeps in JS, in bytes before
	// minifying, by import path ("@goesm/runtime" for the runtime): the
	// weight of each package in the module, after dead code is removed.
	BytesByPackage map[string]int
	// BytesByFile splits BytesByPackage by Go file, keyed
	// "<import path>/<file>.go": BytesByFile["example.com/shop/definition_gen.go"]
	// is what that file keeps. Code no Go file produced (imports, runtime
	// glue) stays under the import path alone.
	BytesByFile map[string]int
}

// Build compiles the main package in opts.Dir. A compile error lists one
// diagnostic per line, each with its position.
func Build(opts Options) (*Result, error) {
	ln, err := build.Link(opts.Dir, []string{"."}, opts.ShortNames)
	if err != nil {
		return nil, err
	}
	return &Result{JS: ln.JS, Warnings: ln.Warnings, ImportedBy: ln.ImportedBy, BytesByPackage: ln.BytesByPackage, BytesByFile: ln.BytesByFile}, nil
}
