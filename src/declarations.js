import {
	AttListDeclaration,
	DoctypeDeclaration,
	ElementDeclaration,
	EntityDeclaration,
	XmlDeclaration
} from "virty"
import { UnexpectedTokenError } from "./utils/errors.js"
import { isSyntaxWhitespace } from "./utils/isWhitespace.js"

const VALID_ATTLIST_TYPES = new Set([
	"cdata",
	"id",
	"idref",
	"idrefs",
	"nmtoken",
	"nmtokens",
	"entity",
	"entities"
])

function skipWs(str, pos) {
	while (pos < str.length && isSyntaxWhitespace(str[pos])) pos++
	return pos
}

function reportDeclError(strict, onError, char, offset, message) {
	if (!strict && onError === null) return
	const err = new UnexpectedTokenError(char, offset, message)
	if (onError !== null) onError(err)
	if (strict) throw err
}

function readQuoted(str, pos, startOffset, strict, onError = null) {
	const quote = str[pos]
	pos++
	const start = pos
	while (pos < str.length && str[pos] !== quote) pos++
	if (pos >= str.length) {
		reportDeclError(strict, onError, quote, startOffset + start, "Unterminated quoted string in declaration")
		return { value: str.slice(start), nextPos: pos }
	}
	return { value: str.slice(start, pos), nextPos: pos + 1 }
}

/**
 * Parses an XML declaration body (everything after `<?xml` and before `?>`).
 *
 * @param {string} raw
 * @param {object} [opts]
 * @param {boolean} [opts.strict]
 * @param {number} [opts.startIndex]
 * @param {(err: Error) => void} [opts.onError]
 * @returns {XmlDeclaration}
 */
export function parseXmlDeclaration(raw, opts = {}) {
	const strict = Boolean(opts.strict)
	const onError = typeof opts.onError === "function" ? opts.onError : null
	const startOffset = (opts.startIndex ?? 0) + 1
	const decl = new XmlDeclaration()
	let pos = 0

	while (pos < raw.length) {
		pos = skipWs(raw, pos)
		if (pos >= raw.length) break

		const nameStart = pos
		while (pos < raw.length && !isSyntaxWhitespace(raw[pos]) && raw[pos] !== "=") pos++
		const attrName = raw.slice(nameStart, pos)

		if (!attrName) {
			reportDeclError(strict, onError, raw[pos], startOffset + pos, "Invalid XML declaration attribute")
			pos++
			continue
		}

		pos = skipWs(raw, pos)
		if (raw[pos] !== "=") {
			reportDeclError(
				strict,
				onError,
				raw[pos] ?? "EOF",
				startOffset + pos,
				`Expected '=' after '${attrName}' in XML declaration`
			)
			continue
		}

		pos++ // consume '='
		pos = skipWs(raw, pos)

		let attrVal = ""
		if (raw[pos] === `"` || raw[pos] === `'`) {
			const res = readQuoted(raw, pos, startOffset, strict, onError)
			attrVal = res.value
			pos = res.nextPos
		} else {
			reportDeclError(
				strict,
				onError,
				raw[pos] ?? "EOF",
				startOffset + pos,
				`Expected quoted value for '${attrName}' in XML declaration`
			)
			const valStart = pos
			while (pos < raw.length && !isSyntaxWhitespace(raw[pos])) pos++
			attrVal = raw.slice(valStart, pos)
		}

		const key = attrName.toLowerCase()
		if (key === "version" && attrVal.trim().length > 0) {
			decl.setVersion(attrVal)
		} else if (key === "encoding" && attrVal.trim().length > 0) {
			decl.setEncoding(attrVal)
		} else if (key === "standalone") {
			const lower = attrVal.trim().toLowerCase()
			if (lower === "yes") {
				decl.setIsStandalone(true)
			} else if (lower === "no") {
				decl.setIsStandalone(false)
			} else {
				reportDeclError(
					strict,
					onError,
					attrVal,
					startOffset + pos,
					`Invalid standalone value '${attrVal}' in XML declaration`
				)
			}
		} else {
			reportDeclError(
				strict,
				onError,
				attrName,
				startOffset + nameStart,
				`Unexpected pseudo-attribute '${attrName}' in XML declaration`
			)
		}
	}

	return decl
}

