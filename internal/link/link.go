// Package link joins the ES modules goesm writes (one per Go package, plus
// the runtime and the files //goesm:import names) into one standard ES
// module, keeping only the declarations the program can reach.
//
// Modules are evaluated in ES order (a depth-first walk of the imports from
// the entry, each module after the ones it imports). Every top-level name
// gets a name unique in the output; an import takes the final name of what
// it imports, through export lists and export * chains, and a namespace
// import (import * as ns) is replaced, member by member, by the final names
// of the members it reads.
//
// Dead code is left out by references: the roots are the statements with
// effects and the entry's exports; a declaration is kept when a kept
// statement names it. A function or class declaration has no effect, and
// neither has a variable whose initializer is a literal, a function, a
// reference, or is marked /* @__PURE__ */ (at the start of a line, as goesm
// and its runtime write top-level declarations). Go's rule for method
// tables, which needs Go's types, was applied before (internal/lower,
// reach.go): a method is in its type's table only if the program may call
// it.
package link

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/tdewolff/parse/v2"
	"github.com/tdewolff/parse/v2/js"
)

// Result is a linked program.
type Result struct {
	JS []byte
	// Sizes is the size, in bytes of unminified output, of what each module
	// keeps, keyed by its path relative to the root given to Link.
	Sizes map[string]int
	// BytesByFile splits Sizes by the source file each kept statement came
	// from (Options.LineFiles), keyed "<module path>/<file>"; what has no
	// source file stays under the module path alone.
	BytesByFile map[string]int
}

// Options for Link.
type Options struct {
	// ShortNames gives the top-level names the shortest names no module
	// uses, the most used first, for output that a minifier then shrinks:
	// a minifier leaves a module's top-level names as they are.
	ShortNames bool
	// LineFiles names, for each module (path relative to root), the source
	// file of each of its lines (0-based; "" for none): lower.Module.LineFiles.
	LineFiles map[string][]string
}

// Link links the module at entry (a file below root) and everything it
// imports. Imports that are not relative paths ("node:path",
// "cloudflare:sockets") stay imports of the output.
func Link(root, entry string, opts Options) (*Result, error) {
	l := &linker{root: root, mods: map[string]*module{}, tokens: map[string]bool{}, short: opts.ShortNames, lineFiles: opts.LineFiles}
	e, err := l.load(entry)
	if err != nil {
		return nil, err
	}
	if err := l.walk(e); err != nil {
		return nil, err
	}
	l.name()
	l.reach(e)
	return l.print(e)
}

type linker struct {
	root   string
	mods   map[string]*module // by absolute path
	order  []*module          // ES evaluation order
	tokens map[string]bool    // every identifier-like token of every module
	final  map[*module]map[string]string
	nsObj  map[*module]string // modules whose namespace is used as a value → its object
	extern []*externImport
	short  bool
	// lineFiles: Options.LineFiles.
	lineFiles map[string][]string
}

type module struct {
	path    string
	idx     int
	ast     *js.AST
	pure    map[string]bool
	top     map[string]*js.Var // declared at the top level
	undecl  map[string]*js.Var // used at the top level without a declaration (imports, globals)
	imports []*importDecl
	exports map[string]exportOf // exported name → where it comes from
	stars   []*module           // export * from
	stmts   []*stmt
	tokens  map[string]bool
	ns      map[string]*importDecl // namespace import local → its import
	named   map[string]namedImport // named import local → its import
	dyn     []dynImport            // import("...") of a file
	static  int                    // static imports of this module by others
	dynamic int                    // import("...") calls of this module
	walked  bool
	declAt  map[string]int // top-level declared name → line of its declaration
	declOn  map[int]bool   // lines where a top-level declaration starts
}

// dynImport is an import("...") of a file: the output has the module, and
// the call becomes Promise.resolve of its namespace object.
type dynImport struct {
	call *js.CallExpr
	mod  *module
}

type importDecl struct {
	spec string
	mod  *module       // nil for an external module
	ext  *externImport // for an external module
}

type namedImport struct {
	imp  *importDecl
	name string // the imported name
}

