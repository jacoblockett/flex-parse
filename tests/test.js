import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import zlib from "node:zlib"
import {
	AttListDeclaration,
	CDATA,
	Comment,
	DoctypeDeclaration,
	Document,
	Element,
	ElementDeclaration,
	EntityDeclaration,
	Node,
	ProcessingInstruction,
	Text,
	VoidElement,
	XmlDeclaration
} from "virty"
import parse, {
	HTML_IMPLICIT_CLOSE_MAP,
	HTML_RAW_TEXT_ELEMENTS,
	HTML_VOID_ELEMENTS,
	StreamParser,
	TOKEN,
	UnexpectedTokenError,
	UnmatchedClosingTag,
	createStreamParser,
	decodeEntities,
	getLocation,
	getNamespace,
	parse as namedParse,
	parseEvents,
	parseEventsStream,
	parseStream,
	tokenize
} from "../src/index.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, "..")

/**
 * Minimal ZIP reader using Central Directory + zlib.inflateRawSync for XLSX fixture testing.
 * Supports Store (0) and Deflate (8).
 */
function readZipEntries(buffer) {
	// Locate End of Central Directory (EOCD) signature 0x06054b50
	let eocdOffset = -1
	for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
		if (buffer.readUInt32LE(i) === 0x06054b50) {
			eocdOffset = i
			break
		}
	}
	assert.notEqual(eocdOffset, -1, "Could not find ZIP EOCD signature")

	const totalEntries = buffer.readUInt16LE(eocdOffset + 10)
	const cdOffset = buffer.readUInt32LE(eocdOffset + 16)

	const entries = []
	let offset = cdOffset
	for (let i = 0; i < totalEntries; i++) {
		assert.equal(buffer.readUInt32LE(offset), 0x02014b50, "Invalid Central Directory header")
		const method = buffer.readUInt16LE(offset + 10)
		const compressedSize = buffer.readUInt32LE(offset + 20)
		const fileNameLen = buffer.readUInt16LE(offset + 28)
		const extraLen = buffer.readUInt16LE(offset + 30)
		const commentLen = buffer.readUInt16LE(offset + 32)
		const localHeaderOffset = buffer.readUInt32LE(offset + 42)
		const name = buffer.toString("utf8", offset + 46, offset + 46 + fileNameLen)

		assert.equal(buffer.readUInt32LE(localHeaderOffset), 0x04034b50, "Invalid Local File header")
		const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26)
		const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28)
		const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
		const compressedSlice = buffer.subarray(dataStart, dataStart + compressedSize)

		let content
		if (method === 0) {
			content = Buffer.from(compressedSlice)
		} else if (method === 8) {
			content = zlib.inflateRawSync(compressedSlice)
		} else {
			throw new Error(`Unsupported ZIP compression method ${method} for ${name}`)
		}

		entries.push({ name, content })
		offset += 46 + fileNameLen + extraLen + commentLen
	}
	return entries
}

describe("1. Input validation, exports & basics", () => {
	it("exports default parse, named parse, tokenize, errors, and HTML constants", () => {
		assert.equal(parse, namedParse)
		assert.equal(typeof tokenize, "function")
		assert.equal(typeof UnexpectedTokenError, "function")
		assert.equal(typeof UnmatchedClosingTag, "function")
		assert.ok(Array.isArray(HTML_VOID_ELEMENTS))
		assert.ok(Array.isArray(HTML_RAW_TEXT_ELEMENTS))
		assert.equal(typeof HTML_IMPLICIT_CLOSE_MAP, "object")
	})

	it("rejects invalid data types with TypeError", () => {
		for (const bad of [null, undefined, 123, true, {}, [], () => {}]) {
			assert.throws(() => parse(bad), TypeError)
		}
	})

	it("accepts strings and Buffers and falls back cleanly on non-object options", () => {
		const docStr = parse("<div>ok</div>")
		assert.equal(docStr.type, Document)
		assert.equal(docStr.firstChild.name, "div")
		assert.equal(docStr.firstChild.text, "ok")

		const docBuf = parse(Buffer.from("<div>buf</div>", "utf8"), "not-an-object")
		assert.equal(docBuf.type, Document)
		assert.equal(docBuf.firstChild.text, "buf")
	})

	it("handles empty string and preserves whitespace-only string by default", () => {
		const emptyDoc = parse("")
		assert.equal(emptyDoc.type, Document)
		assert.equal(emptyDoc.children.length, 0)

		const wsDoc = parse("   \n\t  ")
		assert.equal(wsDoc.children.length, 1)
		assert.equal(wsDoc.firstChild.type, Text)
		assert.equal(wsDoc.firstChild.value, "   \n\t  ")

		const leadingTrailing = parse("  <div>hi</div>  ")
		assert.equal(leadingTrailing.children.length, 3)
		assert.equal(leadingTrailing.firstChild.value, "  ")
		assert.equal(leadingTrailing.lastChild.value, "  ")
	})

	it("strips leading UTF-8 BOM by default and preserves when stripBOM: false", () => {
		const withBom = "\uFEFF<root>hi</root>"
		const stripped = parse(withBom)
		assert.equal(stripped.children.length, 1)
		assert.equal(stripped.firstChild.name, "root")

		const kept = parse(withBom, { stripBOM: false })
		assert.equal(kept.children.length, 2)
		assert.equal(kept.firstChild.type, Text)
		assert.equal(kept.firstChild.value, "\uFEFF")
		assert.equal(kept.lastChild.name, "root")
	})
})

describe("2. Whitespace gymnastics", () => {
	it("parses opening, self-closing, and closing tags with extreme whitespace variations", () => {
		const openOnly = [
			"<div>",
			"< div>",
			"<div >",
			"< div >",
			"<  div>",
			"<div  >",
			"<  div  >",
			"< div  >",
			"<  div >",
			"<\t\n\r\f\vdiv\t\n\r\f\v>"
		]
		for (const input of openOnly) {
			const doc = parse(input)
			assert.equal(doc.children.length, 1, input)
			assert.equal(doc.firstChild.type, Element, input)
			assert.equal(doc.firstChild.name, "div", input)
			assert.equal(doc.firstChild.children.length, 0, input)
		}

		const selfClosing = [
			"<div/>",
			"< div/>",
			"<div />",
			"<div/ >",
			"< div />",
			"< div/ >",
			"< div / >",
			"<div / >",
			"<\n\tdiv\n\t/\n\t>"
		]
		for (const input of selfClosing) {
			const doc = parse(input)
			assert.equal(doc.children.length, 1, input)
			assert.equal(doc.firstChild.type, Element, input)
			assert.equal(doc.firstChild.name, "div", input)
			assert.equal(doc.firstChild.children.length, 0, input)
		}

		const openAndClose = [
			"<div></div>",
			"<div>< /div>",
			"<div></ div>",
			"<div></div >",
			"<div>< / div>",
			"<div></ div >",
			"<div>< /div >",
			"<div>< / div >",
			"<div><\n/\tdiv\r\n>"
		]
		for (const input of openAndClose) {
			const doc = parse(input, { strict: true })
			assert.equal(doc.children.length, 1, input)
			assert.equal(doc.firstChild.name, "div", input)
			assert.equal(doc.firstChild.children.length, 0, input)
		}
	})

	it("handles multiline attributes and whitespace around '='", () => {
		const doc = parse(`<div\n\tid\t=\r\n  "main"\n\tclass = 'a b'\n\tdata-n\n=\nunquoted\n\tdisabled\n>ok</div>`)
		const div = doc.firstChild
		assert.deepEqual(div.attributes, {
			id: "main",
			class: "a b",
			"data-n": "unquoted",
			disabled: ""
		})
		assert.equal(div.text, "ok")
	})

	it("disallows space after '<' or '/' before '>' when allowTagWhitespace: false", () => {
		const doc = parse("< div><span / >ok</span>", { allowTagWhitespace: false })
		assert.equal(doc.firstChild.type, Text)
		assert.equal(doc.firstChild.value, "< div>")
		assert.equal(doc.children[1].name, "span")

		assert.throws(() => parse("< div>", { allowTagWhitespace: false, strict: true }), UnexpectedTokenError)
		assert.throws(() => parse("<div / >", { allowTagWhitespace: false, strict: true }), UnexpectedTokenError)
		assert.throws(() => parse("<div>< /div>", { allowTagWhitespace: false, strict: true }), UnexpectedTokenError)
	})
})

describe("3. Attributes torture suite", () => {
	it("handles double, single, empty, nested quotes, and markup characters inside quotes", () => {
		const doc = parse(
			`<div a="" b='' c="a 'b' c" d='a "b" c' e="1 < 2 > 0 / &" f='</script><!--x-->'></div>`,
			{ strict: true }
		)
		assert.deepEqual(doc.firstChild.attributes, {
			a: "",
			b: "",
			c: "a 'b' c",
			d: 'a "b" c',
			e: "1 < 2 > 0 / &",
			f: "</script><!--x-->"
		})
	})

	it("handles unquoted attributes with URLs, slashes, query strings, and trailing '/>'", () => {
		const doc = parse(`<a href=https://example.com/a/b?x=1&y=2 title=hello><input value=foo/><input value=bar /></a>`)
		const a = doc.firstChild
		assert.deepEqual(a.attributes, {
			href: "https://example.com/a/b?x=1&y=2",
			title: "hello"
		})
		assert.equal(a.children.length, 2)
		assert.equal(a.children[0].attributes.value, "foo")
		assert.equal(a.children[1].attributes.value, "bar")
	})

	it("handles boolean attributes in every position and with booleanAttributeValue options", () => {
		const markup = `<el solo /><el first a="1" middle b=2 last /><el a b c/>`

		const def = parse(markup)
		assert.deepEqual(def.children[0].attributes, { solo: "" })
		assert.deepEqual(def.children[1].attributes, { first: "", a: "1", middle: "", b: "2", last: "" })
		assert.deepEqual(def.children[2].attributes, { a: "", b: "", c: "" })

		const strVal = parse(markup, { booleanAttributeValue: "true" })
		assert.deepEqual(strVal.children[0].attributes, { solo: "true" })
		assert.deepEqual(strVal.children[2].attributes, { a: "true", b: "true", c: "true" })

		const fnVal = parse(`<input disabled /><a download/>`, {
			booleanAttributeValue: (attr, el) => `${el}:${attr}`
		})
		assert.deepEqual(fnVal.children[0].attributes, { disabled: "input:disabled" })
		assert.deepEqual(fnVal.children[1].attributes, { download: "a:download" })
	})

	it("handles empty 'attr=' before '>', '/>', and HTML5 unquoted '=' behavior", () => {
		const doc = parse(`<div a= b="1"><span c= /><span d=/><p e=>x</p></div>`)
		assert.deepEqual(doc.firstChild.attributes, { a: 'b="1"' })
		assert.deepEqual(doc.firstChild.children[0].attributes, { c: "" })
		assert.deepEqual(doc.firstChild.children[1].attributes, { d: "" })
		assert.deepEqual(doc.firstChild.children[2].attributes, { e: "" })

		assert.throws(() => parse(`<div a=>`, { strict: true }), UnexpectedTokenError)
		assert.throws(() => parse(`<div a=/>`, { strict: true }), UnexpectedTokenError)
	})

	it("handles duplicate attributes, XML namespaces, and framework directives", () => {
		const doc = parse(
			`<x:node xmlns="urn:a" xmlns:x="urn:x" xml:space="preserve" x14ac:dyDescent="0.25" @click="fn()" :class="cls" v-bind:id="id" dup="1" dup="2"/>`,
			{ strict: true }
		)
		assert.deepEqual(doc.firstChild.attributes, {
			xmlns: "urn:a",
			"xmlns:x": "urn:x",
			"xml:space": "preserve",
			"x14ac:dyDescent": "0.25",
			"@click": "fn()",
			":class": "cls",
			"v-bind:id": "id",
			dup: "2"
		})
	})

	it("recovers unclosed quoted attributes as text in permissive mode and throws in strict mode", () => {
		const doc = parse(`<div id="unclosed`)
		assert.equal(doc.firstChild.type, Text)
		assert.equal(doc.firstChild.value, `<div id="unclosed`)

		assert.throws(() => parse(`<div id="unclosed`, { strict: true }), UnexpectedTokenError)
		assert.throws(() => parse(`<div id='unclosed`, { strict: true }), UnexpectedTokenError)
	})
})