function tokenizeDoctypeHeader(str, startOffset, strict, onError = null) {
	const tokens = []
	let subset = null
	let pos = 0

	while (pos < str.length) {
		pos = skipWs(str, pos)
		if (pos >= str.length) break

		const ch = str[pos]
		if (ch === "[") {
			// Scan matching ']' respecting quotes and nested comments/tags
			let depth = 1
			const subStart = pos + 1
			pos++
			while (pos < str.length && depth > 0) {
				const c = str[pos]
				if (c === `"` || c === `'`) {
					const quote = c
					pos++
					while (pos < str.length && str[pos] !== quote) pos++
					if (pos < str.length) pos++
					continue
				}
				if (str.startsWith("<!--", pos)) {
					const endComment = str.indexOf("-->", pos + 4)
					if (endComment !== -1) {
						pos = endComment + 3
						continue
					}
				}
				if (c === "[") depth++
				else if (c === "]") depth--
				pos++
			}
			if (depth > 0) {
				reportDeclError(strict, onError, "[", startOffset + subStart - 1, "Unterminated DOCTYPE internal subset")
			}
			subset = depth === 0 ? str.slice(subStart, pos - 1) : str.slice(subStart)
			continue
		}

		if (ch === `"` || ch === `'`) {
			const res = readQuoted(str, pos, startOffset, strict, onError)
			tokens.push({ type: "quoted", value: res.value, pos })
			pos = res.nextPos
			continue
		}

		const start = pos
		while (pos < str.length && !isSyntaxWhitespace(str[pos]) && str[pos] !== "[" && str[pos] !== `"` && str[pos] !== `'`) {
			pos++
		}
		tokens.push({ type: "word", value: str.slice(start, pos), pos: start })
	}

	return { tokens, subset }
}

function readSubsetDeclSlice(subset, pos) {
	// Starting right after '<' (e.g. '<!ELEMENT ...>')
	const start = pos
	while (pos < subset.length) {
		const c = subset[pos]
		if (c === `"` || c === `'`) {
			const q = c
			pos++
			while (pos < subset.length && subset[pos] !== q) pos++
			if (pos < subset.length) pos++
			continue
		}
		if (c === ">") {
			return { body: subset.slice(start, pos), nextPos: pos + 1 }
		}
		pos++
	}
	return { body: subset.slice(start), nextPos: pos }
}

function readWord(str, pos) {
	pos = skipWs(str, pos)
	const start = pos
	while (pos < str.length && !isSyntaxWhitespace(str[pos]) && str[pos] !== "(" && str[pos] !== ")") {
		pos++
	}
	return { value: str.slice(start, pos), pos: start, nextPos: pos }
}

function readParenGroup(str, pos) {
	const start = pos + 1
	let depth = 1
	pos++
	while (pos < str.length && depth > 0) {
		if (str[pos] === "(") depth++
		else if (str[pos] === ")") depth--
		pos++
	}
	const inner = depth === 0 ? str.slice(start, pos - 1) : str.slice(start)
	return { inner, nextPos: pos }
}

function parseElementSubsetDecl(body, startOffset, strict, onError = null) {
	// body starts after "<!ELEMENT"
	const nameToken = readWord(body, 0)
	if (!nameToken.value || !nameToken.value.trim().length) {
		reportDeclError(strict, onError, "!", startOffset, "Missing element name in <!ELEMENT>")
		return null
	}
	const rules = body.slice(nameToken.nextPos).trim()
	if (!rules) {
		reportDeclError(strict, onError, "!", startOffset, "Missing rules in <!ELEMENT>")
		return null
	}
	return new ElementDeclaration({ name: nameToken.value, rules })
}

