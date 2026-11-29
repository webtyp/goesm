// Command goesm builds Go packages into ES modules.
//
//	goesm build [-o dist] [-minify] [-v] ./main
//	goesm build -why-async '(*example.com/pkg.T).Method' ./main
//	goesm version
//
// Arguments are ordinary Go package patterns resolved by the go command.
package main

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"runtime/debug"
	"strings"

	"webtyp.com/goesm/internal/build"
)

func usage() {
	fmt.Fprintln(os.Stderr, `usage:
  goesm build [-o dist] [-minify] [-v] <package>
  goesm build -why-async <function> <package>
  goesm version`)
	os.Exit(2)
}

func main() {
	if len(os.Args) < 2 {
		usage()
	}
	cwd, _ := os.Getwd()
	switch os.Args[1] {
	case "build":
		fs := flag.NewFlagSet("build", flag.ExitOnError)
		out := fs.String("o", "dist", "output directory")
		minify := fs.Bool("minify", false, "minify output")
		verbose := fs.Bool("v", false, "list standard library functions that are not supported yet")
		whyAsync := fs.String("why-async", "", "print why this function becomes async, call by call down to what blocks, and write nothing; name it as Go prints it: (*example.com/pkg.T).Method")
		fs.Parse(os.Args[2:])
		if fs.NArg() == 0 {
			usage()
		}
		if *whyAsync != "" {
			l, err := build.Lower(cwd, fs.Args())
			if err != nil {
				fail(err)
			}
			lines, err := l.Prog.WhyAsync(*whyAsync)
			if err != nil {
				fail(err)
			}
			for _, line := range lines {
				fmt.Println(line)
			}
			return
		}
		res, err := build.Build(build.Options{Dir: cwd, Patterns: fs.Args(), OutDir: *out, Minify: *minify})
		if err != nil {
			fail(err)
		}
		warn(res.Warnings, *verbose)
		for _, o := range res.Outputs {
			rel, _ := filepath.Rel(cwd, o)
			fmt.Println(rel)
		}
	case "version", "-version", "--version":
		fmt.Println("goesm", goesmVersion())
	default:
		usage()
	}
}

// goesmVersion reports the module version recorded by go install / go get
// -tool, followed by the Go toolchain goesm was built with (its go/types
// decides which Go it accepts).
func goesmVersion() string {
	v := "(devel)"
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return v
	}
	if info.Main.Version != "" {
		v = info.Main.Version
	}
	v += " " + info.GoVersion
	return v
}

// warn names the standard library and dependency functions that the
// program may call but goesm cannot lower yet: they panic if called. -v
// gives each one's position and reason.
func warn(warnings []string, verbose bool) {
	if len(warnings) == 0 {
		return
	}
	if verbose {
		for _, w := range warnings {
			fmt.Fprintln(os.Stderr, w)
		}
	}
	fmt.Fprintf(os.Stderr, "goesm: %d standard library and dependency functions are not supported yet and panic if called", len(warnings))
	if !verbose {
		// A warning is "<pos>: <function> is not lowered and panics if called: <reason>".
		var names []string
		for _, w := range warnings {
			if i := strings.Index(w, " is not lowered"); i >= 0 {
				head := w[:i]
				names = append(names, head[strings.LastIndex(head, ": ")+2:])
			}
		}
		fmt.Fprintf(os.Stderr, ": %s (-v says why)", strings.Join(names, ", "))
	}
	fmt.Fprintln(os.Stderr)
}

func fail(err error) {
	var de *build.DiagError
	if errors.As(err, &de) {
		for _, l := range de.Lines {
			fmt.Fprintln(os.Stderr, l)
		}
		os.Exit(1)
	}
	fmt.Fprintln(os.Stderr, "goesm:", err)
	os.Exit(1)
}