type exportOf struct {
	local string      // a top-level name or import local of the module
	from  *importDecl // export { name as x } from "...": the module re-exported
	name  string      // the name re-exported from it
}

type externImport struct {
	spec  string
	local string // the namespace the output imports it as
}

// stmt is a top-level statement and what it declares and names.
type stmt struct {
	node  js.IStmt
	decls []string
	file  string // source file of the statement ("" when none: Options.LineFiles)
	pure  bool
	refs  []ref
	kept  bool
}

// declRE finds a top-level declaration at the start of a line, as goesm
// and its runtime write them.
var declRE = regexp.MustCompile(`(?m)^(?:export )?(?:async )?(?:function\*? |class |const |let |var )([A-Za-z_$][\w$]*)`)

// declLines maps each top-level name declared at the start of a line to
// that line (0-based).
func declLines(src []byte) (map[string]int, map[int]bool) {
	at, on := map[string]int{}, map[int]bool{}
	line, last := 0, 0
	for _, loc := range declRE.FindAllSubmatchIndex(src, -1) {
		line += bytes.Count(src[last:loc[0]], []byte{'\n'})
		last = loc[0]
		on[line] = true
		if name := string(src[loc[2]:loc[3]]); name != "" {
			if _, ok := at[name]; !ok {
				at[name] = line
			}
		}
	}
	return at, on
}

// stmtFile is the source file of a statement that declares decls: the first
// line with a file, from its declaration on, before the next declaration.
func (l *linker) stmtFile(m *module, decls []string) string {
	files := l.lineFiles[l.rel(m.path)]
	if files == nil || len(decls) == 0 {
		return ""
	}
	start, ok := m.declAt[decls[0]]
	if !ok {
		return ""
	}
	for i := start; i < len(files); i++ {
		if files[i] != "" {
			return files[i]
		}
		if i > start && m.declOn[i] {
			break
		}
	}
	return ""
}

// ref is a name read by a statement: a top-level name of module mod.
type ref struct {
	mod  *module
	name string
}

var (
	tokenRE = regexp.MustCompile(`[A-Za-z_$][\w$]*`)
	// pureRE finds the top-level declarations marked pure: goesm and its
	// runtime write them at the start of a line.
	pureRE = regexp.MustCompile(`(?m)^(?:export )?(?:const|let|var) ([A-Za-z_$][\w$]*) = /\* @__PURE__ \*/`)
)

func (l *linker) load(path string) (*module, error) {
	if m := l.mods[path]; m != nil {
		return m, nil
	}
	src, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	ast, err := js.Parse(parse.NewInputBytes(src), js.Options{})
	if err != nil {
		return nil, fmt.Errorf("%s: %v", l.rel(path), err)
	}
	m := &module{
		path: path, idx: len(l.mods), ast: ast,
		pure: map[string]bool{}, top: map[string]*js.Var{}, undecl: map[string]*js.Var{},
		exports: map[string]exportOf{}, tokens: map[string]bool{},
		ns: map[string]*importDecl{}, named: map[string]namedImport{},
	}
	l.mods[path] = m
	if l.lineFiles[l.rel(path)] != nil {
		m.declAt, m.declOn = declLines(src)
	}
	for _, g := range pureRE.FindAllSubmatch(src, -1) {
		m.pure[string(g[1])] = true
	}
	for _, t := range tokenRE.FindAll(src, -1) {
		m.tokens[string(t)] = true
		l.tokens[string(t)] = true
	}
	for _, v := range ast.Declared {
		m.top[string(v.Data)] = v
	}
	for _, v := range ast.Undeclared {
		m.undecl[string(v.Data)] = v
	}
	return m, nil
}

func (l *linker) rel(path string) string {
	if r, err := filepath.Rel(l.root, path); err == nil && !strings.HasPrefix(r, "..") {
		return filepath.ToSlash(r)
	}
	return path
}

func unquote(b []byte) string {
	s := string(b)
	if len(s) >= 2 && (s[0] == '"' || s[0] == '\'') {
		if u, err := strconv.Unquote(`"` + s[1:len(s)-1] + `"`); err == nil {
			return u
		}
		return s[1 : len(s)-1]
	}
	return s
}