function parseAttListSubsetDecl(body, startOffset, strict, onError = null) {
	// body starts after "<!ATTLIST"
	const elToken = readWord(body, 0)
	if (!elToken.value || !elToken.value.trim().length) {
		reportDeclError(strict, onError, "!", startOffset, "Missing element name in <!ATTLIST>")
		return null
	}

	const attributes = []
	let pos = elToken.nextPos

	while (pos < body.length) {
		pos = skipWs(body, pos)
		if (pos >= body.length) break

		const attrNameTok = readWord(body, pos)
		if (!attrNameTok.value) break
		pos = attrNameTok.nextPos
		if (!attrNameTok.value.trim().length) {
			reportDeclError(strict, onError, "!", startOffset + attrNameTok.pos, "Empty attribute name in <!ATTLIST>")
			continue
		}

		pos = skipWs(body, pos)
		if (pos >= body.length) break

		let attrType
		let isNotationType = false

		if (body[pos] === "(") {
			const group = readParenGroup(body, pos)
			pos = group.nextPos
			attrType = group.inner
				.split("|")
				.map(s => s.trim())
				.filter(Boolean)
		} else {
			const typeTok = readWord(body, pos)
			pos = typeTok.nextPos
			const lowerType = typeTok.value.toLowerCase()

			if (lowerType === "notation") {
				pos = skipWs(body, pos)
				if (body[pos] === "(") {
					const group = readParenGroup(body, pos)
					pos = group.nextPos
					isNotationType = true
					attrType = group.inner
						.split("|")
						.map(s => s.trim())
						.filter(Boolean)
				} else {
					reportDeclError(strict, onError, "(", startOffset + pos, "Expected '(' after NOTATION")
					break
				}
			} else if (VALID_ATTLIST_TYPES.has(lowerType)) {
				attrType = lowerType
			} else {
				reportDeclError(
					strict,
					onError,
					typeTok.value,
					startOffset + typeTok.pos,
					`Unsupported ATTLIST type '${typeTok.value}'`
				)
				break
			}
		}

		if (Array.isArray(attrType) && attrType.length === 0) {
			reportDeclError(strict, onError, ")", startOffset + pos, "Empty ATTLIST enumeration")
			break
		}

		pos = skipWs(body, pos)
		let defaultType
		let defaultValue

		if (pos < body.length) {
			if (body[pos] === `"` || body[pos] === `'`) {
				const q = readQuoted(body, pos, startOffset, strict, onError)
				pos = q.nextPos
				defaultType = "default"
				defaultValue = q.value
			} else {
				const defTok = readWord(body, pos)
				const upperDef = defTok.value.toUpperCase()
				if (upperDef === "#REQUIRED") {
					defaultType = "required"
					pos = defTok.nextPos
				} else if (upperDef === "#IMPLIED") {
					defaultType = "optional"
					pos = defTok.nextPos
				} else if (upperDef === "#FIXED") {
					pos = skipWs(body, defTok.nextPos)
					if (body[pos] === `"` || body[pos] === `'`) {
						const q = readQuoted(body, pos, startOffset, strict, onError)
						pos = q.nextPos
						defaultType = "fixed"
						defaultValue = q.value
					} else {
						reportDeclError(
							strict,
							onError,
							body[pos] ?? "EOF",
							startOffset + pos,
							"Expected quoted value after #FIXED"
						)
						const valTok = readWord(body, pos)
						pos = valTok.nextPos
						defaultType = "fixed"
						defaultValue = valTok.value
					}
				} else {
					reportDeclError(
						strict,
						onError,
						defTok.value,
						startOffset + defTok.pos,
						`Invalid ATTLIST default '${defTok.value}'`
					)
					pos = defTok.nextPos
				}
			}
		}

		const attrDef = {
			name: attrNameTok.value,
			type: attrType,
			isNotationType
		}
		if (defaultType !== undefined) attrDef.defaultType = defaultType
		if (defaultValue !== undefined) attrDef.defaultValue = defaultValue
		attributes.push(attrDef)
	}

	if (!attributes.length) return null
	return new AttListDeclaration({ element: elToken.value, attributes })
}

function parseEntitySubsetDecl(body, startOffset, strict, onError = null) {
	// body starts after "<!ENTITY"
	let pos = skipWs(body, 0)
	let isParameterEntityDeclaration = false
	if (body[pos] === "%") {
		isParameterEntityDeclaration = true
		pos++
	}

	const nameTok = readWord(body, pos)
	if (!nameTok.value || !nameTok.value.trim().length) {
		reportDeclError(strict, onError, "!", startOffset, "Missing name in <!ENTITY>")
		return null
	}
	pos = skipWs(body, nameTok.nextPos)

	const init = {
		name: nameTok.value,
		isParameterEntityDeclaration
	}

	if (body[pos] === `"` || body[pos] === `'`) {
		const q = readQuoted(body, pos, startOffset, strict, onError)
		init.value = q.value
		pos = q.nextPos
	} else {
		const kwTok = readWord(body, pos)
		const kwUpper = kwTok.value.toUpperCase()
		pos = skipWs(body, kwTok.nextPos)

		if (kwUpper === "PUBLIC") {
			if (body[pos] === `"` || body[pos] === `'`) {
				const pub = readQuoted(body, pos, startOffset, strict, onError)
				init.publicID = pub.value
				pos = skipWs(body, pub.nextPos)
			}
			if (body[pos] === `"` || body[pos] === `'`) {
				const sys = readQuoted(body, pos, startOffset, strict, onError)
				init.systemURI = sys.value
				pos = skipWs(body, sys.nextPos)
			}
		} else if (kwUpper === "SYSTEM") {
			if (body[pos] === `"` || body[pos] === `'`) {
				const sys = readQuoted(body, pos, startOffset, strict, onError)
				init.systemURI = sys.value
				pos = skipWs(body, sys.nextPos)
			}
		} else {
			reportDeclError(strict, onError, kwTok.value || "EOF", startOffset + pos, "Invalid <!ENTITY> declaration")
			return null
		}

		pos = skipWs(body, pos)
		if (pos < body.length) {
			const maybeNdata = readWord(body, pos)
			if (maybeNdata.value.toUpperCase() === "NDATA") {
				const ndataName = readWord(body, maybeNdata.nextPos)
				if (ndataName.value && ndataName.value.trim().length > 0) init.ndata = ndataName.value
			}
		}
	}

	const entity = new EntityDeclaration(init)
	if (typeof init.value === "string" && init.value === "") entity.setValue("")
	return entity
}