describe("4. Comments", () => {
	it("parses standard, empty, abrupt, hyphenated, and multiline comments", () => {
		const doc = parse(
			`<!-- hello --><!----><!--> <!---><!-- a -- b --><!-- trailing ---><!--\n<div>"not a tag"</div>\n-->`
		)
		const comments = doc.children.filter(c => c.type === Comment)
		assert.deepEqual(
			comments.map(c => c.value),
			[" hello ", "", "", "", " a -- b ", " trailing -", `\n<div>"not a tag"</div>\n`]
		)
	})

	it("handles bogus comments <!foo>, unclosed comments, trimComments, ignoreComments, and onComment", () => {
		const bogus = parse(`<!foo bar><div>ok</div>`)
		assert.equal(bogus.children[0].type, Comment)
		assert.equal(bogus.children[0].value, "foo bar")
		assert.equal(bogus.children[1].name, "div")

		assert.throws(() => parse(`<!foo>`, { strict: true }), UnexpectedTokenError)
		assert.throws(() => parse(`<!-->`, { strict: true }), UnexpectedTokenError)
		assert.throws(() => parse(`<!--->`, { strict: true }), UnexpectedTokenError)
		assert.throws(() => parse(`<!-- unclosed`, { strict: true }), UnexpectedTokenError)

		const unclosed = parse(`<!-- unclosed`)
		assert.equal(unclosed.firstChild.type, Comment)
		assert.equal(unclosed.firstChild.value, " unclosed")

		const trimmed = parse(`<!--  spaced  -->`, { trimComments: true })
		assert.equal(trimmed.firstChild.value, "spaced")

		const ignored = parse(`<!-- drop --><div>keep</div>`, { ignoreComments: true })
		assert.equal(ignored.children.length, 1)
		assert.equal(ignored.firstChild.name, "div")

		const hooked = parse(`<!-- a --><!-- drop -->`, {
			onComment: val => (val.includes("drop") ? null : val.trim().toUpperCase())
		})
		assert.equal(hooked.children.length, 1)
		assert.equal(hooked.firstChild.value, "A")
	})
})

describe("5. CDATA sections", () => {
	it("parses basic, empty, tricky-bracket, and nested-tag CDATA", () => {
		const doc = parse(
			`<root><![CDATA[hello]]><![CDATA[]]><![CDATA[a ] b ]] c ]> d]]]><![CDATA[<a>not a tag</a>]]]]]]><![CDATA[end]]></root>`,
			{ strict: true }
		)
		const cd = doc.firstChild.children
		assert.equal(cd.length, 5)
		assert.ok(cd.every(n => n.type === CDATA))
		assert.deepEqual(
			cd.map(n => n.value),
			["hello", "", "a ] b ]] c ]> d]", "<a>not a tag</a>]]]]", "end"]
		)
	})

	it("handles case variations, unclosed CDATA, ignoreCDATA, and onCDATA", () => {
		const lower = parse(`<![cdata[hi]]>`)
		assert.equal(lower.firstChild.type, CDATA)
		assert.equal(lower.firstChild.value, "hi")

		// In strict XML mode, lowercase <![cdata[ is not valid CDATA
		assert.throws(() => parse(`<![cdata[hi]]>`, { strict: true }), UnexpectedTokenError)
		// In strict HTML mode, case-insensitive is allowed
		const htmlLower = parse(`<![cdata[hi]]>`, { strict: true, htmlMode: true })
		assert.equal(htmlLower.firstChild.value, "hi")

		assert.throws(() => parse(`<![CDATA[unclosed`, { strict: true }), UnexpectedTokenError)
		const unclosed = parse(`<![CDATA[unclosed`)
		assert.equal(unclosed.firstChild.type, CDATA)
		assert.equal(unclosed.firstChild.value, "unclosed")

		const ignored = parse(`<div><![CDATA[x]]>ok</div>`, { ignoreCDATA: true })
		assert.equal(ignored.firstChild.children.length, 1)
		assert.equal(ignored.firstChild.text, "ok")

		const hooked = parse(`<![CDATA[keep]]><![CDATA[drop]]>`, {
			onCDATA: v => (v === "drop" ? null : `[${v}]`)
		})
		assert.equal(hooked.children.length, 1)
		assert.equal(hooked.firstChild.value, "[keep]")
	})
})

describe("6. XML Declarations & Processing Instructions", () => {
	it("parses XML declaration with double/single quotes, standalone yes/no, and BOM", () => {
		const doc = parse(`\uFEFF<?xml version="1.0" encoding="UTF-8" standalone="yes"?><root/>`, { strict: true })
		assert.ok(XmlDeclaration.isXmlDeclaration(doc.xmlDeclaration))
		assert.equal(doc.xmlDeclaration.version, "1.0")
		assert.equal(doc.xmlDeclaration.encoding, "UTF-8")
		assert.equal(doc.xmlDeclaration.isStandalone, true)
		assert.equal(doc.firstChild.name, "root")

		const doc2 = parse(`<?xml\n  version = '1.1'\n  standalone = 'no'\n?><r/>`, { strict: true })
		assert.equal(doc2.xmlDeclaration.version, "1.1")
		assert.equal(doc2.xmlDeclaration.encoding, undefined)
		assert.equal(doc2.xmlDeclaration.isStandalone, false)

		assert.throws(() => parse(`<?xml version="1.0" standalone="maybe"?>`, { strict: true }), UnexpectedTokenError)
		assert.throws(() => parse(`<?xml foo="bar"?>`, { strict: true }), UnexpectedTokenError)
	})

	it("keeps <?xml-stylesheet ...?> as ProcessingInstruction and handles '?' in PI body", () => {
		const doc = parse(
			`<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href="style.xsl"?><root><?php $a = $b ? 1 : 2; ?><?empty?></root>`,
			{ strict: true }
		)
		assert.equal(doc.xmlDeclaration.version, "1.0")
		assert.equal(doc.children.length, 2)

		const stylesheet = doc.children[0]
		assert.equal(stylesheet.type, ProcessingInstruction)
		assert.equal(stylesheet.name, "xml-stylesheet")
		assert.equal(stylesheet.value, `type="text/xsl" href="style.xsl"`)

		const root = doc.children[1]
		assert.equal(root.children.length, 2)
		assert.equal(root.children[0].type, ProcessingInstruction)
		assert.equal(root.children[0].name, "php")
		assert.equal(root.children[0].value, "$a = $b ? 1 : 2; ")

		assert.equal(root.children[1].type, ProcessingInstruction)
		assert.equal(root.children[1].name, "empty")
		assert.equal(root.children[1].value, "")
	})

	it("handles unclosed PI and ignoreProcessingInstructions", () => {
		assert.throws(() => parse(`<?php echo 1`, { strict: true }), UnexpectedTokenError)
		const unclosed = parse(`<?php echo 1`)
		assert.equal(unclosed.firstChild.type, ProcessingInstruction)
		assert.equal(unclosed.firstChild.name, "php")
		assert.equal(unclosed.firstChild.value, "echo 1")

		const ignored = parse(`<?pi data?><r/>`, { ignoreProcessingInstructions: true })
		assert.equal(ignored.children.length, 1)
		assert.equal(ignored.firstChild.name, "r")
	})
})

describe("7. DOCTYPE Declarations", () => {
	it("parses HTML5, lowercase, SYSTEM, and PUBLIC doctypes", () => {
		const html5 = parse(`<!DOCTYPE html><html></html>`, { strict: true })
		assert.ok(DoctypeDeclaration.isDoctypeDeclaration(html5.doctypeDeclaration))
		assert.equal(html5.doctypeDeclaration.element, "html")

		const lower = parse(`<!doctype html>`)
		assert.equal(lower.doctypeDeclaration.element, "html")

		const sys = parse(`<!DOCTYPE note SYSTEM "note.dtd"><note/>`, { strict: true })
		assert.equal(sys.doctypeDeclaration.element, "note")
		assert.equal(sys.doctypeDeclaration.systemIdentifier, "note.dtd")
		assert.equal(sys.doctypeDeclaration.formalPublicIdentifier, undefined)

		const pub = parse(
			`<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd"><html/>`,
			{ strict: true }
		)
		assert.equal(pub.doctypeDeclaration.element, "html")
		assert.equal(pub.doctypeDeclaration.formalPublicIdentifier, "-//W3C//DTD XHTML 1.0 Strict//EN")
		assert.equal(pub.doctypeDeclaration.systemIdentifier, "http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd")

		const pubNoSys = parse(`<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN"><svg/>`, { strict: true })
		assert.equal(pubNoSys.doctypeDeclaration.formalPublicIdentifier, "-//W3C//DTD SVG 1.1//EN")
		assert.equal(pubNoSys.doctypeDeclaration.systemIdentifier, undefined)
	})

	it("parses complex DOCTYPE internal subsets with ELEMENT, ATTLIST, ENTITY, comments, and quoted '>'/']'", () => {
		const xml = `<!DOCTYPE root SYSTEM "root.dtd" [
			<!-- comment with > and ] inside -->
			<!ELEMENT root (child+)>
			<!ELEMENT child (#PCDATA)>
			<!ATTLIST root
				id ID #REQUIRED
				mode (fast|safe) "fast"
				version CDATA #FIXED "1.0"
				fmt NOTATION (gif|png) #IMPLIED
			>
			<!ENTITY copy "&#169; 2026 [bracket > test]">
			<!ENTITY % common SYSTEM "common.ent">
			<!ENTITY logo PUBLIC "-//ACME//LOGO//EN" "logo.gif" NDATA gif>
		]><root id="r1"/>`

		const doc = parse(xml, { strict: true })
		const dt = doc.doctypeDeclaration
		assert.equal(dt.element, "root")
		assert.equal(dt.systemIdentifier, "root.dtd")
		assert.equal(dt.internalSubset.length, 6)

		assert.ok(ElementDeclaration.isElementDeclaration(dt.internalSubset[0]))
		assert.equal(dt.internalSubset[0].name, "root")
		assert.equal(dt.internalSubset[0].rules, "(child+)")

		assert.ok(AttListDeclaration.isAttListDeclaration(dt.internalSubset[2]))
		assert.equal(dt.internalSubset[2].element, "root")
		assert.equal(dt.internalSubset[2].attributes.length, 4)
		assert.deepEqual(dt.internalSubset[2].getAttribute("mode"), {
			name: "mode",
			type: ["fast", "safe"],
			isNotationType: false,
			defaultType: "default",
			defaultValue: "fast"
		})
		const fmtAttr = dt.internalSubset[2].getAttribute("fmt")
		assert.equal(fmtAttr.name, "fmt")
		assert.deepEqual(fmtAttr.type, ["gif", "png"])
		assert.equal(fmtAttr.isNotationType, true)
		assert.equal(fmtAttr.defaultType, "optional")

		const copyEnt = dt.internalSubset[3]
		assert.ok(EntityDeclaration.isEntityDeclaration(copyEnt))
		assert.equal(copyEnt.name, "copy")
		assert.equal(copyEnt.value, "&#169; 2026 [bracket > test]")

		const paramEnt = dt.internalSubset[4]
		assert.equal(paramEnt.isParameterEntityDeclaration, true)
		assert.equal(paramEnt.systemURI, "common.ent")

		const ndataEnt = dt.internalSubset[5]
		assert.equal(ndataEnt.publicID, "-//ACME//LOGO//EN")
		assert.equal(ndataEnt.systemURI, "logo.gif")
		assert.equal(ndataEnt.ndata, "gif")
	})

	it("skips unsupported <!NOTATION> in permissive mode and throws in strict mode", () => {
		const raw = `<!DOCTYPE root [<!NOTATION gif SYSTEM "image/gif"><!ELEMENT root ANY>]><root/>`
		const perm = parse(raw)
		assert.equal(perm.doctypeDeclaration.internalSubset.length, 1)
		assert.throws(() => parse(raw, { strict: true }), UnexpectedTokenError)
	})
})

