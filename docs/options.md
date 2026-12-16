# Options

All options default to preserving as much of the original input as possible. Enable normalization, entity decoding, tree repair, or strict validation explicitly when needed.

- [Parsing Mode & Validation](#parsing-mode--validation)
- [Encoding & Line Endings](#encoding--line-endings)
- [Entities & Whitespace](#entities--whitespace)
- [HTML5 Tree Repair](#html5-tree-repair)
- [Filtering & Custom Rules](#filtering--custom-rules)
- [Metadata & Hooks](#metadata--hooks)
- [Examples](#examples)

---

## Parsing Mode & Validation

| Option | Type | Default | Description |
| - | - | - | - |
| `htmlMode` | `boolean` | `false` | Enables case-insensitive HTML tag/attribute normalization, `VoidElement` nodes for HTML void tags, raw-text scanning (`script`, `style`, `textarea`, `title`), `<plaintext>`, implicit HTML tag closure, and `<svg>`/`<math>` foreign contexts. |
| `strict` | `boolean` | `false` | Throws `UnexpectedTokenError` or `UnmatchedClosingTag` on malformed syntax, unmatched closing tags, or unclosed elements at EOF (`htmlMode` implicit closures remain allowed). |
| `xmlStrict` | `boolean` | `false` | Implies `strict: true` and enforces XML 1.0 constraints: forbids C0 controls, `--` in comments, unquoted/boolean attributes, duplicate attributes, root non-whitespace text (unless `context` is set), and requires a single root element. |
| `onError` | `function` | `undefined` | Diagnostic callback `(err: Error) => void` invoked on syntax, declaration, namespace, unmatched/stray close tag, and EOF unclosed-element errors without aborting permissive recovery. |
| `allowTagWhitespace` | `boolean` | `true` | Allows whitespace directly after `<` or inside `</` and `/ >`. Forced to `false` when `xmlStrict: true`. |
| `context` | `string` | `undefined` | Virtual parent tag name for fragment parsing (e.g. `"table"`, `"tbody"`, `"tr"`, `"ul"`, `"svg"`, `"script"`, `"textarea"`, `"pre"`). Parsed fragment nodes attach directly to `Document` without an outer wrapper element. |

---

## Encoding & Line Endings

| Option | Type | Default | Description |
| - | - | - | - |
| `encoding` | `string` | `undefined` | Explicit WHATWG `TextDecoder` encoding for `Buffer`, `Uint8Array`, and `ArrayBuffer` inputs (e.g. `"latin1"`, `"windows-1252"`, `"utf-16le"`). When omitted, UTF-8, UTF-16LE, and UTF-16BE BOMs are auto-detected, defaulting to UTF-8. |
| `stripBOM` | `boolean` | `true` | Strips one leading Byte Order Mark from the start of the input or stream. |
| `normalizeLineEndings` | `boolean` | `false` | Converts CRLF (`\r\n`) and standalone CR (`\r`) to LF (`\n`), including `\r` / `\n` pairs split across `StreamParser` chunks. |

---

## Entities & Whitespace

| Option | Type | Default | Description |
| - | - | - | - |
| `decodeEntities` | `boolean \| "html" \| "xml"` | `false` | Decodes character and entity references in text and attributes (`true` picks `"html"` in `htmlMode`, `"xml"` otherwise). Skips `<script>`, `<style>`, `<plaintext>`, comments, and CDATA. |
| `expandDtdEntities` | `boolean` | `false` | Expands internal `<!ENTITY name "...">` declarations from DOCTYPE subsets with cycle and expansion-size guards. Automatically defaults to `true` when `decodeEntities` is enabled. |
| `ignoreEmptyText` | `boolean` | `false` | Drops empty or whitespace-only text nodes. |
| `trimText` | `boolean` | `false` | Trims leading and trailing whitespace around each text node. Does not remove nodes that become `""`; use `ignoreEmptyText` for that. |
| `truncateText` | `boolean` | `false` | Collapses runs of whitespace within text nodes into a single `U+0020` space. |
| `trimAttributes` | `boolean` | `false` | Trims leading and trailing whitespace around each attribute value. |
| `truncateAttributes` | `boolean` | `false` | Collapses runs of whitespace within attribute values into a single `U+0020` space. |
| `trimComments` | `boolean` | `false` | Trims leading and trailing whitespace inside comment values. |
| `respectXmlSpace` | `boolean` | `true` | Honors `xml:space="preserve"` and `xml:space="default"` on elements when `trimText`, `truncateText`, or `ignoreEmptyText` are enabled. |

---

## HTML5 Tree Repair

`html5Repair` defaults to `false` and acts as a shorthand switch: setting `html5Repair: true` turns on `adoptionAgency`, `fosterParenting`, `insertImpliedElements`, and `normalizeForeignNames` together. Each of those four options still defaults to `false` on its own and can be explicitly overridden (`true` or `false`) independently of `html5Repair`.

With the exception of `normalizeForeignNames`, HTML5 tree repair transforms are **DOM-only** (`parse()` and DOM `StreamParser`).

| Option | Type | Default | Description |
| - | - | - | - |
| `html5Repair` | `boolean` | `false` | Shorthand that enables `adoptionAgency`, `fosterParenting`, `insertImpliedElements`, and `normalizeForeignNames` together when set to `true`. |
| `adoptionAgency` | `boolean` | `false` | Reopens active formatting elements (`<b>`, `<i>`, `<a>`, `<strong>`, etc.) across misnested closing boundaries *(DOM-only; defaults to `true` when `html5Repair: true`)*. |
| `fosterParenting` | `boolean` | `false` | Moves stray text/elements out of `<table>`, `<thead>`, `<tbody>`, `<tfoot>`, and `<tr>` before the enclosing `<table>` *(DOM-only; defaults to `true` when `html5Repair: true`)*. |
| `insertImpliedElements` | `boolean` | `false` | Automatically inserts an implied `<tbody>` around direct `<tr>` children inside `<table>` *(DOM-only; defaults to `true` when `html5Repair: true`)*. |
| `normalizeForeignNames` | `boolean` | `false` | Adjusts camelCase SVG tag names (`linearGradient`, `foreignObject`) and SVG/MathML attribute names (`viewBox`, `definitionURL`) in `htmlMode` *(defaults to `true` when `html5Repair: true`)*. |
| `wrapDocument` | `boolean` | `false` | Wraps top-level nodes into `<html><head></head><body>...</body></html>` *(DOM-only)* when no `<html>` root element is already present. |

---

## Filtering & Custom Rules

| Option | Type | Default | Description |
| - | - | - | - |
| `ignoreAttributes` | `boolean` | `false` | Omits all attributes from elements. |
| `ignoreComments` | `boolean` | `false` | Omits `Comment` nodes (and comment events in SAX mode). |
| `ignoreCDATA` | `boolean` | `false` | Omits `CDATA` nodes (and CDATA events in SAX mode). |
| `ignoreProcessingInstructions` | `boolean` | `false` | Omits `ProcessingInstruction` nodes (and PI events in SAX mode). |
| `booleanAttributeValue` | `string \| function` | `""` | Value assigned to valueless boolean attributes, or `(attrName, tagName) => string`. |
| `voidElements` | `string[]` | `[]` | Custom tag names treated as void elements (extends `HTML_VOID_ELEMENTS` when `htmlMode: true`). |
| `rawTextElements` | `string[]` | `[]` | Custom tag names whose body is scanned as raw text until `</tagName>`. |
| `preserveWhitespaceElements` | `string[]` | `[]` | Tag names whose descendant text skips `trimText`, `truncateText`, and `ignoreEmptyText`. |
| `implicitClose` | `boolean \| object` | `false` | Enables automatic tag closure. Automatically loads `HTML_IMPLICIT_CLOSE_MAP` when `htmlMode: true`; set `implicitClose: false` to disable, or pass `{ [tag]: string[] \| { triggers: string[], barriers?: string[] } }`. |

---

## Metadata & Hooks

| Option | Type | Default | Description |
| - | - | - | - |
| `resolveNamespaces` | `boolean` | `false` | Tracks XML `xmlns` and `xmlns:prefix` scopes onto elements and attributes *(DOM-only)*; read via `getNamespace(node)`. |
| `trackLocations` | `boolean` | `false` | Records 0-based byte offsets and 1-based line/column positions per node *(DOM-only)*; read via `getLocation(node)`. |
| `onText` | `function` | `undefined` | *(DOM-only)* `(text: string, meta: { parent: Node }) => string \| null`. Return a string to replace or `null` to omit the `Text` node. |
| `onAttribute` | `function` | `undefined` | *(DOM-only)* `(name: string, val: string, meta: { name: string, attributes: object }) => null \| [string, string] \| void`. Return `null` to drop or `[newName, newValue]` to rename/transform. |
| `onComment` | `function` | `undefined` | *(DOM-only)* `(val: string, meta: { parent: Node }) => string \| null`. Return a modified string or `null` to omit. |
| `onCDATA` | `function` | `undefined` | *(DOM-only)* `(val: string, meta: { parent: Node }) => string \| null`. Return a modified string or `null` to omit. |
| `onElement` | `function` | `undefined` | *(DOM-only)* `(node: Node, meta: { parent: Node, selfClosing: boolean }) => Node \| null \| void`. Return `null` to omit, a replacement Virty `Node`, or `undefined` to keep. |
| `onSnapshot` | `function` | `undefined` | `({ char, index, line, column, state }) => void`, invoked as the tokenizer advances character by character. |

---

## Examples

### `ignoreEmptyText`

```js
const html = `<body>
	<div id="main"></div>
</body>`
const parsedWithEmptyText = fp(html)
const parsedWithoutEmptyText = fp(html, { ignoreEmptyText: true })
```

Output:

```sh
{
  type: 1,
  name: 'body',
  children: [
    { type: 5, value: '\n\t' },
    { type: 1, name: 'div', attributes: { id: 'main' } },
    { type: 5, value: '\n' }
  ]
}
{
  type: 1,
  name: 'body',
  children: [ { type: 1, name: 'div', attributes: { id: 'main' } } ]
}
```

### `onText`

```js
const html = "<div><span>First</span> <span>Second</span></div>"
const parsed = fp(html, {
	onText: text => {
		if (text === "Second") return "Last"

		return text
	}
})

console.log(parsed.firstChild.lastChild.text) // "Last"
```

### `trimAttributes`

```js
const html = `<p class=" lorem ">Lorem ipsum dolor sit amet...</p>`
console.log(`"${fp(html).firstChild.attributes.class}"`)                        // " lorem "
console.log(`"${fp(html, { trimAttributes: true }).firstChild.attributes.class}"`) // "lorem"
```

### `trimText`

```js
const html = `<p>  Lorem ipsum dolor sit amet...  </p>`
console.log(`"${fp(html).firstChild.text}"`)                        // "  Lorem ipsum dolor sit amet...  "
console.log(`"${fp(html, { trimText: true }).firstChild.text}"`)   // "Lorem ipsum dolor sit amet..."
```

### `truncateAttributes`

```js
const html = `<p class="a  b    c">Lorem ipsum dolor sit amet...</p>`
console.log(`"${fp(html).firstChild.attributes.class}"`)                             // "a  b    c"
console.log(`"${fp(html, { truncateAttributes: true }).firstChild.attributes.class}"`) // "a b c"
```

### `truncateText`

```js
const html = `<p>Lorem   ipsum     dolor sit amet...  </p>`
console.log(`"${fp(html).firstChild.text}"`)                         // "Lorem   ipsum     dolor sit amet...  "
console.log(`"${fp(html, { truncateText: true }).firstChild.text}"`) // "Lorem ipsum dolor sit amet... "
```
