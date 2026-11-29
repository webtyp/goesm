//go:build !wasm

package build

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestWhyAsync explains an async function call by call down to the
// operation that blocks, through a call of a function value (the way a
// signal notifies its subscribers), and says so for a function that is not
// async.
func TestWhyAsync(t *testing.T) {
	dir := t.TempDir()
	src := `package main

var subscribers []func()

func notify() {
	for _, f := range subscribers {
		f()
	}
}

func wait() {
	ch := make(chan int)
	<-ch
}

func add() int { return 1 }

func main() {
	subscribers = append(subscribers, func() { wait() })
	notify()
	println(add())
}
`
	for name, body := range map[string]string{"go.mod": "module example.com/w\n\ngo 1.27\n", "main.go": src} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	l, err := Lower(dir, []string{"."})
	if err != nil {
		t.Fatal(err)
	}
	lines, err := l.Prog.WhyAsync("example.com/w.notify")
	if err != nil {
		t.Fatal(err)
	}
	got := strings.Join(lines, "\n")
	for _, want := range []string{
		"example.com/w.notify calls func literal at " + filepath.Join(dir, "main.go") + ":19:36",
		"calls example.com/w.wait",
		"example.com/w.wait blocks at " + filepath.Join(dir, "main.go") + ":13:2",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in:\n%s", want, got)
		}
	}
	if lines, _ := l.Prog.WhyAsync("example.com/w.add"); len(lines) != 1 || !strings.Contains(lines[0], "is not async") {
		t.Errorf("add: %v", lines)
	}
	if _, err := l.Prog.WhyAsync("example.com/w.missing"); err == nil {
		t.Error("an unknown function is an error")
	}
}
