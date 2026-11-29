// Package runtime embeds the @goesm/runtime JavaScript sources so that the
// goesm binary is self-contained. The runtime is written in standard
// JavaScript and is emitted next to the generated modules
// (@goesm/runtime/*.js); goesm never executes it.
package runtime

import (
	"embed"
	"regexp"
	"strings"
	"sync"
)

// Files holds runtime/src/*.js.
//
//go:embed src/*.js
var Files embed.FS

// NativeName is the export of runtime/src/natives.js implementing the
// standard library function with the given types.Func.FullName.
func NativeName(fullName string) string {
	var b strings.Builder
	b.WriteString("native$")
	for _, r := range fullName {
		if r == '_' || 'a' <= r && r <= 'z' || 'A' <= r && r <= 'Z' || '0' <= r && r <= '9' {
			b.WriteRune(r)
		} else {
			b.WriteByte('$')
		}
	}
	return b.String()
}

var natives = sync.OnceValue(func() map[string]bool {
	src, _ := Files.ReadFile("src/natives.js")
	set := map[string]bool{}
	for _, m := range regexp.MustCompile(`function (native\$[\w$]+)\(|(native\$[\w$]+) = `).FindAllSubmatch(src, -1) {
		set[string(m[1])+string(m[2])] = true
	}
	return set
})

// HasNative reports whether the runtime implements the native NativeName(fullName).
func HasNative(fullName string) bool { return natives()[NativeName(fullName)] }

// Notice is the copyright notice and BSD-3-Clause license of goesm and of
// the Go standard library. Every module goesm builds contains code of both,
// and the license asks that it travel with the code: build.Link puts it at
// the head of the module as a /*! */ comment, which minifiers keep.
//
//go:embed NOTICE.txt
var Notice string