function parseInternalSubset(subset, startOffset, strict, onError = null) {
	const rules = []
	let pos = 0

	while (pos < subset.length) {
		pos = skipWs(subset, pos)
		if (pos >= subset.length) break

		if (subset.startsWith("<!--", pos)) {
			const endComment = subset.indexOf("-->", pos + 4)
			if (endComment === -1) {
				reportDeclError(strict, onError, "<!--", startOffset + pos, "Unterminated comment in DOCTYPE")
				break
			}
			pos = endComment + 3
			continue
		}

		if (subset.startsWith("<?", pos)) {
			const endPi = subset.indexOf("?>", pos + 2)
			if (endPi === -1) {
				reportDeclError(strict, onError, "<?", startOffset + pos, "Unterminated PI in DOCTYPE")
				break
			}
			pos = endPi + 2
			continue
		}

		if (subset[pos] === "%") {
			// Parameter entity reference like %ent;
			const semi = subset.indexOf(";", pos + 1)
			if (semi !== -1) {
				pos = semi + 1
				continue
			}
		}

		if (subset[pos] === "<") {
			const slice = readSubsetDeclSlice(subset, pos)
			pos = slice.nextPos
			const body = slice.body

			if (/^<!ELEMENT(?:\s|$)/i.test(body)) {
				const elDecl = parseElementSubsetDecl(body.slice(9), startOffset, strict, onError)
				if (elDecl) rules.push(elDecl)
			} else if (/^<!ATTLIST(?:\s|$)/i.test(body)) {
				const attDecl = parseAttListSubsetDecl(body.slice(9), startOffset, strict, onError)
				if (attDecl) rules.push(attDecl)
			} else if (/^<!ENTITY(?:\s|$)/i.test(body)) {
				const entDecl = parseEntitySubsetDecl(body.slice(8), startOffset, strict, onError)
				if (entDecl) rules.push(entDecl)
			} else {
				reportDeclError(strict, onError, body, startOffset + pos, "Unsupported declaration in DOCTYPE subset")
			}
			continue
		}

		reportDeclError(strict, onError, subset[pos], startOffset + pos, "Unexpected token in DOCTYPE internal subset")
		pos++
	}

	return rules
}

/**
 * Parses a DOCTYPE declaration body (everything after `<!DOCTYPE` and before `>`).
 *
 * @param {string} raw
 * @param {object} [opts]
 * @param {boolean} [opts.strict]
 * @param {number} [opts.startIndex]
 * @param {(err: Error) => void} [opts.onError]
 * @returns {DoctypeDeclaration}
 */
export function parseDoctypeDeclaration(raw, opts = {}) {
	const strict = Boolean(opts.strict)
	const onError = typeof opts.onError === "function" ? opts.onError : null
	const startOffset = (opts.startIndex ?? 0) + 1
	const decl = new DoctypeDeclaration()

	const { tokens, subset } = tokenizeDoctypeHeader(raw, startOffset, strict, onError)
	let idx = 0

	if (idx < tokens.length && tokens[idx].type === "word") {
		const upper = tokens[idx].value.toUpperCase()
		if (upper !== "PUBLIC" && upper !== "SYSTEM") {
			const trimmed = tokens[idx].value.trim()
			if (trimmed.length > 0) decl.setElement(trimmed)
			idx++
		}
	}

	if (idx < tokens.length && tokens[idx].type === "word") {
		const kw = tokens[idx].value.toUpperCase()
		if (kw === "PUBLIC") {
			idx++
			if (idx < tokens.length) {
				decl.setFormalPublicIdentifier(tokens[idx].value)
				idx++
			} else {
				reportDeclError(strict, onError, "PUBLIC", startOffset, "Missing public identifier in DOCTYPE")
			}
			if (idx < tokens.length) {
				decl.setSystemIdentifier(tokens[idx].value)
				idx++
			}
		} else if (kw === "SYSTEM") {
			idx++
			if (idx < tokens.length) {
				decl.setSystemIdentifier(tokens[idx].value)
				idx++
			} else {
				reportDeclError(strict, onError, "SYSTEM", startOffset, "Missing system identifier in DOCTYPE")
			}
		} else {
			reportDeclError(strict, onError, tokens[idx].value, startOffset + tokens[idx].pos, "Unexpected keyword in DOCTYPE")
		}
	}

	if (idx < tokens.length) {
		reportDeclError(
			strict,
			onError,
			tokens[idx].value,
			startOffset + tokens[idx].pos,
			"Unexpected trailing token in DOCTYPE"
		)
	}

	if (subset !== null) {
		const rules = parseInternalSubset(subset, startOffset, strict, onError)
		if (rules.length > 0) {
			decl.setInternalSubset(rules)
		}
	}

	return decl
}