func (l *linker) importOf(m *module, spec string) (*importDecl, error) {
	if !strings.HasPrefix(spec, "./") && !strings.HasPrefix(spec, "../") && !strings.HasPrefix(spec, "/") {
		if !builtinModule(spec) {
			return nil, fmt.Errorf("%s: cannot resolve module %q of a //goesm:import directive: it is not a file next to the Go package (npm packages are not resolved)", strings.TrimSuffix(l.rel(m.path), ".js"), spec)
		}
		for _, e := range l.extern {
			if e.spec == spec {
				return &importDecl{spec: spec, ext: e}, nil
			}
		}
		e := &externImport{spec: spec}
		l.extern = append(l.extern, e)
		return &importDecl{spec: spec, ext: e}, nil
	}
	path := spec
	if !filepath.IsAbs(path) {
		path = filepath.Join(filepath.Dir(m.path), filepath.FromSlash(spec))
	}
	dep, err := l.load(path)
	if err != nil {
		return nil, err
	}
	return &importDecl{spec: spec, mod: dep}, nil
}

// builtinModule reports whether spec names a module built into the
// JavaScript runtime, which the output keeps importing.
func builtinModule(spec string) bool {
	for _, p := range []string{"node:", "bun:", "cloudflare:"} {
		if strings.HasPrefix(spec, p) {
			return true
		}
	}
	return false
}

// walk reads the imports and exports of m and of everything it imports,
// and appends each module to l.order after the modules it imports.
func (l *linker) walk(m *module) error {
	if m.walked {
		return nil
	}
	m.walked = true
	for _, n := range m.ast.List {
		switch s := n.(type) {
		case *js.ImportStmt:
			imp, err := l.importOf(m, unquote(s.Module))
			if err != nil {
				return err
			}
			m.imports = append(m.imports, imp)
			if len(s.Default) > 0 {
				m.named[string(s.Default)] = namedImport{imp, "default"}
			}
			for _, a := range s.List {
				local := string(a.Binding)
				if string(a.Name) == "*" {
					m.ns[local] = imp
					continue
				}
				name := unquote(a.Name)
				if name == "" {
					name = local
				}
				m.named[local] = namedImport{imp, name}
			}
		case *js.ExportStmt:
			switch {
			case s.Decl != nil && s.Default:
				names := declNames(s.Decl)
				if len(names) != 1 {
					return fmt.Errorf("%s: only a named function or class can be the default export", l.rel(m.path))
				}
				m.exports["default"] = exportOf{local: names[0]}
			case s.Decl != nil:
				for _, d := range declNames(s.Decl) {
					m.exports[d] = exportOf{local: d}
				}
			case len(s.Module) > 0:
				imp, err := l.importOf(m, unquote(s.Module))
				if err != nil {
					return err
				}
				m.imports = append(m.imports, imp)
				if imp.mod == nil {
					return fmt.Errorf("%s: re-exporting %s is not supported", l.rel(m.path), imp.spec)
				}
				for _, a := range s.List {
					if string(a.Binding) == "*" && len(a.Name) == 0 {
						m.stars = append(m.stars, imp.mod)
						continue
					}
					exported := unquote(a.Binding)
					name := unquote(a.Name)
					if name == "" {
						name = exported
					}
					m.exports[exported] = exportOf{from: imp, name: name}
				}
			default:
				for _, a := range s.List {
					exported := unquote(a.Binding)
					local := string(a.Name)
					if local == "" {
						local = exported
					}
					m.exports[exported] = exportOf{local: local}
				}
			}
		}
	}
	dv := &dynVisitor{}
	js.Walk(dv, m.ast)
	for _, call := range dv.calls {
		spec := unquote(call.Args.List[0].Value.(*js.LiteralExpr).Data)
		imp, err := l.importOf(m, spec)
		if err != nil {
			return err
		}
		if imp.mod == nil {
			continue // import("node:...") stays
		}
		m.imports = append(m.imports, imp)
		m.dyn = append(m.dyn, dynImport{call, imp.mod})
		imp.mod.dynamic++
	}
	for _, imp := range m.imports[:len(m.imports)-len(m.dyn)] {
		if imp.mod != nil {
			imp.mod.static++
		}
	}
	for _, imp := range m.imports {
		if imp.mod != nil {
			if err := l.walk(imp.mod); err != nil {
				return err
			}
		}
	}
	l.order = append(l.order, m)
	return nil
}