describe("8. Raw text elements", () => {
	it("treats script/style/textarea/title as raw text in htmlMode without false-closing on prefixes", () => {
		const html = `
			<script data-x="a>b">
				const s = "<div>not an element</div><!-- not comment -->";
				const trick = "</scripted>";
				if (a < b && c > d) {}
			</SCRIPT >
			<style>body > p::before { content: "</style-fake>"; }</style>
			<textarea><p>literal</p></textarea>
			<title>A &lt; B <tag></title>
		`
		const doc = parse(html, { htmlMode: true, ignoreEmptyText: true, strict: true })
		assert.equal(doc.children.length, 4)

		const [script, style, textarea, title] = doc.children
		assert.equal(script.name, "script")
		assert.equal(script.attributes["data-x"], "a>b")
		assert.equal(script.children.length, 1)
		assert.ok(script.text.includes("</scripted>"))
		assert.ok(script.text.includes("a < b && c > d"))

		assert.equal(style.name, "style")
		assert.ok(style.text.includes("</style-fake>"))

		assert.equal(textarea.name, "textarea")
		assert.equal(textarea.text, "<p>literal</p>")

		assert.equal(title.name, "title")
		assert.equal(title.text, "A &lt; B <tag>")
	})

	it("does not enter raw text mode for self-closing <script src='x.js'/>", () => {
		const doc = parse(`<script src="x.js"/><div>after</div>`, { htmlMode: true, strict: true })
		assert.equal(doc.children.length, 2)
		assert.equal(doc.children[0].name, "script")
		assert.equal(doc.children[0].children.length, 0)
		assert.equal(doc.children[1].name, "div")
		assert.equal(doc.children[1].text, "after")
	})

	it("supports custom rawTextElements overriding voidElements and handles unclosed raw text", () => {
		const doc = parse(`<custom><inner></custom>`, {
			voidElements: ["custom"],
			rawTextElements: ["custom"],
			strict: true
		})
		assert.equal(doc.firstChild.type, Element)
		assert.equal(doc.firstChild.text, "<inner>")

		assert.throws(() => parse(`<script>var x = 1`, { htmlMode: true, strict: true }), UnexpectedTokenError)
		const unclosed = parse(`<script>var x = 1`, { htmlMode: true })
		assert.equal(unclosed.firstChild.name, "script")
		assert.equal(unclosed.firstChild.text, "var x = 1")
	})
})

describe("9. Void elements vs XML self-closing elements", () => {
	it("emits VoidElement for HTML5 void elements and ignores stray closing tags permissively", () => {
		const doc = parse(`<div><br><img src="a.png"></img><input disabled><meta charset="utf-8"></div>`, {
			htmlMode: true
		})
		const div = doc.firstChild
		assert.equal(div.children.length, 4)
		assert.ok(div.children.every(n => n.type === VoidElement))
		assert.throws(() => div.children[0].appendChild(new Node({ type: Text, value: "x" })))

		assert.throws(() => parse(`<br></br>`, { htmlMode: true, strict: true }), UnmatchedClosingTag)
	})

	it("emits Element (with 0 children) for XML self-closing tags so children can be appended later", () => {
		const doc = parse(`<row r="1"><c r="A1" s="2"/></row>`, { strict: true })
		const cell = doc.firstChild.firstChild
		assert.equal(cell.type, Element)
		assert.equal(cell.children.length, 0)
		assert.deepEqual(cell.attributes, { r: "A1", s: "2" })

		// Crucial for XLSX writers built on Virty: must allow appending <v> later
		cell.appendChild(new Node({ type: Element, name: "v" }).appendChild(new Node({ type: Text, value: "42" })))
		assert.equal(cell.firstChild.name, "v")
		assert.equal(cell.text, "42")
	})
})

describe("10. Implied-close tags & foreign context (htmlMode)", () => {
	it("auto-closes <p> before block elements", () => {
		const doc = parse(`<p>first<p>second<div>block</div><ul><li>a</ul><hr>`, {
			htmlMode: true,
			strict: true
		})
		assert.deepEqual(
			doc.children.map(c => c.name),
			["p", "p", "div", "ul", "hr"]
		)
		assert.equal(doc.children[0].text, "first")
		assert.equal(doc.children[1].text, "second")
	})

	it("handles flat and nested <ul>/<li>/<ol> and <dl>/<dt>/<dd> while respecting scope barriers", () => {
		const doc = parse(
			`<ul><li>one<li>two<ul><li>nested1<li>nested2</ul><li>three</ul><dl><dt>term<dd>def<dt>term2<dd>def2</dl>`,
			{ htmlMode: true, strict: true }
		)
		const ul = doc.children[0]
		assert.equal(ul.children.length, 3)
		assert.equal(ul.children[1].children.length, 2) // "two" + nested ul
		const nestedUl = ul.children[1].children[1]
		assert.equal(nestedUl.name, "ul")
		assert.equal(nestedUl.children.length, 2)
		assert.equal(ul.children[2].text, "three")

		const dl = doc.children[1]
		assert.deepEqual(
			dl.children.map(c => c.name),
			["dt", "dd", "dt", "dd"]
		)
	})

	it("handles complex and nested tables with omitted closing tags and <p> inside <td>", () => {
		const html = `
			<table>
				<caption>Sales
				<colgroup><col><col>
				<thead>
					<tr><th>A<th>B
				<tbody>
					<tr><td><p>1<tr><td><table><tr><td>inner1<td>inner2</table><td>outer2
				<tfoot>
					<tr><td>Total<td>100
			</table>
		`
		const doc = parse(html, { htmlMode: true, ignoreEmptyText: true, strict: true })
		const table = doc.firstChild
		assert.deepEqual(
			table.children.map(c => c.name),
			["caption", "colgroup", "thead", "tbody", "tfoot"]
		)
		const tbody = table.children[3]
		assert.equal(tbody.children.length, 2)
		assert.equal(tbody.children[0].children.length, 1) // <tr><td><p>1</p></td></tr>
		assert.equal(tbody.children[1].children.length, 2) // <td><table>...</table></td><td>outer2</td>
		const innerTable = tbody.children[1].children[0].firstChild
		assert.equal(innerTable.name, "table")
		assert.equal(innerTable.firstChild.children.length, 2)
	})

	it("handles <select>/<option>/<optgroup>, <ruby>/<rt>/<rp>, and <head>/<body>", () => {
		const doc = parse(
			`<html><head><title>T</title><body><select><optgroup label="G"><option>1<option>2<optgroup label="G2"><option>3</select><ruby>漢<rp>(<rt>かん<rp>)</ruby></html>`,
			{ htmlMode: true, strict: true }
		)
		const html = doc.firstChild
		assert.deepEqual(
			html.children.map(c => c.name),
			["head", "body"]
		)
		const select = html.children[1].children[0]
		assert.equal(select.children.length, 2)
		assert.equal(select.children[0].children.length, 2)
		assert.equal(select.children[1].children.length, 1)

		const ruby = html.children[1].children[1]
		assert.deepEqual(
			ruby.children.map(c => c.name),
			["#text", "rp", "rt", "rp"].map(x => (x === "#text" ? "" : x))
		)
	})

	it("preserves case inside <svg>/<math> and resumes HTML rules inside <foreignObject>", () => {
		const doc = parse(
			`<DIV><SVG viewBox="0 0 24 24"><linearGradient id="g"><stop offset="0%"/></linearGradient><foreignObject><P>1<P>2</foreignObject></SVG></DIV>`,
			{ htmlMode: true, strict: true }
		)
		const div = doc.firstChild
		assert.equal(div.name, "div")
		const svg = div.firstChild
		assert.equal(svg.name, "svg")
		assert.equal(svg.attributes.viewBox, "0 0 24 24")
		assert.equal(svg.children[0].name, "linearGradient")
		assert.equal(svg.children[0].firstChild.name, "stop")

		const fo = svg.children[1]
		assert.equal(fo.name, "foreignObject")
		assert.deepEqual(
			fo.children.map(c => c.name),
			["p", "p"]
		)
	})

	it("supports custom implicitClose rules and implicitClose: false", () => {
		const custom = parse(`<item>1<item>2`, {
			implicitClose: { item: ["item"] }
		})
		assert.equal(custom.children.length, 2)
		assert.deepEqual(
			custom.children.map(c => c.text),
			["1", "2"]
		)

		const disabled = parse(`<p>1<p>2`, { htmlMode: true, implicitClose: false })
		assert.equal(disabled.children.length, 1)
		assert.equal(disabled.firstChild.children[1].name, "p")
	})
})

describe("11. Hostile & malformed markup (permissive vs strict)", () => {
	const strayLtCases = [
		"a < b",
		"1 < 2 && 3 > 2",
		"<div>a < b</div>",
		"<div>a < b < c</div>",
		"<>",
		"< >",
		"<",
		"</",
		"</>",
		"</ >",
		"<!",
		"<!-",
		"<![",
		"<?",
		"a <= b",
		"<3",
		"trailing <",
		"<div attr='1' <span/>",
		"<div></div extra>"
	]

	it("never throws on stray '<' or incomplete syntax in permissive mode", () => {
		for (const input of strayLtCases) {
			const doc = parse(input)
			assert.equal(doc.type, Document, input)
		}
		assert.equal(parse("<div>a < b</div>").firstChild.text, "a < b")
		assert.equal(parse("1 < 2 && 3 > 2").firstChild.value, "1 < 2 && 3 > 2")
		assert.equal(parse("<3").firstChild.value, "<3")
	})

	it("recovers gracefully from misnested, unopened, and unclosed tags", () => {
		const misnested = parse(`<div><b><i>hello</b>after</div>`)
		assert.equal(misnested.children.length, 1)
		assert.equal(misnested.firstChild.name, "div")
		assert.equal(misnested.firstChild.children[0].name, "b")
		assert.equal(misnested.firstChild.children[1].value, "after")

		const strayClose = parse(`</ghost><div>ok</nope></div></tail>`)
		assert.equal(strayClose.children.length, 1)
		assert.equal(strayClose.firstChild.name, "div")
		assert.equal(strayClose.firstChild.text, "ok")

		const unclosed = parse(`<div><p><span>hi`)
		assert.equal(unclosed.firstChild.name, "div")
		assert.equal(unclosed.firstChild.firstChild.firstChild.text, "hi")
	})

	it("throws UnexpectedTokenError or UnmatchedClosingTag in strict: true for malformed input", () => {
		const strictBadSyntax = [
			"a < b",
			"<div>a < b</div>",
			"<>",
			"<",
			"</",
			"</>",
			"<!foo>",
			"<?pi",
			"<!--",
			"<![CDATA[",
			"<div / bad>",
			"<div =val>",
			"<div a='unclosed>"
		]
		for (const bad of strictBadSyntax) {
			assert.throws(() => parse(bad, { strict: true }), UnexpectedTokenError, `Expected throw for: ${bad}`)
		}

		const strictBadClose = ["</div>", "<div><span></div>", "<div>", "<div><span>ok</span>"]
		for (const bad of strictBadClose) {
			assert.throws(() => parse(bad, { strict: true }), UnmatchedClosingTag, `Expected throw for: ${bad}`)
		}
	})
})

