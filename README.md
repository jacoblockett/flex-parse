# Flex-Parse

Flex-parse is a document parser that tries to abide by the following rules:

1. Regardless of syntactic rules, if it can be understood, it will be parsed
2. Preserve everything unless otherwise noted by the user through options

It returns a document structure utilizing [virty](https://github.com/jacoblockett/virty), allowing you to query and manipulate the results.

## Installation

```bash
# Latest release
pnpm i "https://github.com/jacoblockett/flex-parse"
```

```bash
# Release hosted on NPM
pnpm i flex-parse
```

## Usage

### Signature:

```ts
function parse(
	data: string | Buffer | Uint8Array | ArrayBuffer,
	options?: FlexParseOptions
): Node
```

Other entrypoints are documented in [docs/api.md](docs/api.md).

### Basic:

```js
import fp from "flex-parse"

const data = `<body>
    <h1>Hello, world!</h1>
    <h2>Sub-header</h2>
    <div id="some-id" bool-attr>
        <!-- todo -->
    </div>
</body>`

const parsed = fp(data)

console.log(parsed)
```

Using this basic example, you'll receive a structure that, when unmasked, looks something like this:

```json
{
	"type": 0,
	"children": [
		{
			"type": 1,
			"name": "body",
			"children": [
				{ "type": 5, "value": "\n    " },
				{
					"type": 1,
					"name": "h1",
					"children": [{ "type": 5, "value": "Hello, world!" }]
				},
				{ "type": 5, "value": "\n    " },
				{
					"type": 1,
					"name": "h2",
					"children": [{ "type": 5, "value": "Sub-header" }]
				},
				{ "type": 5, "value": "\n    " },
				{
					"type": 1,
					"name": "div",
					"attributes": { "id": "some-id", "bool-attr": "" },
					"children": [
						{ "type": 5, "value": "\n        " },
						{ "type": 6, "value": " todo " },
						{ "type": 5, "value": "\n    " }
					]
				},
				{ "type": 5, "value": "\n" }
			]
		}
	]
}
```

> 💡 Flex-parse will always wrap the provided data in a Virty `Document` node.

To learn more about what each option for the parser does, check [docs/options.md](docs/options.md). If you'd like to learn how to query or manipulate the returned tree, visit [virty](https://github.com/jacoblockett/virty).

## Options

All options default in such a way to preserve as much about the original data as possible. You must be explicit if you want QOL results, such as ignoring empty/structural text nodes, etc.

- `htmlMode`: Enables HTML5 tag rules, void elements, raw-text elements, and implicit closures.
- `decodeEntities`: Decodes HTML or XML entities in text and attributes.
- `ignoreEmptyText`: Drops whitespace-only text nodes.
- `trimText`: Trims leading and trailing whitespace from text nodes.
- `truncateText`: Collapses repeated whitespace in text nodes to a single space.
- `trimAttributes`: Trims leading and trailing whitespace from attribute values.
- `truncateAttributes`: Collapses repeated whitespace in attribute values to a single space.
- `normalizeLineEndings`: Normalizes `\r\n` and `\r` line endings to `\n`.

See [docs/options.md](docs/options.md) for all remaining options and examples.

## Documentation

- [API Reference](docs/api.md)
- [Options Reference](docs/options.md)
- [Benchmarks](docs/benchmarks.md)