// deferred reports whether only import("...") calls load m: its code then
// runs when it is first imported.
func (m *module) deferred() bool { return m.dynamic > 0 && m.static == 0 }

// dynVisitor finds the import("...") calls with a constant specifier.
type dynVisitor struct{ calls []*js.CallExpr }

func (v *dynVisitor) Enter(n js.INode) js.IVisitor {
	if c, ok := n.(*js.CallExpr); ok && isDynImport(c) {
		v.calls = append(v.calls, c)
	}
	return v
}

func (v *dynVisitor) Exit(js.INode) {}

func isDynImport(c *js.CallExpr) bool {
	f, ok := c.X.(*js.LiteralExpr)
	if !ok || f.TokenType != js.ImportToken || len(c.Args.List) != 1 {
		return false
	}
	a, ok := c.Args.List[0].Value.(*js.LiteralExpr)
	return ok && a.TokenType == js.StringToken
}

func declNames(n js.INode) []string {
	switch d := n.(type) {
	case *js.FuncDecl:
		if d.Name != nil {
			return []string{string(d.Name.Data)}
		}
	case *js.ClassDecl:
		if d.Name != nil {
			return []string{string(d.Name.Data)}
		}
	case *js.VarDecl:
		var names []string
		for _, b := range d.List {
			names = append(names, bindingNames(b.Binding)...)
		}
		return names
	}
	return nil
}

func bindingNames(b js.IBinding) []string {
	switch x := b.(type) {
	case *js.Var:
		return []string{string(x.Data)}
	case *js.BindingArray:
		var names []string
		for _, e := range x.List {
			names = append(names, bindingNames(e.Binding)...)
		}
		if x.Rest != nil {
			names = append(names, bindingNames(x.Rest)...)
		}
		return names
	case *js.BindingObject:
		var names []string
		for _, e := range x.List {
			names = append(names, bindingNames(e.Value.Binding)...)
		}
		if x.Rest != nil {
			names = append(names, string(x.Rest.Data))
		}
		return names
	}
	return nil
}

// resolve follows name, exported by or local to m, to the module that
// declares it and its name there.
func (l *linker) resolve(m *module, name string, seen map[*module]bool) (*module, string, bool) {
	if seen[m] {
		return nil, "", false
	}
	seen[m] = true
	if e, ok := m.exports[name]; ok {
		if e.from != nil {
			return l.resolve(e.from.mod, e.name, map[*module]bool{})
		}
		return l.resolveLocal(m, e.local)
	}
	for _, s := range m.stars {
		if t, n, ok := l.resolve(s, name, seen); ok {
			return t, n, true
		}
	}
	return nil, "", false
}

// resolveLocal follows local, a top-level name or import local of m.
func (l *linker) resolveLocal(m *module, local string) (*module, string, bool) {
	if _, ok := m.top[local]; ok {
		return m, local, true
	}
	if ni, ok := m.named[local]; ok && ni.imp.mod != nil {
		return l.resolve(ni.imp.mod, ni.name, map[*module]bool{})
	}
	return nil, "", false
}