describe("12. Options, xml:space='preserve', and hooks", () => {
	it("applies trimText, truncateText, ignoreEmptyText, trimAttributes, truncateAttributes, ignoreAttributes", () => {
		const doc = parse(`  <div> \n  hello   world\t\t</div>  <p class="  a   b  ">   </p>`, {
			ignoreEmptyText: true,
			trimText: true,
			truncateText: true,
			trimAttributes: true,
			truncateAttributes: true
		})
		assert.equal(doc.children.length, 2)
		assert.equal(doc.children[0].text, "hello world")
		assert.deepEqual(doc.children[1].attributes, { class: "a b" })
		assert.equal(doc.children[1].children.length, 0)

		const noAttrs = parse(`<div id="1" data-x="2">hi</div>`, { ignoreAttributes: true })
		assert.deepEqual(noAttrs.firstChild.attributes, {})
	})

	it("respects xml:space='preserve' and 'default' even when text normalization options are on", () => {
		const xml = `<root><t xml:space="preserve">  keep   spaces  <inner xml:space="default">  trim   me  </inner>  keep2  </t></root>`
		const doc = parse(xml, {
			trimText: true,
			truncateText: true,
			ignoreEmptyText: true
		})
		const t = doc.firstChild.firstChild
		assert.equal(t.children[0].value, "  keep   spaces  ")
		assert.equal(t.children[1].firstChild.value, "trim me")
		assert.equal(t.children[2].value, "  keep2  ")

		const preDoc = parse(`<pre>  a   b  </pre><p>  a   b  </p>`, {
			trimText: true,
			truncateText: true,
			preserveWhitespaceElements: ["pre"]
		})
		assert.equal(preDoc.children[0].text, "  a   b  ")
		assert.equal(preDoc.children[1].text, "a b")
	})

	it("invokes onText, onAttribute, onElement, and onSnapshot hooks accurately", () => {
		const snapshots = []
		const doc = parse(`<div a=" 1 " drop="yes">keep</div><skip>gone</skip>`, {
			onSnapshot: snap => snapshots.push(snap),
			onText: text => (text === "keep" ? "KEPT" : text),
			onAttribute: (name, val) => (name === "drop" ? null : [name.toUpperCase(), val.trim()]),
			onElement: node => (node.name === "skip" ? null : node)
		})

		assert.ok(snapshots.length > 0)
		assert.equal(typeof snapshots[0].line, "number")
		assert.equal(typeof snapshots[0].column, "number")
		assert.equal(doc.children.length, 1)
		assert.deepEqual(doc.firstChild.attributes, { A: "1" })
		assert.equal(doc.firstChild.text, "KEPT")

		assert.throws(() => parse(`<div>x</div>`, { onText: () => 42 }), TypeError)
	})
})

describe("13. Unicode, real-world fixtures (HTML & XLSX), stress & fuzzing", () => {
	it("preserves ZWJ emojis, Korean, RTL text, NBSP, and entities verbatim", () => {
		const markup = `<p data-note="a\u00A0b">👨‍👩‍👧‍👦 안녕하세요\u200D세계 مرحبا &amp; &lt; &#39;</p>`
		const doc = parse(markup, { strict: true })
		assert.equal(doc.firstChild.attributes["data-note"], "a\u00A0b")
		assert.equal(doc.firstChild.text, "👨‍👩‍👧‍👦 안녕하세요\u200D세계 مرحبا &amp; &lt; &#39;")
	})

	it("parses real-world Gmail HTML fixture (dev/example.html) cleanly", () => {
		const html = fs.readFileSync(path.join(ROOT_DIR, "dev", "example.html"), "utf8")
		const doc = parse(html, { htmlMode: true })
		assert.equal(doc.type, Document)
		assert.ok(doc.children.length >= 3)
		assert.ok(doc.text.includes("Security alert"))
		assert.ok(doc.text.includes("Check activity"))
	})

	it("parses every XML/RELS file inside real XLSX fixture (dev/report.xlsx) in both default and strict modes", () => {
		const xlsxBuf = fs.readFileSync(path.join(ROOT_DIR, "dev", "report.xlsx"))
		const entries = readZipEntries(xlsxBuf)
		const xmlEntries = entries.filter(e => e.name.endsWith(".xml") || e.name.endsWith(".rels"))
		assert.ok(xmlEntries.length > 0, "Expected XML entries inside dev/report.xlsx")

		for (const entry of xmlEntries) {
			const docDefault = parse(entry.content)
			const docStrict = parse(entry.content, { strict: true })
			const docClean = parse(entry.content, { strict: true, ignoreEmptyText: true })

			assert.equal(docDefault.type, Document, entry.name)
			assert.equal(docStrict.type, Document, entry.name)
			assert.ok(XmlDeclaration.isXmlDeclaration(docStrict.xmlDeclaration), `Missing XmlDeclaration in ${entry.name}`)
			const rootElements = docStrict.children.filter(c => c.type === Element)
			assert.equal(rootElements.length, 1, `Expected single root element in ${entry.name}`)
			assert.equal(docClean.children.length, 1, `Expected single child when ignoreEmptyText: true in ${entry.name}`)
			assert.equal(docClean.firstChild.type, Element, entry.name)
		}
	})

	it("handles 1,000-level deep nesting, 10,000 siblings, and 200KB text/CDATA without overflow", () => {
		const depth = 1000
		const deep = `${"<a>".repeat(depth)}core${"</a>".repeat(depth)}`
		const deepDoc = parse(deep, { strict: true })
		let cur = deepDoc.firstChild
		for (let i = 1; i < depth; i++) cur = cur.firstChild
		assert.equal(cur.text, "core")

		const siblings = `<ul>${"<li>x</li>".repeat(10000)}</ul>`
		const sibDoc = parse(siblings, { strict: true })
		assert.equal(sibDoc.firstChild.children.length, 10000)

		const bigPayload = "x".repeat(200000)
		const bigDoc = parse(`<d><![CDATA[${bigPayload}]]>${bigPayload}</d>`, { strict: true })
		assert.equal(bigDoc.firstChild.children[0].value.length, 200000)
		assert.equal(bigDoc.firstChild.children[1].value.length, 200000)
	})

	it("survives 300+ deterministic fuzz-mangled markup strings in permissive mode", () => {
		// Deterministic PRNG (Mulberry32)
		let seed = 0x5f3759df
		function rand() {
			seed |= 0
			seed = (seed + 0x6d2b79f5) | 0
			let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296
		}

		const fragments = [
			"<",
			">",
			"/",
			'"',
			"'",
			"=",
			"!",
			"?",
			"-",
			"[",
			"]",
			" ",
			"\n",
			"\t",
			"div",
			"p",
			"br",
			"script",
			"svg",
			"foreignObject",
			"<!--",
			"-->",
			"<![CDATA[",
			"]]>",
			"<!DOCTYPE",
			"<?xml",
			"?>",
			"</",
			"/>",
			"attr=",
			"bool",
			"text"
		]

		for (let run = 0; run < 350; run++) {
			const count = 5 + Math.floor(rand() * 45)
			let input = ""
			for (let j = 0; j < count; j++) {
				input += fragments[Math.floor(rand() * fragments.length)]
			}
			const doc = parse(input, { htmlMode: run % 2 === 0 })
			assert.equal(doc.type, Document, `Failed on fuzz run ${run}: ${JSON.stringify(input)}`)
		}
	})
})

describe("14. Every-byte (0x00..0xFF), Unicode whitespace, surrogates & prototype pollution", () => {
	it("never throws on any single byte 0x00..0xFF in any markup position", () => {
		for (let b = 0; b <= 0xff; b++) {
			const ch = String.fromCharCode(b)
			const samples = [
				ch,
				`prefix${ch}suffix`,
				`<${ch}>`,
				`<${ch}a>`,
				`</${ch}>`,
				`<!${ch}>`,
				`<?${ch}?>`,
				`<div ${ch}="1">`,
				`<div a="${ch}">`,
				`<div a=${ch}>`,
				`<!--${ch}-->`,
				`<![CDATA[${ch}]]>`,
				`<!DOCTYPE ${ch}>`,
				`<script>${ch}</script>`
			]

			for (const sample of samples) {
				const doc = parse(sample)
				assert.equal(doc.type, Document, `Failed default mode for byte 0x${b.toString(16)}: ${JSON.stringify(sample)}`)
				const docHtml = parse(sample, { htmlMode: true })
				assert.equal(
					docHtml.type,
					Document,
					`Failed htmlMode for byte 0x${b.toString(16)}: ${JSON.stringify(sample)}`
				)
			}

			// Also test raw single-byte Buffer
			const docBuf = parse(Buffer.from([b]))
			assert.equal(docBuf.type, Document)
		}
	})

	it("handles all Unicode whitespace codepoints, C0/C1 controls, and lone surrogates safely", () => {
		const unicodeWs = [
			"\u00A0",
			"\u1680",
			"\u2000",
			"\u2001",
			"\u2002",
			"\u2003",
			"\u2004",
			"\u2005",
			"\u2006",
			"\u2007",
			"\u2008",
			"\u2009",
			"\u200A",
			"\u2028",
			"\u2029",
			"\u202F",
			"\u205F",
			"\u3000",
			"\uFEFF"
		]
		const controlsAndSurrogates = ["\u0000", "\u0008", "\u001F", "\u007F", "\u0080", "\u009F", "\uD800", "\uDFFF"]

		for (const u of [...unicodeWs, ...controlsAndSurrogates]) {
			const payloads = [
				`<${u}>`,
				`<${u} ${u}="1">`,
				`<div ${u}="1" ${u}>ok</div>`,
				`<?${u} ${u}?>`,
				`<?xml version="${u}" encoding="${u}"?>`,
				`<!DOCTYPE ${u} [<!ELEMENT ${u} ${u}><!ATTLIST ${u} ${u} CDATA #FIXED ${u}><!ENTITY ${u} ""><!ENTITY ${u} SYSTEM "x" NDATA ${u}>]>`
			]
			for (const p of payloads) {
				const doc = parse(p)
				assert.equal(doc.type, Document, `Crashed on payload ${JSON.stringify(p)}`)
			}
		}

		// Ensure Unicode whitespace tag name doesn't throw and falls back to text
		const nbspTag = parse("<\u00A0>hi</\u00A0>")
		assert.equal(nbspTag.type, Document)
		assert.equal(nbspTag.text, "<\u00A0>hi")
	})

	it("resists Object.prototype key collisions and prototype pollution attacks", () => {
		const protoKeys = ["toString", "constructor", "valueOf", "hasOwnProperty", "isPrototypeOf", "__proto__"]

		for (const key of protoKeys) {
			const doc = parse(`<${key}><span>ok</span></${key}>`)
			assert.equal(doc.firstChild.type, Element, `Expected Element for <${key}>`)
			assert.equal(doc.firstChild.name, key)
			assert.equal(doc.firstChild.firstChild.type, Element, `<${key}> falsely entered raw-text or void mode`)
			assert.equal(doc.firstChild.firstChild.name, "span")

			const htmlDoc = parse(`<${key}><div/></${key}>`, { htmlMode: true })
			assert.equal(htmlDoc.firstChild.name, key.toLowerCase())
			assert.equal(htmlDoc.firstChild.firstChild.name, "div")
		}

		const polluted = parse(`<div __proto__="polluted" constructor="x" toString="y" hasOwnProperty="z"/>`)
		assert.equal(({}).polluted, undefined)
		assert.equal(Object.prototype.polluted, undefined)
		assert.equal(polluted.firstChild.attributes.constructor, "x")
		assert.equal(polluted.firstChild.attributes.toString, "y")
		assert.equal(polluted.firstChild.attributes.hasOwnProperty, "z")
	})

	it("handles onElement returning undefined (keep) or replacement Node", () => {
		let seen = 0
		const keepDoc = parse(`<div>a</div>`, {
			onElement: () => {
				seen++
			}
		})
		assert.equal(seen, 1)
		assert.equal(keepDoc.firstChild.name, "div")

		const replaceDoc = parse(`<div>a</div>`, {
			onElement: () => new Node({ type: Element, name: "section" })
		})
		assert.equal(replaceDoc.firstChild.name, "section")
		assert.equal(replaceDoc.firstChild.text, "a")
	})
})

