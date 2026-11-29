package lower

import (
	"fmt"
	"go/ast"
	"go/token"
	"go/types"
	"strings"
)

// blockAt marks the unit blocking because of an operation of its own body
// at pos; the first one is kept for WhyAsync.
func (u *unit) blockAt(pos token.Pos) {
	u.blocking = true
	if !u.blockPos.IsValid() {
		u.blockPos = pos
	}
}

// WhyAsync explains why the function named fn (types.Func.FullName, e.g.
// "(*webtyp.com/json.jsonReader).String") is lowered to an async function:
// one line per step, from fn down to the operation that blocks (a channel
// operation, a select, a waiting lock, a JavaScript import returning a
// Promise). Each step names the call that makes the previous function wait.
// A function that is not async gets one line saying so; an unknown name, an
// error.
func (p *Program) WhyAsync(fn string) ([]string, error) {
	byKey := make(map[any]*unit, len(p.units))
	var start *unit
	for _, u := range p.units {
		byKey[u.key] = u
		if f, ok := u.key.(*types.Func); ok && f.FullName() == fn {
			start = u
		}
	}
	if start == nil {
		return nil, fmt.Errorf("goesm: no function %s in the program; write it as Go prints it, e.g. (*example.com/pkg.T).Method or example.com/pkg.Func", fn)
	}
	if !p.async[start.key] {
		return []string{fn + " is not async"}, nil
	}
	// Each unit records the cause it was marked async for (asyncWhy); a unit
	// refineBlocking left as the first analysis decided records it there
	// (firstWhy). The recorded causes were marked before the unit, so the
	// chain ends.
	var lines []string
	seen := map[any]bool{}
	for key := start.key; ; {
		seen[key] = true
		cause, ok := p.asyncWhy[key]
		note := ""
		if !ok {
			cause = p.firstWhy[key]
			note = " (decided before the code reachable from the entries was known)"
		}
		name := p.unitName(key)
		switch c := cause.(type) {
		case nil:
			return append(lines, name+" is async, with no recorded cause"+note), nil
		case *unit:
			return append(lines, fmt.Sprintf("%s blocks at %s%s", name, p.Fset.Position(c.blockPos), note)), nil
		case *ast.CallExpr:
			return append(lines, fmt.Sprintf("%s waits for a lock at %s%s", name, p.Fset.Position(c.Pos()), note)), nil
		case *ast.SelectorExpr:
			return append(lines, fmt.Sprintf("%s calls a waiting Lock method value at %s%s", name, p.Fset.Position(c.Pos()), note)), nil
		}
		lines = append(lines, fmt.Sprintf("%s calls %s%s", name, p.unitName(cause), note))
		if seen[cause] || byKey[cause] == nil {
			return lines, nil
		}
		key = cause
	}
}

// unitName is how WhyAsync names a unit key: a function's full name, or a
// function literal or range-over-func body by its position.
func (p *Program) unitName(key any) string {
	switch k := key.(type) {
	case *types.Func:
		return k.FullName()
	case *ast.FuncLit:
		return "func literal at " + p.Fset.Position(k.Pos()).String()
	case *ast.RangeStmt:
		return "range-over-func body at " + p.Fset.Position(k.Pos()).String()
	}
	return strings.TrimSpace(fmt.Sprint(key))
}