// name gives every top-level name a name unique in the output: its own if
// no other module has a token spelled so, else one that no module has.
func (l *linker) name() {
	l.final = map[*module]map[string]string{}
	owners := map[string]int{}
	for _, m := range l.order {
		for t := range m.tokens {
			owners[t]++
		}
	}
	used := map[string]bool{}
	for _, m := range l.order {
		f := map[string]string{}
		names := make([]string, 0, len(m.top))
		for n := range m.top {
			names = append(names, n)
		}
		sort.Strings(names)
		for _, n := range names {
			final := n
			if owners[n] > 1 || used[n] {
				for i := m.idx; ; i++ {
					final = n + "$" + strconv.Itoa(i) + "$"
					if !l.tokens[final] && !used[final] {
						break
					}
				}
			}
			used[final] = true
			f[n] = final
		}
		l.final[m] = f
	}
	if l.short {
		l.shorten(used)
	}
	for i, e := range l.extern {
		for k := i; ; k++ {
			e.local = "$ext$" + strconv.Itoa(k) + "$"
			if !l.tokens[e.local] && !used[e.local] {
				break
			}
		}
		used[e.local] = true
	}
}

// shorten renames every top-level name to the shortest name that no module
// spells and that is not a reserved word, the most used names first.
func (l *linker) shorten(used map[string]bool) {
	type binding struct {
		m    *module
		name string
		uses int
	}
	var all []binding
	for _, m := range l.order {
		for n, v := range m.top {
			all = append(all, binding{m, n, int(v.Uses)})
		}
	}
	sort.SliceStable(all, func(i, j int) bool {
		if all[i].uses != all[j].uses {
			return all[i].uses > all[j].uses
		}
		if all[i].m.idx != all[j].m.idx {
			return all[i].m.idx < all[j].m.idx
		}
		return all[i].name < all[j].name
	})
	next := 0
	for _, b := range all {
		for {
			cand := shortName(next)
			next++
			if !l.tokens[cand] && !used[cand] && !reserved[cand] {
				l.final[b.m][b.name] = cand
				used[cand] = true
				break
			}
		}
	}
}

const (
	nameFirst = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$"
	nameRest  = nameFirst + "0123456789"
)

// shortName is the i-th identifier in order of length.
func shortName(i int) string {
	b := []byte{nameFirst[i%len(nameFirst)]}
	i /= len(nameFirst)
	for i > 0 {
		i--
		b = append(b, nameRest[i%len(nameRest)])
		i /= len(nameRest)
	}
	return string(b)
}

// reserved are the words an identifier cannot be, and the names whose
// meaning the global scope fixes.
var reserved = map[string]bool{
	"do": true, "if": true, "in": true, "as": true, "of": true, "for": true, "let": true, "new": true, "try": true, "var": true,
	"case": true, "else": true, "enum": true, "eval": true, "null": true, "this": true, "true": true, "void": true, "with": true,
	"await": true, "break": true, "catch": true, "class": true, "const": true, "false": true, "super": true, "throw": true,
	"while": true, "yield": true, "delete": true, "export": true, "import": true, "public": true, "return": true, "static": true,
	"switch": true, "typeof": true, "default": true, "extends": true, "finally": true, "package": true, "private": true,
	"continue": true, "debugger": true, "function": true, "arguments": true, "interface": true, "protected": true,
	"implements": true, "instanceof": true, "undefined": true, "NaN": true, "Infinity": true,
}

// root returns the variable a use links to.
func root(v *js.Var) *js.Var {
	for v.Link != nil {
		v = v.Link
	}
	return v
}

// collect reads, for each top-level statement of m, what it declares,
// whether it has effects and what it names.
func (l *linker) collect(m *module) {
	for _, n := range m.ast.List {
		node := n
		if e, ok := n.(*js.ExportStmt); ok {
			if e.Decl == nil {
				continue // an export list: no code
			}
			node = e.Decl.(js.IStmt)
		}
		if _, ok := node.(*js.ImportStmt); ok {
			continue
		}
		s := &stmt{node: node, decls: declNames(node)}
		s.file = l.stmtFile(m, s.decls)
		s.pure = l.pureStmt(m, node)
		v := &refVisitor{l: l, m: m, s: s, seen: map[ref]bool{}}
		js.Walk(v, node)
		m.stmts = append(m.stmts, s)
	}
}

type refVisitor struct {
	l    *linker
	m    *module
	s    *stmt
	seen map[ref]bool
}

func (v *refVisitor) add(r ref) {
	if !v.seen[r] {
		v.seen[r] = true
		v.s.refs = append(v.s.refs, r)
	}
}

