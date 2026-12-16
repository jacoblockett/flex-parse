# API Reference

## Entrypoints

### `parse(data, options?)` *(default & named)*

Parses a `string`, `Buffer`, `Uint8Array`, or `ArrayBuffer` into a Virty `Document` `Node`.

```ts
function parse(
	data: string | Buffer | Uint8Array | ArrayBuffer,
	options?: FlexParseOptions
): Node
```

---

### `parseEvents(data, handlers?, options?)`

Parses markup into DOM-less SAX callbacks without allocating any Virty `Node` objects.

```js
import { parseEvents } from "flex-parse"

const tags = []
parseEvents(
	`<ul id="list"><li>One<li>Two</ul>`,
	{
		onOpenTag(name, attrs, meta) {
			tags.push([name, attrs, meta.selfClosing, meta.isVoid])
		},
		onCloseTag(name, meta) {
			tags.push([`/${name}`, meta.implicit])
		}
	},
	{ htmlMode: true }
)
```

Supported `handlers`:

- `onOpenTag(name, attributes, { selfClosing, isVoid, start, end })`
- `onCloseTag(name, { start, end, implicit })`
- `onText(value, { start, end })`
- `onComment(value, { start, end })`
- `onCDATA(value, { start, end })`
- `onProcessingInstruction(target, value, { start, end })`
- `onXmlDeclaration(declaration, { start, end })`
- `onDoctype(declaration, { start, end })`
- `onError(error)`
- `onEnd()`

---

### `StreamParser`, `createStreamParser`, `parseStream`, `parseEventsStream`

Incremental chunked parser handling arbitrary splits across tags, multi-byte UTF-8/UTF-16 characters, BOMs, and `\r\n` boundaries.

```ts
class StreamParser {
	constructor(options?: FlexParseOptions & { events?: SaxHandlers })
	write(chunk: string | Buffer | Uint8Array | ArrayBuffer): StreamParser
	end(finalChunk?: string | Buffer | Uint8Array | ArrayBuffer): Node | null
	toWritable(): Writable & { document: Node | null }
}

function createStreamParser(options?: FlexParseOptions & { events?: SaxHandlers }): StreamParser
function parseStream(readable: AsyncIterable<string | Buffer | Uint8Array | ArrayBuffer>, options?: FlexParseOptions): Promise<Node>
function parseEventsStream(readable: AsyncIterable<string | Buffer | Uint8Array | ArrayBuffer>, handlers?: SaxHandlers, options?: FlexParseOptions): Promise<void>
```

Example:

```js
import { StreamParser } from "flex-parse"

const bytes = Buffer.from("<article>café</article>", "utf8")
const parser = new StreamParser({ htmlMode: true })

parser.write(bytes.subarray(0, 13))
parser.write(bytes.subarray(13))

const doc = parser.end()
console.log(doc.firstChild.text) // "café"
```

Passing `events: { ... }` to `new StreamParser(options)` switches it to DOM-less SAX mode (`.end()` returns `null`).

---

### `tokenize(data, options?, onToken)` & `tokenizeStream(data, options, handlers)`

Low-level callback tokenizers (`tokenize` accepts either `tokenize(data, onToken)` or `tokenize(data, options, onToken)`).

```js
import { TOKEN, tokenize } from "flex-parse"

const seen = []
tokenize(`<div id="a">hi</div>`, token => {
	if (token.type === TOKEN.OPEN_TAG) seen.push([token.name, token.attributes])
})
```

---

## Helpers, Errors & Constants

| Export | Description |
| - | - |
| `decodeEntities(str, mode?, customEntities?)` | Decodes `"html"` (named, decimal, hex, legacy) or `"xml"` entity and character references. |
| `getLocation(node)` | Returns `{ start, end, startLine, startColumn, endLine, endColumn, openTagEnd? }` for nodes parsed with `trackLocations: true`. |
| `getNamespace(node)` | Returns `{ prefix, localName, uri, attributes }` for elements parsed with `resolveNamespaces: true`. |
| `UnexpectedTokenError` | Syntax / strict XML error class with `.char`, `.charNumber`, `.line`, `.column`. |
| `UnmatchedClosingTag` | Unmatched, void, or unclosed tag error class with `.charNumber`, `.line`, `.column`. |
| `TOKEN` | Token type enum used by `tokenize()`. |
| `HTML_VOID_ELEMENTS` | Default HTML5 void tag list used in `htmlMode`. |
| `HTML_RAW_TEXT_ELEMENTS` | Default raw-text tag list (`script`, `style`, `textarea`, `title`). |
| `HTML_IMPLICIT_CLOSE_MAP` | Default HTML5 implicit close rules & scope barriers used in `htmlMode`. |