describe("15. Algorithmic complexity (O(N^2) DoS resistance) & byte-level fuzzing", () => {
	it("processes hostile rollback & deep-nesting bombs in strictly linear time (< 500ms each)", () => {
		const bombs = [
			{ name: "quoted rollback bomb", input: `${'<a x=" <b x=" '.repeat(5000)}<>`, htmlMode: false },
			{ name: "unclosed quote rollback bomb", input: `${'<a x="'.repeat(5000)}<b y='1'>`, htmlMode: false },
			{ name: "unclosed tag bomb", input: "<a ".repeat(20000), htmlMode: false },
			{ name: "unclosed quote bomb", input: "<a x='".repeat(10000), htmlMode: false },
			{ name: "stray slash bomb", input: `<div ${"/ ".repeat(20000)}>`, htmlMode: false },
			{ name: "raw-text fake-close bomb", input: `<script>${"</script ".repeat(10000)}`, htmlMode: true },
			{
				name: "deep htmlMode div soup",
				input: `${"<div>".repeat(5000)}x${"</div>".repeat(5000)}`,
				htmlMode: true
			},
			{
				name: "deep li inside deep divs",
				input: `<ul><li>${"<div>".repeat(3000)}x${"</div>".repeat(3000)}<li>y</ul>`,
				htmlMode: true
			},
			{ name: "malformed DTD nesting bomb", input: `<!DOCTYPE x [${"[".repeat(5000)}`, htmlMode: false }
		]

		for (const bomb of bombs) {
			const start = performance.now()
			const doc = parse(bomb.input, { htmlMode: bomb.htmlMode })
			const elapsed = performance.now() - start
			assert.equal(doc.type, Document, bomb.name)
			assert.ok(elapsed < 500, `${bomb.name} took ${elapsed.toFixed(1)}ms (expected < 500ms)`)
		}
	})

	it("survives 500 byte-level adversarial fuzz runs mixing random bytes, surrogates, and prototype names", () => {
		let seed = 0x12345678
		function rand() {
			seed |= 0
			seed = (seed + 0x6d2b79f5) | 0
			let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296
		}

		const specials = [
			"<",
			">",
			"/",
			"=",
			'"',
			"'",
			"!",
			"?",
			"-",
			"[",
			"]",
			"\u0000",
			"\u00A0",
			"\u200D",
			"\uFEFF",
			"\uD800",
			"\uDFFF",
			"toString",
			"constructor",
			"__proto__",
			"<!--",
			"-->",
			"<![CDATA[",
			"]]>",
			"<!DOCTYPE",
			"<?xml",
			"?>"
		]

		for (let run = 0; run < 500; run++) {
			const count = 10 + Math.floor(rand() * 60)
			let input = ""
			for (let j = 0; j < count; j++) {
				if (rand() < 0.4) {
					input += String.fromCharCode(Math.floor(rand() * 256))
				} else {
					input += specials[Math.floor(rand() * specials.length)]
				}
			}
			const doc = parse(input, { htmlMode: run % 2 === 0 })
			assert.equal(doc.type, Document, `Failed byte-fuzz run ${run}`)
		}
	})
})

describe("16. Entity decoding & DTD entity expansion", () => {
	it("preserves entities raw by default and decodes XML5 / HTML5 entities when opted in", () => {
		const raw = parse(`<p title="&amp;&quot;">&lt;hi&gt; &copy; &#39;</p>`)
		assert.equal(raw.firstChild.attributes.title, "&amp;&quot;")
		assert.equal(raw.firstChild.text, "&lt;hi&gt; &copy; &#39;")

		const xmlDecoded = parse(`<p title="&amp;&apos;">&lt;hi&gt; &copy; &#39; &#x1F600;</p>`, {
			decodeEntities: "xml"
		})
		assert.equal(xmlDecoded.firstChild.attributes.title, "&'")
		assert.equal(xmlDecoded.firstChild.text, "<hi> &copy; ' 😀")

		const htmlDecoded = parse(
			`<p title="&quot;ok&quot;">&copy;2026 &mdash; &euro;10 &nbsp; &alpha; &eacute; &#128; &#146; &#0; &#xD800; &#x110000;</p>`,
			{ htmlMode: true, decodeEntities: true }
		)
		assert.equal(htmlDecoded.firstChild.attributes.title, '"ok"')
		assert.equal(
			htmlDecoded.firstChild.text,
			"©2026 — €10 \u00A0 α é € ’ \uFFFD \uFFFD \uFFFD"
		)
		assert.equal(decodeEntities("&amp;&lt;&gt;", "xml"), "&<>")
	})

	it("preserves query parameters without ';' and skips decoding inside script/style/CDATA/comments", () => {
		const doc = parse(
			`<a href="https://example.com/?a=1&copy=2&reg=3">link</a>` +
				`<title>A &amp; B</title>` +
				`<textarea>&lt;ok&gt;</textarea>` +
				`<script>const x = "&amp;";</script>` +
				`<style>.a::before{content:"&amp;"}</style>` +
				`<![CDATA[&amp;]]><!-- &amp; -->`,
			{ htmlMode: true, decodeEntities: true }
		)
		assert.equal(doc.children[0].attributes.href, "https://example.com/?a=1&copy=2&reg=3")
		assert.equal(doc.children[1].text, "A & B")
		assert.equal(doc.children[2].text, "<ok>")
		assert.equal(doc.children[3].text, 'const x = "&amp;";')
		assert.equal(doc.children[4].text, '.a::before{content:"&amp;"}')
		assert.equal(doc.children[5].value, "&amp;")
		assert.equal(doc.children[6].value, " &amp; ")
	})

	it("expands internal DTD entities and resists Billion-Laughs entity-bomb DoS", () => {
		const dtdDoc = parse(`<!DOCTYPE r [<!ENTITY author "Jacob">]><r attr="&author;">By &author;</r>`, {
			decodeEntities: true
		})
		assert.equal(dtdDoc.firstChild.attributes.attr, "Jacob")
		assert.equal(dtdDoc.firstChild.text, "By Jacob")

		const bombXml = `<!DOCTYPE lolz [
			<!ENTITY lol "lol">
			<!ENTITY lol1 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
			<!ENTITY lol2 "&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;">
			<!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">
			<!ENTITY lol4 "&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;">
			<!ENTITY lol5 "&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;">
			<!ENTITY lol6 "&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;">
			<!ENTITY lol7 "&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;">
		]><lolz>&lol7;</lolz>`

		const start = performance.now()
		const bombDoc = parse(bombXml, { decodeEntities: true })
		const elapsed = performance.now() - start
		assert.equal(bombDoc.firstChild.name, "lolz")
		assert.ok(bombDoc.firstChild.text.length <= 1_100_000)
		assert.ok(elapsed < 500, `Billion-laughs test took ${elapsed.toFixed(1)}ms`)
	})
})

describe("17. HTML5 spec repair (html5Repair, adoptionAgency, fosterParenting, wrapDocument, plaintext)", () => {
	it("applies adoptionAgency to misnested formatting elements while preserving attributes", () => {
		const doc = parse(`<div><b>1<i class="em">2</b>3</i></div>`, {
			htmlMode: true,
			adoptionAgency: true
		})
		const div = doc.firstChild
		assert.equal(div.children.length, 2)
		const b = div.children[0]
		assert.equal(b.name, "b")
		assert.equal(b.children[0].value, "1")
		assert.equal(b.children[1].name, "i")
		assert.equal(b.children[1].attributes.class, "em")
		assert.equal(b.children[1].text, "2")

		const reopenedI = div.children[1]
		assert.equal(reopenedI.name, "i")
		assert.equal(reopenedI.attributes.class, "em")
		assert.equal(reopenedI.text, "3")
	})

	it("applies fosterParenting for stray text/elements inside table containers", () => {
		const doc = parse(`<div><table>fosteredText<span id="f">fosteredSpan</span><tr><td>cell</td></tr></table></div>`, {
			htmlMode: true,
			fosterParenting: true
		})
		const div = doc.firstChild
		assert.deepEqual(
			div.children.map(c => (c.type === Text ? `#text:${c.value}` : c.name)),
			["#text:fosteredText", "span", "table"]
		)
		assert.equal(div.children[1].attributes.id, "f")
		assert.equal(div.children[1].text, "fosteredSpan")
		const table = div.children[2]
		assert.equal(table.children.length, 1)
		assert.equal(table.firstChild.name, "tr")
	})

	it("inserts implied <tbody> around direct <tr> in <table> and normalizes SVG/MathML casing", () => {
		const doc = parse(
			`<table><tr><td>1</td></tr></table>` +
				`<svg viewbox="0 0 10 10" preserveaspectratio="none"><lineargradient gradientunits="userSpaceOnUse"><stop/></lineargradient></svg>` +
				`<math definitionurl="http://x"></math>`,
			{ htmlMode: true, html5Repair: true }
		)
		const table = doc.children[0]
		assert.equal(table.firstChild.name, "tbody")
		assert.equal(table.firstChild.firstChild.name, "tr")

		const svg = doc.children[1]
		assert.equal(svg.attributes.viewBox, "0 0 10 10")
		assert.equal(svg.attributes.preserveAspectRatio, "none")
		assert.equal(svg.firstChild.name, "linearGradient")
		assert.equal(svg.firstChild.attributes.gradientUnits, "userSpaceOnUse")

		const math = doc.children[2]
		assert.equal(math.attributes.definitionURL, "http://x")
	})

	it("wraps fragments in <html><head></head><body>...</body></html> when wrapDocument: true", () => {
		const doc = parse(`<title>Hi</title><p>Body</p>`, { htmlMode: true, wrapDocument: true })
		assert.equal(doc.children.length, 1)
		const html = doc.firstChild
		assert.equal(html.name, "html")
		assert.equal(html.children[0].name, "head")
		assert.equal(html.children[0].firstChild.name, "title")
		assert.equal(html.children[1].name, "body")
		assert.equal(html.children[1].firstChild.name, "p")
	})

	it("treats <plaintext> in htmlMode as raw text to EOF", () => {
		const doc = parse(`<div>before</div><plaintext><b>literal</b></plaintext>still raw`, { htmlMode: true })
		assert.equal(doc.children.length, 2)
		assert.equal(doc.children[1].name, "plaintext")
		assert.equal(doc.children[1].text, "<b>literal</b></plaintext>still raw")
	})
})