func (v *refVisitor) Enter(n js.INode) js.IVisitor {
	switch x := n.(type) {
	case *js.DotExpr:
		if id, ok := x.X.(*js.Var); ok {
			r := root(id)
			if imp, ok := v.m.ns[string(r.Data)]; ok && v.m.undecl[string(r.Data)] == r && imp.mod != nil {
				if t, tn, ok := v.l.resolve(imp.mod, memberName(x.Y), map[*module]bool{}); ok {
					v.add(ref{t, tn})
				}
				return nil
			}
		}
	case *js.CallExpr:
		for _, d := range v.m.dyn {
			if d.call == x {
				v.nsValue(d.mod)
				return nil
			}
		}
	case *js.Var:
		r := root(x)
		name := string(r.Data)
		if imp, ok := v.m.ns[name]; ok && v.m.undecl[name] == r && imp.mod != nil {
			v.nsValue(imp.mod) // the namespace itself, not one of its members
			return v
		}
		if v.m.top[name] == r {
			v.add(ref{v.m, name})
		} else if v.m.undecl[name] == r {
			if t, tn, ok := v.l.resolveLocal(v.m, name); ok {
				v.add(ref{t, tn})
			}
		}
	}
	return v
}

func (v *refVisitor) Exit(js.INode) {}

// nsValue records that the statement uses the namespace of t as a value: it
// reaches every export of t.
func (v *refVisitor) nsValue(t *module) {
	if _, ok := v.l.nsObj[t]; !ok {
		v.l.nsObj[t] = ""
	}
	for name := range v.l.exportNames(t, map[*module]bool{}) {
		if r, rn, ok := v.l.resolve(t, name, map[*module]bool{}); ok {
			v.add(ref{r, rn})
		}
	}
}

// exportNames are the names m exports, also through export *.
func (l *linker) exportNames(m *module, seen map[*module]bool) map[string]bool {
	names := map[string]bool{}
	if seen[m] {
		return names
	}
	seen[m] = true
	for _, s := range m.stars {
		for n := range l.exportNames(s, seen) {
			if n != "default" {
				names[n] = true
			}
		}
	}
	for n := range m.exports {
		names[n] = true
	}
	return names
}

// memberName is the name of a member expression's property.
func memberName(y js.IExpr) string {
	switch p := y.(type) {
	case js.LiteralExpr:
		return string(p.Data)
	case *js.LiteralExpr:
		return string(p.Data)
	case *js.Var:
		return string(p.Data)
	}
	return ""
}

// pureStmt reports whether evaluating n has no effect.
func (l *linker) pureStmt(m *module, n js.IStmt) bool {
	switch d := n.(type) {
	case *js.FuncDecl:
		return true
	case *js.ClassDecl:
		return pureClass(d)
	case *js.VarDecl:
		for _, b := range d.List {
			if b.Default == nil {
				continue
			}
			names := bindingNames(b.Binding)
			if len(names) == 1 && m.pure[names[0]] {
				continue
			}
			if !pureExpr(b.Default) {
				return false
			}
		}
		return true
	case *js.EmptyStmt:
		return true
	}
	return false
}

func pureClass(c *js.ClassDecl) bool {
	if c.Extends != nil && !pureExpr(c.Extends) {
		return false
	}
	for _, e := range c.List {
		if e.StaticBlock != nil {
			return false
		}
		if e.Static && e.Init != nil && !pureExpr(e.Init) {
			return false
		}
	}
	return true
}