describe("18. Incremental chunked streaming (StreamParser, createStreamParser, parseStream)", () => {
	function snapshotTree(node) {
		return {
			type: node.type,
			name: node.name,
			value: node.value,
			attributes: node.attributes,
			children: node.children.map(snapshotTree)
		}
	}

	it("produces an identical Virty tree to parse() even when fed 1 character at a time", () => {
		const input =
			`<?xml version="1.0" encoding="UTF-8"?>\n` +
			`<!DOCTYPE html>\n` +
			`<!-- leading comment -->\n` +
			`<div id="a" data-x='1<2' bool>\n` +
			`  hello &amp; a < b <script>const s = "</scripted>";</script>\n` +
			`  <![CDATA[bracket ]]> end\n` +
			`</div>`

		const expected = parse(input, { htmlMode: true, decodeEntities: true })

		const sp = createStreamParser({ htmlMode: true, decodeEntities: true })
		for (let i = 0; i < input.length; i++) {
			sp.write(input[i])
		}
		const streamed = sp.end()

		assert.deepEqual(snapshotTree(streamed), snapshotTree(expected))
		assert.equal(streamed.xmlDeclaration.version, "1.0")
		assert.equal(streamed.doctypeDeclaration.element, "html")
	})

	it("handles multi-byte UTF-8 Buffers split across arbitrary byte boundaries", () => {
		const input = `<p data-e="🎉">👨‍👩‍👧‍👦 안녕하세요</p>`
		const buf = Buffer.from(input, "utf8")
		const sp = new StreamParser()
		// Split every 1 or 2 bytes right inside multi-byte UTF-8 sequences
		for (let i = 0; i < buf.length; i += 2) {
			sp.write(buf.subarray(i, Math.min(i + 2, buf.length)))
		}
		const doc = sp.end()
		assert.equal(doc.firstChild.attributes["data-e"], "🎉")
		assert.equal(doc.firstChild.text, "👨‍👩‍👧‍👦 안녕하세요")
	})

	it("supports async parseStream(Readable) and toWritable() on real fixtures", async () => {
		const htmlBuf = fs.readFileSync(path.join(ROOT_DIR, "dev", "example.html"))
		const chunks = []
		for (let i = 0; i < htmlBuf.length; i += 64) {
			chunks.push(htmlBuf.subarray(i, Math.min(i + 64, htmlBuf.length)))
		}
		const streamed = await parseStream(Readable.from(chunks), { htmlMode: true })
		const direct = parse(htmlBuf, { htmlMode: true })
		assert.deepEqual(snapshotTree(streamed), snapshotTree(direct))

		const sp = new StreamParser()
		const writable = sp.toWritable()
		await new Promise((resolve, reject) => {
			writable.on("finish", resolve)
			writable.on("error", reject)
			Readable.from(["<root>", "<item>1</item>", "</root>"]).pipe(writable)
		})
		assert.equal(writable.document.firstChild.name, "root")
		assert.equal(writable.document.firstChild.firstChild.text, "1")
	})
})

describe("19. XML namespaces (resolveNamespaces, getNamespace) & strict XML 1.0 (xmlStrict)", () => {
	it("resolves default xmlns, prefixed namespaces, shadowing, and unprefixed attribute isolation", () => {
		const xml = `<worksheet xmlns="urn:sheet" xmlns:r="urn:rel" xml:space="preserve"><c r:id="r1" plain="1"><r:inner xmlns:r="urn:rel2" r:id="r2"/></c></worksheet>`
		const doc = parse(xml, { resolveNamespaces: true, strict: true })

		const ws = doc.firstChild
		const wsNs = getNamespace(ws)
		assert.equal(wsNs.prefix, null)
		assert.equal(wsNs.localName, "worksheet")
		assert.equal(wsNs.uri, "urn:sheet")
		assert.equal(wsNs.attributes.xmlns.uri, "http://www.w3.org/2000/xmlns/")
		assert.equal(wsNs.attributes["xmlns:r"].uri, "http://www.w3.org/2000/xmlns/")
		assert.equal(wsNs.attributes["xml:space"].uri, "http://www.w3.org/XML/1998/namespace")

		const c = ws.firstChild
		const cNs = getNamespace(c)
		assert.equal(cNs.uri, "urn:sheet")
		assert.equal(cNs.attributes["r:id"].uri, "urn:rel")
		assert.equal(cNs.attributes["r:id"].localName, "id")
		assert.equal(cNs.attributes.plain.uri, null)

		const inner = c.firstChild
		const innerNs = getNamespace(inner)
		assert.equal(innerNs.prefix, "r")
		assert.equal(innerNs.localName, "inner")
		assert.equal(innerNs.uri, "urn:rel2")
		assert.equal(innerNs.attributes["r:id"].uri, "urn:rel2")

		assert.throws(() => parse(`<foo:bar/>`, { resolveNamespaces: true, strict: true }), UnexpectedTokenError)
	})

	it("enforces XML 1.0 xmlStrict rules and passes on every XML/RELS entry in dev/report.xlsx", () => {
		const invalidXmls = [
			`<a x="1" x="2"/>`,
			`<a/><b/>`,
			`text<a/>`,
			`<a b=1/>`,
			`<a b/>`,
			`< a/>`,
			`<a><!-- a -- b --></a>`,
			`<a>\x07</a>`
		]
		for (const bad of invalidXmls) {
			assert.throws(() => parse(bad, { xmlStrict: true }), Error, `Expected xmlStrict throw for: ${bad}`)
		}

		const xlsxBuf = fs.readFileSync(path.join(ROOT_DIR, "dev", "report.xlsx"))
		const entries = readZipEntries(xlsxBuf).filter(e => e.name.endsWith(".xml") || e.name.endsWith(".rels"))
		for (const entry of entries) {
			const doc = parse(entry.content, { xmlStrict: true, resolveNamespaces: true })
			assert.equal(doc.type, Document, entry.name)
		}
	})
})

describe("20. Per-node source locations (trackLocations, getLocation)", () => {
	it("records byte offsets and 1-based line/column locations on all node types", () => {
		const input = `<root>\n  <child id="1"/>\n  hi<!--c-->\n</root>`
		const doc = parse(input, { trackLocations: true })

		const root = doc.firstChild
		const rootLoc = getLocation(root)
		assert.deepEqual(rootLoc, {
			start: 0,
			end: input.length,
			openTagEnd: 6,
			startLine: 1,
			startColumn: 1,
			endLine: 4,
			endColumn: 8
		})

		const child = root.children[1]
		assert.equal(child.name, "child")
		const childLoc = getLocation(child)
		assert.equal(input.slice(childLoc.start, childLoc.end), `<child id="1"/>`)
		assert.equal(childLoc.startLine, 2)
		assert.equal(childLoc.startColumn, 3)

		const comment = root.children[3]
		assert.equal(comment.type, Comment)
		const commentLoc = getLocation(comment)
		assert.equal(input.slice(commentLoc.start, commentLoc.end), `<!--c-->`)
		assert.equal(commentLoc.startLine, 3)

		const untracked = parse(`<root/>`)
		assert.equal(getLocation(untracked.firstChild), undefined)
	})

	it("maintains exact locations across StreamParser chunks", () => {
		const input = `<a\n><b/>hi</a>`
		const sp = new StreamParser({ trackLocations: true })
		for (const ch of input) sp.write(ch)
		const doc = sp.end()

		const aLoc = getLocation(doc.firstChild)
		assert.equal(aLoc.start, 0)
		assert.equal(aLoc.end, input.length)
		assert.equal(aLoc.openTagEnd, 4)
		assert.equal(aLoc.startLine, 1)
		assert.equal(aLoc.endLine, 2)

		const bLoc = getLocation(doc.firstChild.firstChild)
		assert.equal(input.slice(bLoc.start, bLoc.end), "<b/>")
		assert.equal(bLoc.startLine, 2)
		assert.equal(bLoc.startColumn, 2)
	})
})

describe("21. Deep adversarial torture for entity, HTML5 repair, streaming, namespace & combined flags", () => {
	it("resists entity-scan O(N^2) bombs, circular DTD entities, and handles >1MB normal entity text", () => {
		const start1 = performance.now()
		const ampBomb = `<p>${"&".repeat(50000)};</p>`
		const ampDoc = parse(ampBomb, { htmlMode: true, decodeEntities: true })
		const elapsed1 = performance.now() - start1
		assert.equal(ampDoc.firstChild.text.length, 50001)
		assert.ok(elapsed1 < 150, `Ampersand bomb took ${elapsed1.toFixed(1)}ms`)

		const circularXml = `<!DOCTYPE r [<!ENTITY a "&b;"><!ENTITY b "&a;">]><r>&a;</r>`
		const circDoc = parse(circularXml, { decodeEntities: true })
		assert.equal(circDoc.firstChild.name, "r")
		assert.ok(circDoc.firstChild.text === "&a;" || circDoc.firstChild.text === "&b;")

		const bigText = `${"a".repeat(1_200_000)}&amp;`
		const bigDoc = parse(`<p>${bigText}</p>`, { decodeEntities: true })
		assert.equal(bigDoc.firstChild.text.length, 1_200_001)
		assert.ok(bigDoc.firstChild.text.endsWith("&"))
	})

	it("resists adoptionAgency & fosterParenting O(N^2) bombs and onElement=null filtering", () => {
		const startAdopt = performance.now()
		const adoptBomb = `${"<b><i><u>".repeat(500)}${"</b>".repeat(500)}`
		const adoptDoc = parse(adoptBomb, { htmlMode: true, adoptionAgency: true })
		const adoptElapsed = performance.now() - startAdopt
		assert.equal(adoptDoc.type, Document)
		assert.ok(adoptElapsed < 500, `adoptionAgency bomb took ${adoptElapsed.toFixed(1)}ms`)

		const startFoster = performance.now()
		const fosterBomb = `<div><table>${"<div>x</div>".repeat(3000)}</table></div>`
		const fosterDoc = parse(fosterBomb, { htmlMode: true, fosterParenting: true })
		const fosterElapsed = performance.now() - startFoster
		assert.equal(fosterDoc.firstChild.children.length, 3001)
		assert.equal(fosterDoc.firstChild.lastChild.name, "table")
		assert.ok(fosterElapsed < 500, `fosterParenting bomb took ${fosterElapsed.toFixed(1)}ms`)

		const filteredDoc = parse(`<table><div>kept-or-dropped</div><tr><td>1</td></tr></table>`, {
			htmlMode: true,
			fosterParenting: true,
			onElement: node => (node.name === "table" ? null : node)
		})
		assert.equal(filteredDoc.type, Document)
	})

	it("survives 300 kitchen-sink byte-fuzz runs with ALL opt-in flags enabled simultaneously", () => {
		let seed = 0xdeadbeef
		function rand() {
			seed |= 0
			seed = (seed + 0x6d2b79f5) | 0
			let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296
		}

		const tokens = [
			"<",
			">",
			"/",
			"=",
			'"',
			"'",
			":",
			"&amp;",
			"&#128;",
			"&unknown;",
			"<table>",
			"</table>",
			"<tr>",
			"<td>",
			"<b>",
			"</b>",
			"<i>",
			"</i>",
			"<svg viewbox='0 0 1 1'>",
			"</svg>",
			"<script>",
			"</script>",
			"<plaintext>",
			"xmlns='urn:a'",
			"xmlns:x='urn:b'",
			"x:attr='1'",
			"<!DOCTYPE x [<!ENTITY e 'v'>]>",
			"<?xml version='1.0'?>",
			"<!-- c -->",
			"<![CDATA[x]]>",
			"toString",
			"constructor",
			"__proto__",
			"\u0000",
			"\u00A0",
			"\uD800",
			"\n"
		]

		for (let run = 0; run < 300; run++) {
			const count = 12 + Math.floor(rand() * 55)
			let input = ""
			for (let j = 0; j < count; j++) {
				if (rand() < 0.25) {
					input += String.fromCharCode(Math.floor(rand() * 256))
				} else {
					input += tokens[Math.floor(rand() * tokens.length)]
				}
			}
			const doc = parse(input, {
				htmlMode: true,
				html5Repair: true,
				decodeEntities: true,
				resolveNamespaces: true,
				trackLocations: true,
				wrapDocument: true
			})
			assert.equal(doc.type, Document, `Failed kitchen-sink fuzz run ${run}`)
			assert.ok(doc.firstChild && doc.firstChild.name === "html")
		}
	})

	it("matches parse() tree and trackLocations 100% identically across 100 irregular chunk-streamed fuzz docs", () => {
		function snapshotWithLocs(node) {
			const loc = getLocation(node)
			return {
				type: node.type,
				name: node.name,
				value: node.value,
				attributes: node.attributes,
				loc: loc ? { start: loc.start, end: loc.end, startLine: loc.startLine, endLine: loc.endLine } : null,
				children: node.children.map(snapshotWithLocs)
			}
		}

		let seed = 0x9e3779b9
		function rand() {
			seed |= 0
			seed = (seed + 0x6d2b79f5) | 0
			let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296
		}

		const parts = [
			`<?xml version="1.0"?>\n`,
			`<!DOCTYPE html>\n`,
			`<div id="a" data-x='1<2' flag>`,
			`</div>`,
			`<p>text &amp; a < b `,
			`</p>`,
			`<span>👨‍👩‍👧‍👦 안녕</span>`,
			`<!-- comment -- > -->`,
			`<![CDATA[x ]]>`,
			`<script>if (a < b) { const x = "</scripted>"; }</script>`,
			`<br/>`,
			`<?pi val?>`,
			`\n`
		]
		const chunkSizes = [1, 2, 3, 5, 7, 13]

		for (let run = 0; run < 100; run++) {
			const len = 5 + Math.floor(rand() * 25)
			let docStr = ""
			for (let j = 0; j < len; j++) {
				docStr += parts[Math.floor(rand() * parts.length)]
			}
			const opts = {
				htmlMode: run % 2 === 0,
				decodeEntities: true,
				trackLocations: true
			}

			const direct = parse(docStr, opts)
			const buf = Buffer.from(docStr, "utf8")
			const sp = new StreamParser(opts)
			let pos = 0
			let step = 0
			while (pos < buf.length) {
				const size = chunkSizes[step % chunkSizes.length]
				sp.write(buf.subarray(pos, Math.min(pos + size, buf.length)))
				pos += size
				step++
			}
			const streamed = sp.end()

			assert.deepEqual(snapshotWithLocs(streamed), snapshotWithLocs(direct), `Stream mismatch on run ${run}`)
		}
	})

	it("handles malformed QNames, xmlns unbinding, and wrapDocument edge cases", () => {
		const colonStartPerm = parse("<:a/>", { resolveNamespaces: true })
		assert.equal(colonStartPerm.firstChild.type, Text)
		assert.equal(colonStartPerm.firstChild.value, "<:a/>")
		assert.throws(() => parse("<:a/>", { resolveNamespaces: true, strict: true }), UnexpectedTokenError)

		for (const q of ["<a:/>", "<a:b:c/>"]) {
			const perm = parse(q, { resolveNamespaces: true })
			assert.equal(perm.firstChild.type, Element)
			assert.equal(getNamespace(perm.firstChild).prefix, null)
			assert.throws(() => parse(q, { resolveNamespaces: true, strict: true }), UnexpectedTokenError)
		}

		for (const badAttr of [`<div :a="1"/>`, `<div a:="1"/>`, `<div a:b:c="1"/>`]) {
			const perm = parse(badAttr, { resolveNamespaces: true })
			assert.equal(perm.firstChild.type, Element)
			assert.throws(() => parse(badAttr, { resolveNamespaces: true, strict: true }), UnexpectedTokenError)
		}

		const unbind = parse(`<root xmlns="urn:a"><child xmlns=""><leaf/></child></root>`, {
			resolveNamespaces: true,
			strict: true
		})
		assert.equal(getNamespace(unbind.firstChild).uri, "urn:a")
		assert.equal(getNamespace(unbind.firstChild.firstChild).uri, null)
		assert.equal(getNamespace(unbind.firstChild.firstChild.firstChild).uri, null)

		assert.equal(parse("", { htmlMode: true, wrapDocument: true }).firstChild.name, "html")
		const doctypeWrapped = parse(`<!DOCTYPE html><!-- c --><p>hi</p>`, { htmlMode: true, wrapDocument: true })
		assert.equal(doctypeWrapped.doctypeDeclaration.element, "html")
		assert.equal(doctypeWrapped.firstChild.name, "html")

		const alreadyWrapped = parse(`<html><body>ok</body></html>`, { htmlMode: true, wrapDocument: true })
		assert.equal(alreadyWrapped.children.length, 1)
		assert.equal(alreadyWrapped.firstChild.firstChild.name, "body")
	})
})