func pureExpr(e js.IExpr) bool {
	switch x := e.(type) {
	case *js.LiteralExpr, *js.Var, *js.FuncDecl, *js.ArrowFunc:
		return true
	case *js.ClassDecl:
		return pureClass(x)
	case *js.GroupExpr:
		return pureExpr(x.X)
	case *js.ArrayExpr:
		for _, el := range x.List {
			if el.Value != nil && !pureExpr(el.Value) {
				return false
			}
		}
		return true
	case *js.ObjectExpr:
		for _, p := range x.List {
			if p.Name != nil && p.Name.IsComputed() && !pureExpr(p.Name.Computed) {
				return false
			}
			if p.Value != nil && !pureExpr(p.Value) {
				return false
			}
		}
		return true
	case *js.UnaryExpr:
		return x.Op != js.DeleteToken && pureExpr(x.X)
	case *js.TemplateExpr:
		if x.Tag != nil {
			return false
		}
		for _, p := range x.List {
			if !pureExpr(p.Expr) {
				return false
			}
		}
		return true
	}
	return false
}

// reach marks the statements the program keeps.
func (l *linker) reach(entry *module) {
	l.nsObj = map[*module]string{}
	for _, m := range l.order {
		l.collect(m)
	}
	declaring := map[ref][]*stmt{}
	for _, m := range l.order {
		for _, s := range m.stmts {
			for _, d := range s.decls {
				declaring[ref{m, d}] = append(declaring[ref{m, d}], s)
			}
		}
	}
	var queue []*stmt
	keep := func(s *stmt) {
		if !s.kept {
			s.kept = true
			queue = append(queue, s)
		}
	}
	for _, m := range l.order {
		for _, s := range m.stmts {
			if !s.pure {
				keep(s)
			}
		}
	}
	for name := range entry.exports {
		if t, tn, ok := l.resolve(entry, name, map[*module]bool{}); ok {
			for _, s := range declaring[ref{t, tn}] {
				keep(s)
			}
		}
	}
	for len(queue) > 0 {
		s := queue[0]
		queue = queue[1:]
		for _, r := range s.refs {
			for _, d := range declaring[r] {
				keep(d)
			}
		}
	}
}