describe("22. Diagnostics (onError), SAX Events, Encoding, Fragment Context & Line Endings", () => {
	it("collects non-fatal diagnostics via onError across tokenizer, declarations, namespaces, and builder", () => {
		const errors = []
		const html = `<?xml version=1.0 ?><!DOCTYPE PUBLIC><!--><div><span></div><img src="ok"></br><unclosed>hi<p>a<b>c</bad>`
		const doc = parse(html, {
			htmlMode: true,
			onError(err) {
				errors.push(err)
			}
		})

		assert.equal(doc.type, Document)
		assert.ok(errors.length >= 6)
		assert.ok(errors.some(e => e.message.includes("XML declaration")))
		assert.ok(errors.some(e => e.message.includes("DOCTYPE")))
		assert.ok(errors.some(e => e.message.includes("comment")))
		assert.ok(errors.some(e => e.message.includes("</br>")))
		assert.ok(errors.some(e => e.message.includes("Expected closing tag for <span>, instead found </div>")))
		assert.ok(errors.some(e => e.message.includes("Unmatched closing tag </bad>")))
		assert.ok(errors.some(e => e.message.includes("unclosed element")))

		// Valid HTML implicit close does NOT trigger false-positive errors
		const validHtmlErrors = []
		parse(`<ul><li>one<li>two</ul><div><p>hello</div>`, {
			htmlMode: true,
			onError(err) {
				validHtmlErrors.push(err)
			}
		})
		assert.equal(validHtmlErrors.length, 0)

		// Strict + onError still reports to onError before throwing
		const strictErrs = []
		assert.throws(
			() =>
				parse(`<div><span></div>`, {
					strict: true,
					onError(err) {
						strictErrs.push(err)
					}
				}),
			UnmatchedClosingTag
		)
		assert.equal(strictErrs.length, 1)

		// Namespace errors report via onError in permissive mode
		const nsErrs = []
		parse(`<u:tag xmlns:bad=""><child :attr="1"/></u:tag>`, {
			resolveNamespaces: true,
			onError(err) {
				nsErrs.push(err)
			}
		})
		assert.ok(nsErrs.length >= 3)
	})

	it("supports DOM-less SAX event parsing in one-shot, StreamParser, and Readable streams", async () => {
		const events = []
		const ret = parseEvents(
			`<?xml version="1.0"?><!DOCTYPE note [<!ENTITY copy "(c)">]><!-- c --><ul><li>a &copy;<li><img src="x"/><![CDATA[raw]]><?pi val?>`,
			{
				onXmlDeclaration(decl) {
					events.push(["xml", decl.version])
				},
				onDoctype(decl) {
					events.push(["doctype", decl.element])
				},
				onComment(val) {
					events.push(["comment", val])
				},
				onOpenTag(name, attrs, meta) {
					events.push(["open", name, attrs, meta.selfClosing, meta.isVoid])
				},
				onCloseTag(name, meta) {
					events.push(["close", name, meta.implicit])
				},
				onText(val) {
					events.push(["text", val])
				},
				onCDATA(val) {
					events.push(["cdata", val])
				},
				onProcessingInstruction(target, val) {
					events.push(["pi", target, val])
				},
				onEnd() {
					events.push(["end"])
				}
			},
			{ htmlMode: true, decodeEntities: true, trimComments: true }
		)

		assert.equal(ret, undefined)
		assert.deepEqual(events, [
			["xml", "1.0"],
			["doctype", "note"],
			["comment", "c"],
			["open", "ul", {}, false, false],
			["open", "li", {}, false, false],
			["text", "a (c)"],
			["close", "li", true],
			["open", "li", {}, false, false],
			["open", "img", { src: "x" }, true, true],
			["cdata", "raw"],
			["pi", "pi", "val"],
			["close", "li", true],
			["close", "ul", true],
			["end"]
		])

		// StreamParser({ events }) emits coalesced events across tiny chunks and returns null
		const streamedEvents = []
		const sp = new StreamParser({
			htmlMode: true,
			events: {
				onOpenTag(name, attrs) {
					streamedEvents.push(["open", name, attrs])
				},
				onText(val) {
					streamedEvents.push(["text", val])
				},
				onCloseTag(name, meta) {
					streamedEvents.push(["close", name, meta.implicit])
				},
				onEnd() {
					streamedEvents.push(["end"])
				}
			}
		})
		const sample = `<div id="main">hello world</div>`
		for (let i = 0; i < sample.length; i += 2) {
			sp.write(sample.slice(i, i + 2))
		}
		assert.equal(sp.end(), null)
		assert.deepEqual(streamedEvents, [
			["open", "div", { id: "main" }],
			["text", "hello world"],
			["close", "div", false],
			["end"]
		])

		// Async iterable / Readable via parseEventsStream
		const asyncEvents = []
		await parseEventsStream(
			Readable.from(["<a>", "hi", "</a>"]),
			{
				onOpenTag(name) {
					asyncEvents.push(`+${name}`)
				},
				onText(val) {
					asyncEvents.push(val)
				},
				onCloseTag(name) {
					asyncEvents.push(`-${name}`)
				}
			}
		)
		assert.deepEqual(asyncEvents, ["+a", "hi", "-a"])
	})

	it("auto-detects UTF-8 / UTF-16LE / UTF-16BE BOMs and respects explicit encoding in one-shot and streaming", () => {
		const sample = `<doc attr="✓">héllo 🚀</doc>`

		// UTF-16LE with BOM (split 1-byte at a time in StreamParser)
		const utf16leBom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(sample, "utf16le")])
		const doc16le = parse(utf16leBom)
		assert.equal(doc16le.firstChild.attributes.attr, "✓")
		assert.equal(doc16le.firstChild.firstChild.value, "héllo 🚀")

		const sp16le = new StreamParser()
		for (let i = 0; i < utf16leBom.length; i++) sp16le.write(utf16leBom.subarray(i, i + 1))
		assert.equal(sp16le.end().firstChild.firstChild.value, "héllo 🚀")

		// UTF-16BE with BOM
		const beBody = Buffer.from(sample, "utf16le")
		for (let i = 0; i + 1 < beBody.length; i += 2) {
			const tmp = beBody[i]
			beBody[i] = beBody[i + 1]
			beBody[i + 1] = tmp
		}
		const utf16beBom = Buffer.concat([Buffer.from([0xfe, 0xff]), beBody])
		assert.equal(parse(new Uint8Array(utf16beBom)).firstChild.firstChild.value, "héllo 🚀")

		const sp16be = new StreamParser()
		for (let i = 0; i < utf16beBom.length; i++) sp16be.write(utf16beBom.subarray(i, i + 1))
		assert.equal(sp16be.end().firstChild.firstChild.value, "héllo 🚀")

		// UTF-8 BOM + ArrayBuffer + parseEvents
		const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(sample, "utf8")])
		const ab = utf8Bom.buffer.slice(utf8Bom.byteOffset, utf8Bom.byteOffset + utf8Bom.byteLength)
		let saxText = ""
		parseEvents(ab, {
			onText(v) {
				saxText += v
			}
		})
		assert.equal(saxText, "héllo 🚀")

		// Explicit latin1 encoding (single-byte 0xE9 = é)
		const latin1Buf = Buffer.from(`<p>caf\xe9</p>`, "latin1")
		assert.equal(parse(latin1Buf, { encoding: "latin1" }).firstChild.firstChild.value, "café")

		const spLatin1 = new StreamParser({ encoding: "latin1" })
		for (let i = 0; i < latin1Buf.length; i += 3) {
			spLatin1.write(latin1Buf.subarray(i, i + 3))
		}
		assert.equal(spLatin1.end().firstChild.firstChild.value, "café")
	})

	it("parses HTML/XML fragments with context without wrapping or corrupting the root stack", () => {
		const tableFrag = parse(`<tr><td>A</td><td>B</td></tr>`, {
			htmlMode: true,
			html5Repair: true,
			context: "table"
		})
		assert.equal(tableFrag.children.length, 1)
		assert.equal(tableFrag.firstChild.name, "tbody")
		assert.equal(tableFrag.firstChild.firstChild.name, "tr")

		const trFrag = parse(`<td>1<td>2</table></tr>`, {
			htmlMode: true,
			context: "tr"
		})
		assert.deepEqual(
			trFrag.children.map(c => [c.name, c.firstChild.value]),
			[
				["td", "1"],
				["td", "2"]
			]
		)

		const svgFrag = parse(`<lineargradient id="g"/><foreignobject><DIV CLASS="x">ok</DIV></foreignobject>`, {
			htmlMode: true,
			normalizeForeignNames: true,
			context: "svg"
		})
		assert.equal(svgFrag.children[0].name, "linearGradient")
		assert.equal(svgFrag.children[1].name, "foreignObject")
		assert.equal(svgFrag.children[1].firstChild.name, "div")
		assert.equal(svgFrag.children[1].firstChild.attributes.class, "x")

		const scriptFrag = parse(`if (a < b && c > d) { alert("hi") }</script><span>after</span>`, {
			htmlMode: true,
			context: "script"
		})
		assert.equal(scriptFrag.children[0].type, Text)
		assert.equal(scriptFrag.children[0].value, `if (a < b && c > d) { alert("hi") }`)
		assert.equal(scriptFrag.children[1].name, "span")

		// StreamParser with raw fragment context preserves literal `<` across chunks
		const spScript = new StreamParser({ htmlMode: true, context: "script" })
		spScript.write("const x = a <")
		spScript.write(" b && c > d;")
		const spScriptDoc = spScript.end()
		assert.equal(spScriptDoc.children.length, 1)
		assert.equal(spScriptDoc.firstChild.value, "const x = a < b && c > d;")

		const textareaFrag = parse(`<b>not bold</b> &amp; ok`, {
			htmlMode: true,
			decodeEntities: true,
			context: "textarea"
		})
		assert.equal(textareaFrag.children.length, 1)
		assert.equal(textareaFrag.firstChild.value, "<b>not bold</b> & ok")

		// xmlStrict + context permits multiple fragment children and root-level text inside context
		const xmlFrag = parse(`prefix <a/> <b/>`, { xmlStrict: true, context: "div" })
		assert.equal(xmlFrag.children.length, 4)
	})

	it("normalizes CRLF/CR line endings when normalizeLineEndings is enabled (including split chunks)", () => {
		const raw = "<div a=\"1\r\n2\r3\">line1\r\nline2\rline3\r\n\r\nend<!--c\r\nd--></div>"

		// Disabled by default (lossless)
		const untouched = parse(raw)
		assert.equal(untouched.firstChild.attributes.a, "1\r\n2\r3")
		assert.equal(untouched.firstChild.firstChild.value, "line1\r\nline2\rline3\r\n\r\nend")

		// Enabled one-shot
		const normalized = parse(raw, { normalizeLineEndings: true })
		assert.equal(normalized.firstChild.attributes.a, "1\n2\n3")
		assert.equal(normalized.firstChild.firstChild.value, "line1\nline2\nline3\n\nend")
		assert.equal(normalized.firstChild.children[1].value, "c\nd")

		// Enabled streaming across 1-char boundaries (splits every \r\n boundary)
		const sp = new StreamParser({ normalizeLineEndings: true })
		for (let i = 0; i < raw.length; i++) sp.write(raw[i])
		const streamed = sp.end()
		assert.equal(streamed.firstChild.attributes.a, "1\n2\n3")
		assert.equal(streamed.firstChild.firstChild.value, "line1\nline2\nline3\n\nend")
		assert.equal(streamed.firstChild.children[1].value, "c\nd")
	})

	it("resists onError O(N^2) line/col bombs in both DOM and SAX modes", () => {
		const domCloseErrs = []
		const t0 = performance.now()
		parse("</div>".repeat(15000), { onError(e) { domCloseErrs.push(e) } })
		const domCloseMs = performance.now() - t0
		assert.equal(domCloseErrs.length, 15000)
		assert.equal(domCloseErrs[14999].line, 1)
		assert.equal(domCloseErrs[14999].column, 14999 * 6 + 1)
		assert.ok(domCloseMs < 600, `DOM close-tag onError bomb took ${domCloseMs.toFixed(1)}ms`)

		const tokLtErrs = []
		const t1 = performance.now()
		parse("<".repeat(15000), { onError(e) { tokLtErrs.push(e) } })
		const tokLtMs = performance.now() - t1
		assert.equal(tokLtErrs.length, 15000)
		assert.equal(tokLtErrs[0].line, 1)
		assert.ok(tokLtMs < 600, `Tokenizer lt onError bomb took ${tokLtMs.toFixed(1)}ms`)

		const saxErrs = []
		const t2 = performance.now()
		parseEvents("</div>".repeat(15000), { onError(e) { saxErrs.push(e) } })
		const saxMs = performance.now() - t2
		assert.equal(saxErrs.length, 15000)
		assert.ok(saxMs < 600, `SAX close-tag onError bomb took ${saxMs.toFixed(1)}ms`)
	})

	it("does not emit false EOF raw-text errors for strict/onError fragment context", () => {
		const domErrs = []
		const doc = parse("const x = a < b;", {
			htmlMode: true,
			context: "script",
			strict: true,
			onError(e) {
				domErrs.push(e)
			}
		})
		assert.equal(domErrs.length, 0)
		assert.equal(doc.firstChild.value, "const x = a < b;")

		const saxErrs = []
		let saxText = ""
		parseEvents(
			"<b>a &amp; b</b>",
			{
				onText(v) {
					saxText += v
				},
				onError(e) {
					saxErrs.push(e)
				}
			},
			{ htmlMode: true, decodeEntities: true, context: "textarea", strict: true }
		)
		assert.equal(saxErrs.length, 0)
		assert.equal(saxText, "<b>a & b</b>")

		const sp = new StreamParser({ htmlMode: true, context: "script", strict: true })
		sp.write("const a = 1 < ")
		sp.write("2;")
		assert.equal(sp.end().firstChild.value, "const a = 1 < 2;")

		// Actual unclosed <script> / <style> inside a normal document or element context still throws in strict mode
		assert.throws(() => parse("<script>const x = 1;", { htmlMode: true, strict: true }), UnexpectedTokenError)
		assert.throws(() => parse("<style>body{}", { htmlMode: true, context: "div", strict: true }), UnexpectedTokenError)

		// Exiting script context via </script> then entering <style> resets rawTextFromContext
		const resetErrs = []
		parse("ok</script><style>body{}", {
			htmlMode: true,
			context: "script",
			onError(e) {
				resetErrs.push(e)
			}
		})
		assert.ok(resetErrs.some(e => e instanceof UnexpectedTokenError && e.message.includes("<style>")))
	})

	it("strips at most one leading BOM and prevents mid-stream BOM sniffing after string chunks", () => {
		const dblStr = parse("\uFEFF\uFEFF<a/>", { stripBOM: true })
		assert.equal(dblStr.firstChild.type, Text)
		assert.equal(dblStr.firstChild.value, "\uFEFF")
		assert.equal(dblStr.children[1].name, "a")

		const dblBuf = Buffer.from([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, 0x3c, 0x61, 0x2f, 0x3e])
		const dblBufDoc = parse(dblBuf, { stripBOM: true })
		assert.equal(dblBufDoc.firstChild.type, Text)
		assert.equal(dblBufDoc.firstChild.value, "\uFEFF")
		assert.equal(dblBufDoc.children[1].name, "a")

		const spDbl = new StreamParser({ stripBOM: true })
		spDbl.write(dblBuf.subarray(0, 4))
		spDbl.write(dblBuf.subarray(4))
		const spDblDoc = spDbl.end()
		assert.equal(spDblDoc.firstChild.type, Text)
		assert.equal(spDblDoc.firstChild.value, "\uFEFF")

		// Mixed string + Buffer chunks must NOT sniff a BOM mid-stream
		const spMixed = new StreamParser()
		spMixed.write("<p>")
		spMixed.write(Buffer.from([0xef, 0xbb, 0xbf, 0x61]))
		spMixed.write("</p>")
		const mixedDoc = spMixed.end()
		assert.equal(mixedDoc.firstChild.firstChild.value, "\uFEFFa")

		// Empty leading string chunk does not disable initial BOM detection on subsequent binary chunk
		const spEmptyFirst = new StreamParser()
		spEmptyFirst.write("")
		spEmptyFirst.write(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<div>ok</div>", "utf16le")]))
		assert.equal(spEmptyFirst.end().firstChild.firstChild.value, "ok")
	})

	it("reports accurate global line/column across StreamParser chunks without trackLocations", () => {
		const domErrs = []
		const sp = new StreamParser({ onError(e) { domErrs.push(e) } })
		sp.write("<a>\n  <b>\n")
		sp.write("  </a>")
		sp.end()
		assert.ok(domErrs.some(e => e.line === 3 && e.column === 3 && e.message.includes("Expected closing tag")))

		assert.throws(() => {
			const strictSp = new StreamParser({ strict: true })
			strictSp.write("<a>\nline2\n")
			strictSp.write("   </div>")
			strictSp.end()
		}, err => err instanceof UnmatchedClosingTag && err.line === 3 && err.column === 4)

		const saxErrs = []
		const spSax = new StreamParser({ events: { onError(e) { saxErrs.push(e) } } })
		spSax.write("<p>\n")
		spSax.write("  <")
		spSax.write("/span>")
		spSax.end()
		assert.ok(saxErrs.some(e => e.line === 2 && e.column === 3))
	})

	it("supports 2-argument tokenize() and TOKEN constant export, and resists prototype context names", () => {
		const toks = []
		tokenize("<div>hi</div>", tok => toks.push({ type: tok.type, name: tok.name, value: tok.value }))
		assert.deepEqual(toks, [
			{ type: TOKEN.OPEN_TAG, name: "div", value: undefined },
			{ type: TOKEN.TEXT, name: undefined, value: "hi" },
			{ type: TOKEN.CLOSE_TAG, name: "div", value: undefined }
		])

		for (const protoCtx of ["constructor", "__proto__", "toString"]) {
			const d = parse(`<span>${protoCtx}</span>`, {
				htmlMode: true,
				normalizeForeignNames: true,
				context: protoCtx
			})
			assert.equal(d.firstChild.name, "span")
			assert.equal(({}).polluted, undefined)

			const saxNames = []
			parseEvents(
				`<span>${protoCtx}</span>`,
				{ onOpenTag(name) { saxNames.push(name) } },
				{ htmlMode: true, normalizeForeignNames: true, context: protoCtx }
			)
			assert.deepEqual(saxNames, ["span"])
		}
	})
})