// print writes the kept statements in evaluation order.
func (l *linker) print(entry *module) (*Result, error) {
	var out bytes.Buffer
	res := &Result{Sizes: map[string]int{}, BytesByFile: map[string]int{}}
	for _, e := range l.extern {
		fmt.Fprintf(&out, "import * as %s from %s;\n", e.local, strconv.Quote(e.spec))
	}
	sentinels := map[string]*importDecl{}
	k := 0
	for t := range l.nsObj {
		for ; ; k++ {
			name := "$nsobj$" + strconv.Itoa(t.idx) + "$" + strconv.Itoa(k) + "$"
			if !l.tokens[name] {
				l.nsObj[t] = name
				k++
				break
			}
		}
	}
	for _, m := range l.order {
		for _, d := range m.dyn {
			if d.mod.deferred() {
				d.call.X = &js.Var{Data: []byte(l.nsObj[d.mod])}
				d.call.Args.List = nil
				continue
			}
			d.call.X = &js.Var{Data: []byte("Promise.resolve")}
			d.call.Args.List[0] = js.Arg{Value: &js.Var{Data: []byte(l.nsObj[d.mod])}}
		}
		for n, v := range m.top {
			v.Data = []byte(l.final[m][n])
		}
		k := 0
		for local, v := range m.undecl {
			if imp, ok := m.ns[local]; ok {
				if imp.ext != nil {
					v.Data = []byte(imp.ext.local)
					continue
				}
				var s string
				for ; ; k++ {
					s = "$ns$" + strconv.Itoa(m.idx) + "$" + strconv.Itoa(k) + "$"
					if !l.tokens[s] {
						break
					}
				}
				k++
				sentinels[s] = imp
				v.Data = []byte(s)
				continue
			}
			if ni, ok := m.named[local]; ok {
				if ni.imp.ext != nil {
					v.Data = []byte(ni.imp.ext.local + "." + ni.name)
					continue
				}
				t, tn, ok := l.resolve(ni.imp.mod, ni.name, map[*module]bool{})
				if !ok {
					return nil, fmt.Errorf("%s: %s is not exported by %s", l.rel(m.path), ni.name, ni.imp.spec)
				}
				v.Data = []byte(l.final[t][tn])
			}
		}
		start := out.Len()
		if m.deferred() {
			// Only import("...") loads it: its code runs at the first call,
			// as a module that is loaded when it is imported.
			obj := l.nsObj[m]
			fmt.Fprintf(&out, "let %s$p;\nconst %s = () => %s$p ??= (async () => {\n", obj, obj, obj)
		}
		rel := l.rel(m.path)
		kept := 0
		for _, s := range m.stmts {
			if s.kept {
				before := out.Len()
				s.node.JS(&out)
				out.WriteByte('\n')
				key := rel
				if s.file != "" {
					key = rel + "/" + s.file
				}
				res.BytesByFile[key] += out.Len() - before
				kept += out.Len() - before
			}
		}
		if obj, ok := l.nsObj[m]; ok {
			if m.deferred() {
				out.WriteString("return ")
				l.printNSObject(&out, m, "")
				out.WriteString("})();\n")
			} else {
				l.printNSObject(&out, m, obj)
			}
		}
		if n := out.Len() - start; n > 0 {
			res.Sizes[rel] = n
			if glue := n - kept; glue > 0 { // namespace objects, deferred wrappers
				res.BytesByFile[rel] += glue
			}
		}
	}
	code := out.Bytes()
	var err error
	code = nsRE.ReplaceAllFunc(code, func(b []byte) []byte {
		g := nsRE.FindSubmatch(b)
		imp := sentinels[string(g[1])]
		if imp == nil {
			return b
		}
		t, tn, ok := l.resolve(imp.mod, string(g[2]), map[*module]bool{})
		if !ok {
			err = fmt.Errorf("%s does not export %s", imp.spec, g[2])
			return b
		}
		return []byte(l.final[t][tn])
	})
	if err != nil {
		return nil, err
	}
	code = leftoverRE.ReplaceAllFunc(code, func(b []byte) []byte {
		if imp := sentinels[string(b)]; imp != nil {
			if obj := l.nsObj[imp.mod]; obj != "" {
				return []byte(obj)
			}
		}
		return b
	})
	if loc := leftoverRE.FindIndex(code); loc != nil {
		return nil, fmt.Errorf("internal error: a namespace import is used as a value: %s", code[loc[0]:min(loc[1]+40, len(code))])
	}
	var exp []string
	names := make([]string, 0, len(entry.exports))
	for n := range entry.exports {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		t, tn, ok := l.resolve(entry, n, map[*module]bool{})
		if !ok {
			return nil, fmt.Errorf("%s: export %s has no declaration", l.rel(entry.path), n)
		}
		f := l.final[t][tn]
		if f == n {
			exp = append(exp, f)
		} else if tokenRE.FindString(n) == n {
			exp = append(exp, f+" as "+n)
		} else {
			exp = append(exp, f+" as "+strconv.Quote(n))
		}
	}
	res.JS = code
	if len(exp) > 0 {
		res.JS = append(res.JS, []byte("export { "+strings.Join(exp, ", ")+" };\n")...)
	}
	return res, nil
}

// printNSObject writes the namespace object of m: a frozen object with a
// getter per export, as an ES module namespace object.
func (l *linker) printNSObject(out *bytes.Buffer, m *module, obj string) {
	names := l.exportNames(m, map[*module]bool{})
	sorted := make([]string, 0, len(names))
	for n := range names {
		sorted = append(sorted, n)
	}
	sort.Strings(sorted)
	var props []string
	for _, n := range sorted {
		t, tn, ok := l.resolve(m, n, map[*module]bool{})
		if !ok {
			continue
		}
		props = append(props, "get "+strconv.Quote(n)+"() { return "+l.final[t][tn]+"; }")
	}
	if obj == "" {
		fmt.Fprintf(out, "Object.freeze({ __proto__: null, %s });\n", strings.Join(props, ", "))
		return
	}
	fmt.Fprintf(out, "const %s = Object.freeze({ __proto__: null, %s });\n", obj, strings.Join(props, ", "))
}

var (
	nsRE       = regexp.MustCompile(`(\$ns\$\d+\$\d+\$)\.([A-Za-z_$][\w$]*)`)
	leftoverRE = regexp.MustCompile(`\$ns\$\d+\$\d+\$`)
)
