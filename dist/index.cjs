'use strict';

Object.defineProperty(exports, '__esModule', { value: true });

var virty = require('virty');
var node_stream = require('node:stream');

const TOKEN = Object.freeze({
	TEXT: "TEXT",
	OPEN_TAG: "OPEN_TAG",
	CLOSE_TAG: "CLOSE_TAG",
	COMMENT: "COMMENT",
	CDATA: "CDATA",
	XML_DECLARATION: "XML_DECLARATION",
	PROCESSING_INSTRUCTION: "PROCESSING_INSTRUCTION",
	DOCTYPE: "DOCTYPE"
});

const STATE = Object.freeze({
	DATA: "DATA",
	TAG_OPEN: "TAG_OPEN",
	TAG_NAME: "TAG_NAME",
	BEFORE_ATTR_NAME: "BEFORE_ATTR_NAME",
	ATTR_NAME: "ATTR_NAME",
	AFTER_ATTR_NAME: "AFTER_ATTR_NAME",
	BEFORE_ATTR_VAL: "BEFORE_ATTR_VAL",
	ATTR_VAL_DOUBLE: "ATTR_VAL_DOUBLE",
	ATTR_VAL_SINGLE: "ATTR_VAL_SINGLE",
	ATTR_VAL_UNQUOTED: "ATTR_VAL_UNQUOTED",
	SELF_CLOSING_START: "SELF_CLOSING_START",
	CLOSE_TAG_NAME: "CLOSE_TAG_NAME",
	RAW_TEXT: "RAW_TEXT",
	COMMENT: "COMMENT",
	CDATA: "CDATA",
	DOCTYPE: "DOCTYPE",
	PI: "PI"
});

const HTML_VOID_ELEMENTS = Object.freeze([
	"area",
	"base",
	"br",
	"col",
	"command",
	"embed",
	"hr",
	"img",
	"input",
	"keygen",
	"link",
	"meta",
	"param",
	"source",
	"track",
	"wbr"
]);

const HTML_RAW_TEXT_ELEMENTS = Object.freeze(["script", "style", "title", "textarea"]);

const HTML_FOREIGN_ELEMENTS = Object.freeze(["svg", "math"]);

const HTML_FOREIGN_INTEGRATION_POINTS = Object.freeze([
	"foreignObject",
	"annotation-xml",
	"desc",
	"title"
]);

const HTML_IMPLICIT_CLOSE_MAP = Object.freeze({
	p: {
		triggers: [
			"address",
			"article",
			"aside",
			"blockquote",
			"details",
			"div",
			"dl",
			"fieldset",
			"figcaption",
			"figure",
			"footer",
			"form",
			"h1",
			"h2",
			"h3",
			"h4",
			"h5",
			"h6",
			"header",
			"hgroup",
			"hr",
			"main",
			"menu",
			"nav",
			"ol",
			"p",
			"pre",
			"search",
			"section",
			"table",
			"ul"
		],
		barriers: ["template", "html", "body", "td", "th", "caption", "svg", "math"]
	},
	li: {
		triggers: ["li"],
		barriers: ["ul", "ol", "menu", "template"]
	},
	dt: {
		triggers: ["dt", "dd"],
		barriers: ["dl", "template"]
	},
	dd: {
		triggers: ["dt", "dd"],
		barriers: ["dl", "template"]
	},
	option: {
		triggers: ["option", "optgroup"],
		barriers: ["select", "datalist", "template"]
	},
	optgroup: {
		triggers: ["optgroup"],
		barriers: ["select", "template"]
	},
	thead: {
		triggers: ["tbody", "tfoot"],
		barriers: ["table", "template"]
	},
	tbody: {
		triggers: ["tbody", "tfoot"],
		barriers: ["table", "template"]
	},
	tfoot: {
		triggers: ["tbody", "thead", "tfoot"],
		barriers: ["table", "template"]
	},
	tr: {
		triggers: ["tr", "tbody", "tfoot", "thead"],
		barriers: ["table", "template"]
	},
	td: {
		triggers: ["td", "th", "tr", "tbody", "tfoot", "thead"],
		barriers: ["table", "template"]
	},
	th: {
		triggers: ["td", "th", "tr", "tbody", "tfoot", "thead"],
		barriers: ["table", "template"]
	},
	caption: {
		triggers: ["colgroup", "thead", "tbody", "tfoot", "tr", "td", "th"],
		barriers: ["table", "template"]
	},
	colgroup: {
		triggers: ["thead", "tbody", "tfoot", "tr", "td", "th", "caption"],
		barriers: ["table", "template"]
	},
	rt: {
		triggers: ["rt", "rp"],
		barriers: ["ruby", "template"]
	},
	rp: {
		triggers: ["rt", "rp"],
		barriers: ["ruby", "template"]
	},
	head: {
		triggers: ["body"],
		barriers: ["html"]
	}
});

class UnexpectedTokenError extends Error {
	constructor(char, charNumber, message, meta) {
		const location =
			meta && typeof meta.line === "number" && typeof meta.column === "number"
				? ` (line ${meta.line}, column ${meta.column})`
				: "";
		super(
			`Unexpected token '${char}' at character ${charNumber}${location}${
				typeof message === "string" && message.length ? ` - ${message}` : ""
			}`
		);
		this.name = "UnexpectedTokenError";
		this.char = char;
		this.charNumber = charNumber;
		if (meta && typeof meta.line === "number") this.line = meta.line;
		if (meta && typeof meta.column === "number") this.column = meta.column;

		Error.captureStackTrace(this, UnexpectedTokenError);
	}
}

class UnmatchedClosingTag extends Error {
	constructor(charNumber, message, meta) {
		const location =
			meta && typeof meta.line === "number" && typeof meta.column === "number"
				? ` (line ${meta.line}, column ${meta.column})`
				: "";
		super(
			`A tag that was never opened is attempting to close at character ${charNumber}${location}${
				typeof message === "string" && message.length ? ` - ${message}` : ""
			}`
		);
		this.name = "UnmatchedClosingTag";
		this.charNumber = charNumber;
		if (meta && typeof meta.line === "number") this.line = meta.line;
		if (meta && typeof meta.column === "number") this.column = meta.column;

		Error.captureStackTrace(this, UnmatchedClosingTag);
	}
}

// Whitespace characters
const CHARACTER_TABULATION = "\u0009";
const LINE_FEED = "\u000A";
const LINE_TABULATION = "\u000B";
const FORM_FEED = "\u000C";
const CARRIAGE_RETURN = "\u000D";
const SPACE = "\u0020";
const NEXT_LINE = "\u0085";
const NO_BREAK_SPACE = "\u00A0";
const OGHAM_SPACE_MARK = "\u1680";
const EN_QUAD = "\u2000";
const EM_QUAD = "\u2001";
const EN_SPACE = "\u2002";
const EM_SPACE = "\u2003";
const THREE_PER_EM_SPACE = "\u2004";
const FOUR_PER_EM_SPACE = "\u2005";
const SIX_PER_EM_SPACE = "\u2006";
const FIGURE_SPACE = "\u2007";
const PUNCTUATION_SPACE = "\u2008";
const THIN_SPACE = "\u2009";
const HAIR_SPACE = "\u200A";
const LINE_SEPARATOR = "\u2028";
const PARAGRAPH_SEPARATOR = "\u2029";
const NARROW_NO_BREAK_SPACE = "\u202F";
const MEDIUM_MATHEMATICAL_SPACE = "\u205F";
const IDEOGRAPHIC_SPACE = "\u3000";
const MONGOLIAN_VOWEL_SEPARATOR = "\u180E";
const ZERO_WIDTH_SPACE = "\u200B";
const ZERO_WIDTH_NON_JOINER = "\u200C";
const ZERO_WIDTH_JOINER = "\u200D";
const WORD_JOINER = "\u2060";
const ZERO_WIDTH_NON_BREAKING_SPACE = "\uFEFF";

// Whitespace symbolic images
const MIDDLE_DOT = "\u00B7";
const DOWNWARDS_TWO_HEADED_ARROW = "\u21A1";
const IDENTICAL_TO = "\u2261";
const SHOULDERED_OPEN_BOX = "\u237D";
const RETURN_SYMBOL = "\u23CE";
const SYMBOL_FOR_HORIZONTAL_TABULATION = "\u2409";
const SYMBOL_FOR_LINE_FEED = "\u240A";
const SYMBOL_FOR_VERTICAL_TABULATION = "\u240B";
const SYMBOL_FOR_FORM_FEED = "\u240C";
const SYMBOL_FOR_CARRIAGE_RETURN = "\u240D";
const SYMBOL_FOR_SPACE = "\u2420";
const BLANK_SYMBOL = "\u2422";
const OPEN_BOX = "\u2423";
const SYMBOL_FOR_NEWLINE = "\u2424";
const WHITE_UP_POINTING_TRIANGLE = "\u25B3";
const LOGICAL_OR_WITH_MIDDLE_STEM = "\u2A5B";
const SMALLER_THAN = "\u2AAA";
const LARGER_THAN = "\u2AAB";
const IDEOGRAPHIC_TELEGRAPH_LINE_FEED_SEPARATOR_SYMBOL = "\u3037";

/**
 * Checks if the given character is ASCII markup syntax whitespace
 * (tab, line feed, vertical tab, form feed, carriage return, or space).
 * Keeps Unicode formatting/zero-width characters like ZWJ or NBSP intact in markup.
 *
 * @param {unknown} char The character to evaluate
 * @returns {boolean}
 */
function isSyntaxWhitespace(char) {
	return (
		char === SPACE ||
		char === CHARACTER_TABULATION ||
		char === LINE_FEED ||
		char === CARRIAGE_RETURN ||
		char === FORM_FEED ||
		char === LINE_TABULATION
	)
}

/**
 * Checks if the given character is a whitespace character. This function considers whitespace to be any character
 * outlined on https://en.wikipedia.org/wiki/Whitespace_character.
 *
 * @param {unknown} char The character to evaluate
 * @param {boolean} includeSymbols Include symbolic images representing whitespace
 * @returns {boolean}
 */
function isWhitespace(char, includeSymbols = false) {
	if (char === CHARACTER_TABULATION) return true
	if (char === LINE_FEED) return true
	if (char === LINE_TABULATION) return true
	if (char === FORM_FEED) return true
	if (char === CARRIAGE_RETURN) return true
	if (char === SPACE) return true
	if (char === NEXT_LINE) return true
	if (char === NO_BREAK_SPACE) return true
	if (char === OGHAM_SPACE_MARK) return true
	if (char === EN_QUAD) return true
	if (char === EM_QUAD) return true
	if (char === EN_SPACE) return true
	if (char === EM_SPACE) return true
	if (char === THREE_PER_EM_SPACE) return true
	if (char === FOUR_PER_EM_SPACE) return true
	if (char === SIX_PER_EM_SPACE) return true
	if (char === FIGURE_SPACE) return true
	if (char === PUNCTUATION_SPACE) return true
	if (char === THIN_SPACE) return true
	if (char === HAIR_SPACE) return true
	if (char === LINE_SEPARATOR) return true
	if (char === PARAGRAPH_SEPARATOR) return true
	if (char === NARROW_NO_BREAK_SPACE) return true
	if (char === MEDIUM_MATHEMATICAL_SPACE) return true
	if (char === IDEOGRAPHIC_SPACE) return true
	if (char === MONGOLIAN_VOWEL_SEPARATOR) return true
	if (char === ZERO_WIDTH_SPACE) return true
	if (char === ZERO_WIDTH_NON_JOINER) return true
	if (char === ZERO_WIDTH_JOINER) return true
	if (char === WORD_JOINER) return true
	if (char === ZERO_WIDTH_NON_BREAKING_SPACE) return true
	if (includeSymbols) {
		if (char === MIDDLE_DOT) return true
		if (char === DOWNWARDS_TWO_HEADED_ARROW) return true
		if (char === IDENTICAL_TO) return true
		if (char === SHOULDERED_OPEN_BOX) return true
		if (char === RETURN_SYMBOL) return true
		if (char === SYMBOL_FOR_HORIZONTAL_TABULATION) return true
		if (char === SYMBOL_FOR_LINE_FEED) return true
		if (char === SYMBOL_FOR_VERTICAL_TABULATION) return true
		if (char === SYMBOL_FOR_FORM_FEED) return true
		if (char === SYMBOL_FOR_CARRIAGE_RETURN) return true
		if (char === SYMBOL_FOR_SPACE) return true
		if (char === BLANK_SYMBOL) return true
		if (char === OPEN_BOX) return true
		if (char === SYMBOL_FOR_NEWLINE) return true
		if (char === WHITE_UP_POINTING_TRIANGLE) return true
		if (char === LOGICAL_OR_WITH_MIDDLE_STEM) return true
		if (char === SMALLER_THAN) return true
		if (char === LARGER_THAN) return true
		if (char === IDEOGRAPHIC_TELEGRAPH_LINE_FEED_SEPARATOR_SYMBOL) return true
	}

	return false
}

const VALID_ATTLIST_TYPES = new Set([
	"cdata",
	"id",
	"idref",
	"idrefs",
	"nmtoken",
	"nmtokens",
	"entity",
	"entities"
]);

function skipWs(str, pos) {
	while (pos < str.length && isSyntaxWhitespace(str[pos])) pos++;
	return pos
}

function reportDeclError(strict, onError, char, offset, message) {
	if (!strict && onError === null) return
	const err = new UnexpectedTokenError(char, offset, message);
	if (onError !== null) onError(err);
	if (strict) throw err
}

function readQuoted(str, pos, startOffset, strict, onError = null) {
	const quote = str[pos];
	pos++;
	const start = pos;
	while (pos < str.length && str[pos] !== quote) pos++;
	if (pos >= str.length) {
		reportDeclError(strict, onError, quote, startOffset + start, "Unterminated quoted string in declaration");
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
function parseXmlDeclaration(raw, opts = {}) {
	const strict = Boolean(opts.strict);
	const onError = typeof opts.onError === "function" ? opts.onError : null;
	const startOffset = (opts.startIndex ?? 0) + 1;
	const decl = new virty.XmlDeclaration();
	let pos = 0;

	while (pos < raw.length) {
		pos = skipWs(raw, pos);
		if (pos >= raw.length) break

		const nameStart = pos;
		while (pos < raw.length && !isSyntaxWhitespace(raw[pos]) && raw[pos] !== "=") pos++;
		const attrName = raw.slice(nameStart, pos);

		if (!attrName) {
			reportDeclError(strict, onError, raw[pos], startOffset + pos, "Invalid XML declaration attribute");
			pos++;
			continue
		}

		pos = skipWs(raw, pos);
		if (raw[pos] !== "=") {
			reportDeclError(
				strict,
				onError,
				raw[pos] ?? "EOF",
				startOffset + pos,
				`Expected '=' after '${attrName}' in XML declaration`
			);
			continue
		}

		pos++; // consume '='
		pos = skipWs(raw, pos);

		let attrVal = "";
		if (raw[pos] === `"` || raw[pos] === `'`) {
			const res = readQuoted(raw, pos, startOffset, strict, onError);
			attrVal = res.value;
			pos = res.nextPos;
		} else {
			reportDeclError(
				strict,
				onError,
				raw[pos] ?? "EOF",
				startOffset + pos,
				`Expected quoted value for '${attrName}' in XML declaration`
			);
			const valStart = pos;
			while (pos < raw.length && !isSyntaxWhitespace(raw[pos])) pos++;
			attrVal = raw.slice(valStart, pos);
		}

		const key = attrName.toLowerCase();
		if (key === "version" && attrVal.trim().length > 0) {
			decl.setVersion(attrVal);
		} else if (key === "encoding" && attrVal.trim().length > 0) {
			decl.setEncoding(attrVal);
		} else if (key === "standalone") {
			const lower = attrVal.trim().toLowerCase();
			if (lower === "yes") {
				decl.setIsStandalone(true);
			} else if (lower === "no") {
				decl.setIsStandalone(false);
			} else {
				reportDeclError(
					strict,
					onError,
					attrVal,
					startOffset + pos,
					`Invalid standalone value '${attrVal}' in XML declaration`
				);
			}
		} else {
			reportDeclError(
				strict,
				onError,
				attrName,
				startOffset + nameStart,
				`Unexpected pseudo-attribute '${attrName}' in XML declaration`
			);
		}
	}

	return decl
}

function tokenizeDoctypeHeader(str, startOffset, strict, onError = null) {
	const tokens = [];
	let subset = null;
	let pos = 0;

	while (pos < str.length) {
		pos = skipWs(str, pos);
		if (pos >= str.length) break

		const ch = str[pos];
		if (ch === "[") {
			// Scan matching ']' respecting quotes and nested comments/tags
			let depth = 1;
			const subStart = pos + 1;
			pos++;
			while (pos < str.length && depth > 0) {
				const c = str[pos];
				if (c === `"` || c === `'`) {
					const quote = c;
					pos++;
					while (pos < str.length && str[pos] !== quote) pos++;
					if (pos < str.length) pos++;
					continue
				}
				if (str.startsWith("<!--", pos)) {
					const endComment = str.indexOf("-->", pos + 4);
					if (endComment !== -1) {
						pos = endComment + 3;
						continue
					}
				}
				if (c === "[") depth++;
				else if (c === "]") depth--;
				pos++;
			}
			if (depth > 0) {
				reportDeclError(strict, onError, "[", startOffset + subStart - 1, "Unterminated DOCTYPE internal subset");
			}
			subset = depth === 0 ? str.slice(subStart, pos - 1) : str.slice(subStart);
			continue
		}

		if (ch === `"` || ch === `'`) {
			const res = readQuoted(str, pos, startOffset, strict, onError);
			tokens.push({ type: "quoted", value: res.value, pos });
			pos = res.nextPos;
			continue
		}

		const start = pos;
		while (pos < str.length && !isSyntaxWhitespace(str[pos]) && str[pos] !== "[" && str[pos] !== `"` && str[pos] !== `'`) {
			pos++;
		}
		tokens.push({ type: "word", value: str.slice(start, pos), pos: start });
	}

	return { tokens, subset }
}

function readSubsetDeclSlice(subset, pos) {
	// Starting right after '<' (e.g. '<!ELEMENT ...>')
	const start = pos;
	while (pos < subset.length) {
		const c = subset[pos];
		if (c === `"` || c === `'`) {
			const q = c;
			pos++;
			while (pos < subset.length && subset[pos] !== q) pos++;
			if (pos < subset.length) pos++;
			continue
		}
		if (c === ">") {
			return { body: subset.slice(start, pos), nextPos: pos + 1 }
		}
		pos++;
	}
	return { body: subset.slice(start), nextPos: pos }
}

function readWord(str, pos) {
	pos = skipWs(str, pos);
	const start = pos;
	while (pos < str.length && !isSyntaxWhitespace(str[pos]) && str[pos] !== "(" && str[pos] !== ")") {
		pos++;
	}
	return { value: str.slice(start, pos), pos: start, nextPos: pos }
}

function readParenGroup(str, pos) {
	const start = pos + 1;
	let depth = 1;
	pos++;
	while (pos < str.length && depth > 0) {
		if (str[pos] === "(") depth++;
		else if (str[pos] === ")") depth--;
		pos++;
	}
	const inner = depth === 0 ? str.slice(start, pos - 1) : str.slice(start);
	return { inner, nextPos: pos }
}

function parseElementSubsetDecl(body, startOffset, strict, onError = null) {
	// body starts after "<!ELEMENT"
	const nameToken = readWord(body, 0);
	if (!nameToken.value || !nameToken.value.trim().length) {
		reportDeclError(strict, onError, "!", startOffset, "Missing element name in <!ELEMENT>");
		return null
	}
	const rules = body.slice(nameToken.nextPos).trim();
	if (!rules) {
		reportDeclError(strict, onError, "!", startOffset, "Missing rules in <!ELEMENT>");
		return null
	}
	return new virty.ElementDeclaration({ name: nameToken.value, rules })
}

function parseAttListSubsetDecl(body, startOffset, strict, onError = null) {
	// body starts after "<!ATTLIST"
	const elToken = readWord(body, 0);
	if (!elToken.value || !elToken.value.trim().length) {
		reportDeclError(strict, onError, "!", startOffset, "Missing element name in <!ATTLIST>");
		return null
	}

	const attributes = [];
	let pos = elToken.nextPos;

	while (pos < body.length) {
		pos = skipWs(body, pos);
		if (pos >= body.length) break

		const attrNameTok = readWord(body, pos);
		if (!attrNameTok.value) break
		pos = attrNameTok.nextPos;
		if (!attrNameTok.value.trim().length) {
			reportDeclError(strict, onError, "!", startOffset + attrNameTok.pos, "Empty attribute name in <!ATTLIST>");
			continue
		}

		pos = skipWs(body, pos);
		if (pos >= body.length) break

		let attrType;
		let isNotationType = false;

		if (body[pos] === "(") {
			const group = readParenGroup(body, pos);
			pos = group.nextPos;
			attrType = group.inner
				.split("|")
				.map(s => s.trim())
				.filter(Boolean);
		} else {
			const typeTok = readWord(body, pos);
			pos = typeTok.nextPos;
			const lowerType = typeTok.value.toLowerCase();

			if (lowerType === "notation") {
				pos = skipWs(body, pos);
				if (body[pos] === "(") {
					const group = readParenGroup(body, pos);
					pos = group.nextPos;
					isNotationType = true;
					attrType = group.inner
						.split("|")
						.map(s => s.trim())
						.filter(Boolean);
				} else {
					reportDeclError(strict, onError, "(", startOffset + pos, "Expected '(' after NOTATION");
					break
				}
			} else if (VALID_ATTLIST_TYPES.has(lowerType)) {
				attrType = lowerType;
			} else {
				reportDeclError(
					strict,
					onError,
					typeTok.value,
					startOffset + typeTok.pos,
					`Unsupported ATTLIST type '${typeTok.value}'`
				);
				break
			}
		}

		if (Array.isArray(attrType) && attrType.length === 0) {
			reportDeclError(strict, onError, ")", startOffset + pos, "Empty ATTLIST enumeration");
			break
		}

		pos = skipWs(body, pos);
		let defaultType;
		let defaultValue;

		if (pos < body.length) {
			if (body[pos] === `"` || body[pos] === `'`) {
				const q = readQuoted(body, pos, startOffset, strict, onError);
				pos = q.nextPos;
				defaultType = "default";
				defaultValue = q.value;
			} else {
				const defTok = readWord(body, pos);
				const upperDef = defTok.value.toUpperCase();
				if (upperDef === "#REQUIRED") {
					defaultType = "required";
					pos = defTok.nextPos;
				} else if (upperDef === "#IMPLIED") {
					defaultType = "optional";
					pos = defTok.nextPos;
				} else if (upperDef === "#FIXED") {
					pos = skipWs(body, defTok.nextPos);
					if (body[pos] === `"` || body[pos] === `'`) {
						const q = readQuoted(body, pos, startOffset, strict, onError);
						pos = q.nextPos;
						defaultType = "fixed";
						defaultValue = q.value;
					} else {
						reportDeclError(
							strict,
							onError,
							body[pos] ?? "EOF",
							startOffset + pos,
							"Expected quoted value after #FIXED"
						);
						const valTok = readWord(body, pos);
						pos = valTok.nextPos;
						defaultType = "fixed";
						defaultValue = valTok.value;
					}
				} else {
					reportDeclError(
						strict,
						onError,
						defTok.value,
						startOffset + defTok.pos,
						`Invalid ATTLIST default '${defTok.value}'`
					);
					pos = defTok.nextPos;
				}
			}
		}

		const attrDef = {
			name: attrNameTok.value,
			type: attrType,
			isNotationType
		};
		if (defaultType !== undefined) attrDef.defaultType = defaultType;
		if (defaultValue !== undefined) attrDef.defaultValue = defaultValue;
		attributes.push(attrDef);
	}

	if (!attributes.length) return null
	return new virty.AttListDeclaration({ element: elToken.value, attributes })
}

function parseEntitySubsetDecl(body, startOffset, strict, onError = null) {
	// body starts after "<!ENTITY"
	let pos = skipWs(body, 0);
	let isParameterEntityDeclaration = false;
	if (body[pos] === "%") {
		isParameterEntityDeclaration = true;
		pos++;
	}

	const nameTok = readWord(body, pos);
	if (!nameTok.value || !nameTok.value.trim().length) {
		reportDeclError(strict, onError, "!", startOffset, "Missing name in <!ENTITY>");
		return null
	}
	pos = skipWs(body, nameTok.nextPos);

	const init = {
		name: nameTok.value,
		isParameterEntityDeclaration
	};

	if (body[pos] === `"` || body[pos] === `'`) {
		const q = readQuoted(body, pos, startOffset, strict, onError);
		init.value = q.value;
		pos = q.nextPos;
	} else {
		const kwTok = readWord(body, pos);
		const kwUpper = kwTok.value.toUpperCase();
		pos = skipWs(body, kwTok.nextPos);

		if (kwUpper === "PUBLIC") {
			if (body[pos] === `"` || body[pos] === `'`) {
				const pub = readQuoted(body, pos, startOffset, strict, onError);
				init.publicID = pub.value;
				pos = skipWs(body, pub.nextPos);
			}
			if (body[pos] === `"` || body[pos] === `'`) {
				const sys = readQuoted(body, pos, startOffset, strict, onError);
				init.systemURI = sys.value;
				pos = skipWs(body, sys.nextPos);
			}
		} else if (kwUpper === "SYSTEM") {
			if (body[pos] === `"` || body[pos] === `'`) {
				const sys = readQuoted(body, pos, startOffset, strict, onError);
				init.systemURI = sys.value;
				pos = skipWs(body, sys.nextPos);
			}
		} else {
			reportDeclError(strict, onError, kwTok.value || "EOF", startOffset + pos, "Invalid <!ENTITY> declaration");
			return null
		}

		pos = skipWs(body, pos);
		if (pos < body.length) {
			const maybeNdata = readWord(body, pos);
			if (maybeNdata.value.toUpperCase() === "NDATA") {
				const ndataName = readWord(body, maybeNdata.nextPos);
				if (ndataName.value && ndataName.value.trim().length > 0) init.ndata = ndataName.value;
			}
		}
	}

	const entity = new virty.EntityDeclaration(init);
	if (typeof init.value === "string" && init.value === "") entity.setValue("");
	return entity
}

function parseInternalSubset(subset, startOffset, strict, onError = null) {
	const rules = [];
	let pos = 0;

	while (pos < subset.length) {
		pos = skipWs(subset, pos);
		if (pos >= subset.length) break

		if (subset.startsWith("<!--", pos)) {
			const endComment = subset.indexOf("-->", pos + 4);
			if (endComment === -1) {
				reportDeclError(strict, onError, "<!--", startOffset + pos, "Unterminated comment in DOCTYPE");
				break
			}
			pos = endComment + 3;
			continue
		}

		if (subset.startsWith("<?", pos)) {
			const endPi = subset.indexOf("?>", pos + 2);
			if (endPi === -1) {
				reportDeclError(strict, onError, "<?", startOffset + pos, "Unterminated PI in DOCTYPE");
				break
			}
			pos = endPi + 2;
			continue
		}

		if (subset[pos] === "%") {
			// Parameter entity reference like %ent;
			const semi = subset.indexOf(";", pos + 1);
			if (semi !== -1) {
				pos = semi + 1;
				continue
			}
		}

		if (subset[pos] === "<") {
			const slice = readSubsetDeclSlice(subset, pos);
			pos = slice.nextPos;
			const body = slice.body;

			if (/^<!ELEMENT(?:\s|$)/i.test(body)) {
				const elDecl = parseElementSubsetDecl(body.slice(9), startOffset, strict, onError);
				if (elDecl) rules.push(elDecl);
			} else if (/^<!ATTLIST(?:\s|$)/i.test(body)) {
				const attDecl = parseAttListSubsetDecl(body.slice(9), startOffset, strict, onError);
				if (attDecl) rules.push(attDecl);
			} else if (/^<!ENTITY(?:\s|$)/i.test(body)) {
				const entDecl = parseEntitySubsetDecl(body.slice(8), startOffset, strict, onError);
				if (entDecl) rules.push(entDecl);
			} else {
				reportDeclError(strict, onError, body, startOffset + pos, "Unsupported declaration in DOCTYPE subset");
			}
			continue
		}

		reportDeclError(strict, onError, subset[pos], startOffset + pos, "Unexpected token in DOCTYPE internal subset");
		pos++;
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
function parseDoctypeDeclaration(raw, opts = {}) {
	const strict = Boolean(opts.strict);
	const onError = typeof opts.onError === "function" ? opts.onError : null;
	const startOffset = (opts.startIndex ?? 0) + 1;
	const decl = new virty.DoctypeDeclaration();

	const { tokens, subset } = tokenizeDoctypeHeader(raw, startOffset, strict, onError);
	let idx = 0;

	if (idx < tokens.length && tokens[idx].type === "word") {
		const upper = tokens[idx].value.toUpperCase();
		if (upper !== "PUBLIC" && upper !== "SYSTEM") {
			const trimmed = tokens[idx].value.trim();
			if (trimmed.length > 0) decl.setElement(trimmed);
			idx++;
		}
	}

	if (idx < tokens.length && tokens[idx].type === "word") {
		const kw = tokens[idx].value.toUpperCase();
		if (kw === "PUBLIC") {
			idx++;
			if (idx < tokens.length) {
				decl.setFormalPublicIdentifier(tokens[idx].value);
				idx++;
			} else {
				reportDeclError(strict, onError, "PUBLIC", startOffset, "Missing public identifier in DOCTYPE");
			}
			if (idx < tokens.length) {
				decl.setSystemIdentifier(tokens[idx].value);
				idx++;
			}
		} else if (kw === "SYSTEM") {
			idx++;
			if (idx < tokens.length) {
				decl.setSystemIdentifier(tokens[idx].value);
				idx++;
			} else {
				reportDeclError(strict, onError, "SYSTEM", startOffset, "Missing system identifier in DOCTYPE");
			}
		} else {
			reportDeclError(strict, onError, tokens[idx].value, startOffset + tokens[idx].pos, "Unexpected keyword in DOCTYPE");
		}
	}

	if (idx < tokens.length) {
		reportDeclError(
			strict,
			onError,
			tokens[idx].value,
			startOffset + tokens[idx].pos,
			"Unexpected trailing token in DOCTYPE"
		);
	}

	if (subset !== null) {
		const rules = parseInternalSubset(subset, startOffset, strict, onError);
		if (rules.length > 0) {
			decl.setInternalSubset(rules);
		}
	}

	return decl
}

const XML_ENTITIES = Object.assign(Object.create(null), {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'"
});

const WIN1252_MAP = Object.assign(Object.create(null), {
	0x80: "\u20AC",
	0x82: "\u201A",
	0x83: "\u0192",
	0x84: "\u201E",
	0x85: "\u2026",
	0x86: "\u2020",
	0x87: "\u2021",
	0x88: "\u02C6",
	0x89: "\u2030",
	0x8a: "\u0160",
	0x8b: "\u2039",
	0x8c: "\u0152",
	0x8e: "\u017D",
	0x91: "\u2018",
	0x92: "\u2019",
	0x93: "\u201C",
	0x94: "\u201D",
	0x95: "\u2022",
	0x96: "\u2013",
	0x97: "\u2014",
	0x98: "\u02DC",
	0x99: "\u2122",
	0x9a: "\u0161",
	0x9b: "\u203A",
	0x9c: "\u0153",
	0x9e: "\u017E",
	0x9f: "\u0178"
});

const HTML_ENTITIES = Object.assign(Object.create(null), XML_ENTITIES, {
	// Whitespace & formatting
	Tab: "\t",
	NewLine: "\n",
	nbsp: "\u00A0",
	NonBreakingSpace: "\u00A0",
	ensp: "\u2002",
	emsp: "\u2003",
	emsp13: "\u2004",
	emsp14: "\u2005",
	numsp: "\u2007",
	puncsp: "\u2008",
	thinsp: "\u2009",
	ThinSpace: "\u2009",
	hairsp: "\u200A",
	ZeroWidthSpace: "\u200B",
	zwnj: "\u200C",
	zwj: "\u200D",
	lrm: "\u200E",
	rlm: "\u200F",
	shy: "\u00AD",

	// Punctuation, quotes & typography
	iexcl: "\u00A1",
	cent: "\u00A2",
	pound: "\u00A3",
	curren: "\u00A4",
	yen: "\u00A5",
	brvbar: "\u00A6",
	sect: "\u00A7",
	uml: "\u00A8",
	copy: "\u00A9",
	COPY: "\u00A9",
	ordf: "\u00AA",
	laquo: "\u00AB",
	not: "\u00AC",
	reg: "\u00AE",
	REG: "\u00AE",
	macr: "\u00AF",
	deg: "\u00B0",
	plusmn: "\u00B1",
	sup2: "\u00B2",
	sup3: "\u00B3",
	acute: "\u00B4",
	micro: "\u00B5",
	para: "\u00B6",
	middot: "\u00B7",
	cedil: "\u00B8",
	sup1: "\u00B9",
	ordm: "\u00BA",
	raquo: "\u00BB",
	frac14: "\u00BC",
	frac12: "\u00BD",
	frac34: "\u00BE",
	iquest: "\u00BF",
	ndash: "\u2013",
	mdash: "\u2014",
	lsquo: "\u2018",
	rsquo: "\u2019",
	sbquo: "\u201A",
	ldquo: "\u201C",
	rdquo: "\u201D",
	bdquo: "\u201E",
	dagger: "\u2020",
	Dagger: "\u2021",
	bull: "\u2022",
	hellip: "\u2026",
	permil: "\u2030",
	prime: "\u2032",
	Prime: "\u2033",
	lsaquo: "\u2039",
	rsaquo: "\u203A",
	oline: "\u203E",
	frasl: "\u2044",
	euro: "\u20AC",
	trade: "\u2122",
	TRADE: "\u2122",

	// Latin-1 & Latin Extended letters
	Agrave: "\u00C0",
	Aacute: "\u00C1",
	Acirc: "\u00C2",
	Atilde: "\u00C3",
	Auml: "\u00C4",
	Aring: "\u00C5",
	AElig: "\u00C6",
	Ccedil: "\u00C7",
	Egrave: "\u00C8",
	Eacute: "\u00C9",
	Ecirc: "\u00CA",
	Euml: "\u00CB",
	Igrave: "\u00CC",
	Iacute: "\u00CD",
	Icirc: "\u00CE",
	Iuml: "\u00CF",
	ETH: "\u00D0",
	Ntilde: "\u00D1",
	Ograve: "\u00D2",
	Oacute: "\u00D3",
	Ocirc: "\u00D4",
	Otilde: "\u00D5",
	Ouml: "\u00D6",
	times: "\u00D7",
	Oslash: "\u00D8",
	Ugrave: "\u00D9",
	Uacute: "\u00DA",
	Ucirc: "\u00DB",
	Uuml: "\u00DC",
	Yacute: "\u00DD",
	THORN: "\u00DE",
	szlig: "\u00DF",
	agrave: "\u00E0",
	aacute: "\u00E1",
	acirc: "\u00E2",
	atilde: "\u00E3",
	auml: "\u00E4",
	aring: "\u00E5",
	aelig: "\u00E6",
	ccedil: "\u00E7",
	egrave: "\u00E8",
	eacute: "\u00E9",
	ecirc: "\u00EA",
	euml: "\u00EB",
	igrave: "\u00EC",
	iacute: "\u00ED",
	icirc: "\u00EE",
	iuml: "\u00EF",
	eth: "\u00F0",
	ntilde: "\u00F1",
	ograve: "\u00F2",
	oacute: "\u00F3",
	ocirc: "\u00F4",
	otilde: "\u00F5",
	ouml: "\u00F6",
	divide: "\u00F7",
	oslash: "\u00F8",
	ugrave: "\u00F9",
	uacute: "\u00FA",
	ucirc: "\u00FB",
	uuml: "\u00FC",
	yacute: "\u00FD",
	thorn: "\u00FE",
	yuml: "\u00FF",
	OElig: "\u0152",
	oelig: "\u0153",
	Scaron: "\u0160",
	scaron: "\u0161",
	Yuml: "\u0178",
	fnof: "\u0192",
	circ: "\u02C6",
	tilde: "\u02DC",

	// Greek letters
	Alpha: "\u0391",
	Beta: "\u0392",
	Gamma: "\u0393",
	Delta: "\u0394",
	Epsilon: "\u0395",
	Zeta: "\u0396",
	Eta: "\u0397",
	Theta: "\u0398",
	Iota: "\u0399",
	Kappa: "\u039A",
	Lambda: "\u039B",
	Mu: "\u039C",
	Nu: "\u039D",
	Xi: "\u039E",
	Omicron: "\u039F",
	Pi: "\u03A0",
	Rho: "\u03A1",
	Sigma: "\u03A3",
	Tau: "\u03A4",
	Upsilon: "\u03A5",
	Phi: "\u03A6",
	Chi: "\u03A7",
	Psi: "\u03A8",
	Omega: "\u03A9",
	alpha: "\u03B1",
	beta: "\u03B2",
	gamma: "\u03B3",
	delta: "\u03B4",
	epsilon: "\u03B5",
	zeta: "\u03B6",
	eta: "\u03B7",
	theta: "\u03B8",
	iota: "\u03B9",
	kappa: "\u03BA",
	lambda: "\u03BB",
	mu: "\u03BC",
	nu: "\u03BD",
	xi: "\u03BE",
	omicron: "\u03BF",
	pi: "\u03C0",
	rho: "\u03C1",
	sigmaf: "\u03C2",
	sigma: "\u03C3",
	tau: "\u03C4",
	upsilon: "\u03C5",
	phi: "\u03C6",
	chi: "\u03C7",
	psi: "\u03C8",
	omega: "\u03C9",
	thetasym: "\u03D1",
	upsih: "\u03D2",
	piv: "\u03D6",

	// Arrows, math & technical symbols
	larr: "\u2190",
	uarr: "\u2191",
	rarr: "\u2192",
	darr: "\u2193",
	harr: "\u2194",
	crarr: "\u21B5",
	lArr: "\u21D0",
	uArr: "\u21D1",
	rArr: "\u21D2",
	dArr: "\u21D3",
	hArr: "\u21D4",
	forall: "\u2200",
	part: "\u2202",
	exist: "\u2203",
	empty: "\u2205",
	nabla: "\u2207",
	isin: "\u2208",
	notin: "\u2209",
	ni: "\u220B",
	prod: "\u220F",
	sum: "\u2211",
	minus: "\u2212",
	lowast: "\u2217",
	radic: "\u221A",
	prop: "\u221D",
	infin: "\u221E",
	ang: "\u2220",
	and: "\u2227",
	or: "\u2228",
	cap: "\u2229",
	cup: "\u222A",
	int: "\u222B",
	there4: "\u2234",
	sim: "\u223C",
	cong: "\u2245",
	asymp: "\u2248",
	ne: "\u2260",
	equiv: "\u2261",
	le: "\u2264",
	ge: "\u2265",
	sub: "\u2282",
	sup: "\u2283",
	nsub: "\u2284",
	sube: "\u2286",
	supe: "\u2287",
	oplus: "\u2295",
	otimes: "\u2297",
	perp: "\u22A5",
	sdot: "\u22C5",
	lceil: "\u2308",
	rceil: "\u2309",
	lfloor: "\u230A",
	rfloor: "\u230B",
	lang: "\u2329",
	rang: "\u232A",
	loz: "\u25CA",
	spades: "\u2660",
	clubs: "\u2663",
	hearts: "\u2665",
	diams: "\u2666",
	weierp: "\u2118",
	image: "\u2111",
	real: "\u211C",
	alefsym: "\u2135",
	AMP: "&",
	LT: "<",
	GT: ">",
	QUOT: '"'
});

const MAX_ENTITY_DEPTH = 10;
const MAX_ENTITY_OUTPUT = 1_000_000;

function decodeNumericCodePoint(cp, isHtml) {
	if (Number.isNaN(cp) || cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
		return "\uFFFD"
	}
	if (isHtml && cp >= 0x80 && cp <= 0x9f) {
		return WIN1252_MAP[cp] ?? String.fromCodePoint(cp)
	}
	return String.fromCodePoint(cp)
}

function decodeOnce(str, namedMap, isHtml, customEntities, state) {
	let amp = str.indexOf("&");
	if (amp === -1) return str

	let out = "";
	let last = 0;
	let semi = -1;

	while (amp !== -1) {
		if (semi <= amp) {
			semi = str.indexOf(";", amp + 1);
			if (semi === -1) break
		}

		// Guard against scanning huge distances for ';'
		if (semi - amp > 64) {
			amp = str.indexOf("&", Math.max(amp + 1, semi - 64));
			continue
		}

		const body = str.slice(amp + 1, semi);
		let replacement = null;
		let wasCustom = false;

		if (body.length > 0) {
			if (body.charCodeAt(0) === 35) {
				// Numeric character reference: &#...; or &#x...;
				if (body.length > 1 && (body.charCodeAt(1) === 120 || body.charCodeAt(1) === 88)) {
					const hex = body.slice(2);
					if (hex.length > 0 && /^[0-9a-fA-F]+$/.test(hex)) {
						replacement = decodeNumericCodePoint(Number.parseInt(hex, 16), isHtml);
					}
				} else {
					const dec = body.slice(1);
					if (dec.length > 0 && /^[0-9]+$/.test(dec)) {
						replacement = decodeNumericCodePoint(Number.parseInt(dec, 10), isHtml);
					}
				}
			} else if (customEntities !== null && customEntities[body] !== undefined) {
				replacement = customEntities[body];
				wasCustom = true;
			} else if (namedMap[body] !== undefined) {
				replacement = namedMap[body];
			}
		}

		if (replacement !== null) {
			const delta = replacement.length - (semi + 1 - amp);
			if (wasCustom && delta > 0 && out.length + (str.length - last) + delta > MAX_ENTITY_OUTPUT) {
				state.capped = true;
				return out + str.slice(last)
			}
			out += str.slice(last, amp) + replacement;
			if (wasCustom) state.expandedCustom = true;
			last = semi + 1;
			amp = str.indexOf("&", last);
		} else {
			amp = str.indexOf("&", amp + 1);
		}
	}

	if (last === 0) return str
	return out + str.slice(last)
}

/**
 * Decodes XML or HTML character references (named & numeric) and optional custom DTD entities.
 * Requires terminating ';' so URL query strings like `?a=1&copy=2` are preserved safely.
 *
 * @param {string} str
 * @param {"html"|"xml"} [mode]
 * @param {Record<string, string>|null} [customEntities]
 * @returns {string}
 */
function decodeEntities(str, mode = "html", customEntities = null) {
	if (typeof str !== "string" || str.indexOf("&") === -1) return str

	const isHtml = mode !== "xml";
	const namedMap = isHtml ? HTML_ENTITIES : XML_ENTITIES;
	const state = { expandedCustom: false, capped: false };

	let result = decodeOnce(str, namedMap, isHtml, customEntities, state);

	if (customEntities !== null && state.expandedCustom && !state.capped) {
		for (let depth = 1; depth < MAX_ENTITY_DEPTH; depth++) {
			state.expandedCustom = false;
			if (result.indexOf("&") === -1) break
			const next = decodeOnce(result, namedMap, isHtml, customEntities, state);
			result = next;
			if (!state.expandedCustom || state.capped) break
		}
	}

	return result
}

const HTML_FORMATTING_ELEMENTS = new Set([
	"a",
	"b",
	"big",
	"code",
	"em",
	"font",
	"i",
	"nobr",
	"s",
	"small",
	"strike",
	"strong",
	"tt",
	"u"
]);

const HTML_RCDATA_ELEMENTS = new Set(["title", "textarea"]);

const TABLE_FOSTER_CONTAINERS = new Set(["table", "thead", "tbody", "tfoot", "tr"]);

const TABLE_VALID_CHILDREN = new Set([
	"caption",
	"colgroup",
	"col",
	"thead",
	"tbody",
	"tfoot",
	"tr",
	"td",
	"th",
	"script",
	"template",
	"style"
]);

const SVG_TAG_ADJUSTMENTS = Object.assign(Object.create(null), {
	altglyph: "altGlyph",
	altglyphdef: "altGlyphDef",
	altglyphitem: "altGlyphItem",
	animatecolor: "animateColor",
	animatemotion: "animateMotion",
	animatetransform: "animateTransform",
	clippath: "clipPath",
	feblend: "feBlend",
	fecolormatrix: "feColorMatrix",
	fecomponenttransfer: "feComponentTransfer",
	fecomposite: "feComposite",
	feconvolvematrix: "feConvolveMatrix",
	fediffuselighting: "feDiffuseLighting",
	fedisplacementmap: "feDisplacementMap",
	fedistantlight: "feDistantLight",
	fedropshadow: "feDropShadow",
	feflood: "feFlood",
	fefunca: "feFuncA",
	fefuncb: "feFuncB",
	fefuncg: "feFuncG",
	fefuncr: "feFuncR",
	fegaussianblur: "feGaussianBlur",
	feimage: "feImage",
	femerge: "feMerge",
	femergenode: "feMergeNode",
	femorphology: "feMorphology",
	feoffset: "feOffset",
	fepointlight: "fePointLight",
	fespecularlighting: "feSpecularLighting",
	fespotlight: "feSpotLight",
	fetile: "feTile",
	feturbulence: "feTurbulence",
	foreignobject: "foreignObject",
	glyphref: "glyphRef",
	lineargradient: "linearGradient",
	radialgradient: "radialGradient",
	textpath: "textPath"
});

const SVG_ATTR_ADJUSTMENTS = Object.assign(Object.create(null), {
	attributename: "attributeName",
	attributetype: "attributeType",
	basefrequency: "baseFrequency",
	baseprofile: "baseProfile",
	calcmode: "calcMode",
	clippathunits: "clipPathUnits",
	diffuseconstant: "diffuseConstant",
	edgemode: "edgeMode",
	filterunits: "filterUnits",
	glyphref: "glyphRef",
	gradienttransform: "gradientTransform",
	gradientunits: "gradientUnits",
	kernelmatrix: "kernelMatrix",
	kernelunitlength: "kernelUnitLength",
	keypoints: "keyPoints",
	keysplines: "keySplines",
	keytimes: "keyTimes",
	lengthadjust: "lengthAdjust",
	limitingconeangle: "limitingConeAngle",
	markerheight: "markerHeight",
	markerunits: "markerUnits",
	markerwidth: "markerWidth",
	maskcontentunits: "maskContentUnits",
	maskunits: "maskUnits",
	numoctaves: "numOctaves",
	pathlength: "pathLength",
	patterncontentunits: "patternContentUnits",
	patterntransform: "patternTransform",
	patternunits: "patternUnits",
	pointsatx: "pointsAtX",
	pointsaty: "pointsAtY",
	pointsatz: "pointsAtZ",
	preservealpha: "preserveAlpha",
	preserveaspectratio: "preserveAspectRatio",
	primitiveunits: "primitiveUnits",
	refx: "refX",
	refy: "refY",
	repeatcount: "repeatCount",
	repeatdur: "repeatDur",
	requiredextensions: "requiredExtensions",
	requiredfeatures: "requiredFeatures",
	specularconstant: "specularConstant",
	specularexponent: "specularExponent",
	spreadmethod: "spreadMethod",
	startoffset: "startOffset",
	stddeviation: "stdDeviation",
	stitchtiles: "stitchTiles",
	surfacescale: "surfaceScale",
	systemlanguage: "systemLanguage",
	tablevalues: "tableValues",
	targetx: "targetX",
	targety: "targetY",
	textlength: "textLength",
	viewbox: "viewBox",
	viewtarget: "viewTarget",
	xchannelselector: "xChannelSelector",
	ychannelselector: "yChannelSelector",
	zoomandpan: "zoomAndPan"
});

const MATHML_ATTR_ADJUSTMENTS = Object.assign(Object.create(null), {
	definitionurl: "definitionURL"
});

const HEAD_ELEMENTS = new Set(["base", "link", "meta", "title", "style", "noscript"]);

/**
 * Wraps document children into an `<html><head></head><body>...</body></html>` skeleton
 * if the document does not already contain a top-level `<html>` element.
 *
 * @param {Node} doc
 */
function wrapInHtmlDocument(doc) {
	const existing = [...doc.children];
	for (const child of existing) {
		if (virty.Node.isElement(child) && child.name.toLowerCase() === "html") {
			return
		}
	}

	doc.children.length = 0;

	let headEl = null;
	let bodyEl = null;
	const headChildren = [];
	const bodyChildren = [];
	let seenBodyContent = false;

	for (const child of existing) {
		if (virty.Node.isElement(child)) {
			const lower = child.name.toLowerCase();
			if (lower === "head" && !headEl) {
				headEl = child;
				continue
			}
			if (lower === "body" && !bodyEl) {
				bodyEl = child;
				seenBodyContent = true;
				continue
			}
			if (!seenBodyContent && HEAD_ELEMENTS.has(lower)) {
				headChildren.push(child);
				continue
			}
		} else if (!seenBodyContent && existing.some(c => virty.Node.isElement(c) && c.name.toLowerCase() === "head")) {
			// Whitespace/comments before body go to head or stay before body
			headChildren.push(child);
			continue
		}

		seenBodyContent = true;
		bodyChildren.push(child);
	}

	if (!headEl) headEl = new virty.Node({ type: virty.Element, name: "head" });
	if (!bodyEl) bodyEl = new virty.Node({ type: virty.Element, name: "body" });

	if (headChildren.length > 0) headEl.appendChild(headChildren);
	if (bodyChildren.length > 0) bodyEl.appendChild(bodyChildren);

	const htmlEl = new virty.Node({ type: virty.Element, name: "html" });
	htmlEl.appendChild([headEl, bodyEl]);
	doc.appendChild(htmlEl);
}

const locationMap = new WeakMap();

/**
 * Attaches source location metadata to a Virty Node.
 *
 * @param {object} node
 * @param {object} loc
 */
function setLocation(node, loc) {
	if (node && typeof node === "object") {
		locationMap.set(node, loc);
	}
}

/**
 * Retrieves source location metadata for a Virty Node parsed with `trackLocations: true`.
 *
 * @param {object} node
 * @returns {{start: number, end: number, openTagEnd?: number, startLine: number, startColumn: number, endLine: number, endColumn: number}|undefined}
 */
function getLocation(node) {
	return locationMap.get(node)
}

/**
 * Lazily indexes newline offsets to map character offsets to 1-based `{ line, column }` in O(log L).
 */
class LocationIndex {
	#lineStarts

	/**
	 * @param {string} [initialData]
	 */
	constructor(initialData = "") {
		this.#lineStarts = [0];
		if (initialData) this.append(initialData, 0);
	}

	/**
	 * Indexes newline positions within a chunk starting at `baseOffset`.
	 *
	 * @param {string} chunk
	 * @param {number} baseOffset
	 */
	append(chunk, baseOffset) {
		let pos = -1;
		while ((pos = chunk.indexOf("\n", pos + 1)) !== -1) {
			this.#lineStarts.push(baseOffset + pos + 1);
		}
	}

	/**
	 * Converts a 0-based character offset to 1-based `{ line, column }`.
	 *
	 * @param {number} offset
	 * @returns {{line: number, column: number}}
	 */
	positionAt(offset) {
		const starts = this.#lineStarts;
		let lo = 0;
		let hi = starts.length - 1;
		while (lo <= hi) {
			const mid = (lo + hi) >>> 1;
			if (starts[mid] <= offset) {
				lo = mid + 1;
			} else {
				hi = mid - 1;
			}
		}
		const lineIdx = Math.max(0, lo - 1);
		return {
			line: lineIdx + 1,
			column: offset - starts[lineIdx] + 1
		}
	}

	/**
	 * Resolves start/end line & column fields on a pending location record.
	 *
	 * @param {{start: number, end: number, openTagEnd?: number}} rawLoc
	 * @returns {{start: number, end: number, openTagEnd?: number, startLine: number, startColumn: number, endLine: number, endColumn: number}}
	 */
	resolve(rawLoc) {
		const s = this.positionAt(rawLoc.start);
		const e = this.positionAt(rawLoc.end);
		const resolved = {
			start: rawLoc.start,
			end: rawLoc.end,
			startLine: s.line,
			startColumn: s.column,
			endLine: e.line,
			endColumn: e.column
		};
		if (rawLoc.openTagEnd !== undefined) {
			resolved.openTagEnd = rawLoc.openTagEnd;
		}
		return resolved
	}
}

const XML_NS = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

const namespaceMap = new WeakMap();

/**
 * Attaches resolved XML namespace metadata to a Virty Element/VoidElement Node.
 *
 * @param {object} node
 * @param {object} info
 */
function setNamespace(node, info) {
	if (node && typeof node === "object") {
		namespaceMap.set(node, info);
	}
}

/**
 * Retrieves resolved XML namespace metadata for a Virty Node parsed with `resolveNamespaces: true`.
 *
 * @param {object} node
 * @returns {{prefix: string|null, localName: string, uri: string|null, attributes: Record<string, {prefix: string|null, localName: string, uri: string|null, value: string}>}|undefined}
 */
function getNamespace(node) {
	return namespaceMap.get(node)
}

/**
 * Splits a QName (e.g. `r:id`) into `{ prefix, localName }`.
 *
 * @param {string} qname
 * @returns {{prefix: string|null, localName: string}}
 */
function resolveErrMeta(errMeta) {
	return typeof errMeta === "function" ? errMeta() : errMeta
}

function splitQName(qname, strict = false, startOffset = 0, errMeta = null, onError = null) {
	const colon = qname.indexOf(":");
	if (colon === -1) {
		return { prefix: null, localName: qname }
	}
	if (colon === 0 || colon === qname.length - 1 || qname.indexOf(":", colon + 1) !== -1) {
		if (strict || onError !== null) {
			const err = new UnexpectedTokenError(
				qname,
				startOffset + 1,
				`Invalid QName '${qname}'`,
				resolveErrMeta(errMeta) ?? undefined
			);
			if (onError !== null) onError(err);
			if (strict) throw err
		}
		return { prefix: null, localName: qname }
	}
	return {
		prefix: qname.slice(0, colon),
		localName: qname.slice(colon + 1)
	}
}

/**
 * Resolves element & attribute namespaces against the current `xmlns` scope stack.
 *
 * @param {string} tagName
 * @param {Record<string, string>|undefined} attrs
 * @param {Record<string, string>} parentScope
 * @param {boolean} strict
 * @param {number} startOffset
 * @param {object|null} errMeta
 * @returns {{scope: Record<string, string>, info: {prefix: string|null, localName: string, uri: string|null, attributes: Record<string, object>}}}
 */
function resolveElementNamespaces(
	tagName,
	attrs,
	parentScope,
	strict,
	startOffset,
	errMeta,
	onError = null
) {
	let scope = parentScope;
	let cloned = false;

	if (attrs) {
		for (const [attrName, attrVal] of Object.entries(attrs)) {
			if (attrName === "xmlns") {
				if (!cloned) {
					scope = Object.assign(Object.create(null), parentScope);
					cloned = true;
				}
				scope[""] = attrVal;
			} else if (attrName.startsWith("xmlns:")) {
				const nsPrefix = attrName.slice(6);
				if ((strict || onError !== null) && (!nsPrefix || attrVal === "")) {
					const err = new UnexpectedTokenError(
						attrName,
						startOffset + 1,
						`Invalid XML namespace declaration '${attrName}'`,
						resolveErrMeta(errMeta) ?? undefined
					);
					if (onError !== null) onError(err);
					if (strict) throw err
				}
				if (!cloned) {
					scope = Object.assign(Object.create(null), parentScope);
					cloned = true;
				}
				scope[nsPrefix] = attrVal;
			}
		}
	}

	const { prefix: elPrefix, localName: elLocal } = splitQName(
		tagName,
		strict,
		startOffset,
		errMeta,
		onError
	);
	let elUri = null;

	if (elPrefix === null) {
		elUri = scope[""] || null;
	} else if (elPrefix === "xml") {
		elUri = XML_NS;
	} else if (elPrefix === "xmlns") {
		elUri = XMLNS_NS;
	} else {
		elUri = scope[elPrefix] ?? null;
		if ((strict || onError !== null) && !elUri) {
			const err = new UnexpectedTokenError(
				tagName,
				startOffset + 1,
				`Unbound XML namespace prefix '${elPrefix}' on element <${tagName}>`,
				resolveErrMeta(errMeta) ?? undefined
			);
			if (onError !== null) onError(err);
			if (strict) throw err
		}
	}

	const resolvedAttrs = Object.create(null);
	if (attrs) {
		for (const [attrName, attrVal] of Object.entries(attrs)) {
			if (attrName === "xmlns") {
				resolvedAttrs[attrName] = { prefix: null, localName: "xmlns", uri: XMLNS_NS, value: attrVal };
				continue
			}
			const { prefix: aPrefix, localName: aLocal } = splitQName(
				attrName,
				strict,
				startOffset,
				errMeta,
				onError
			);
			let aUri = null;
			if (aPrefix === "xmlns") {
				aUri = XMLNS_NS;
			} else if (aPrefix === "xml") {
				aUri = XML_NS;
			} else if (aPrefix !== null) {
				aUri = scope[aPrefix] ?? null;
				if ((strict || onError !== null) && !aUri) {
					const err = new UnexpectedTokenError(
						attrName,
						startOffset + 1,
						`Unbound XML namespace prefix '${aPrefix}' on attribute '${attrName}'`,
						resolveErrMeta(errMeta) ?? undefined
					);
					if (onError !== null) onError(err);
					if (strict) throw err
				}
			}
			// Per XML Namespaces 1.0, unprefixed attributes do NOT inherit default xmlns
			resolvedAttrs[attrName] = { prefix: aPrefix, localName: aLocal, uri: aUri, value: attrVal };
		}
	}

	return {
		scope,
		info: {
			prefix: elPrefix,
			localName: elLocal,
			uri: elUri,
			attributes: resolvedAttrs
		}
	}
}

const EMPTY_ATTRS = Object.freeze([]);

function isAsciiWsCode(code) {
	return code === 32 || (code >= 9 && code <= 13)
}

function isNonAsciiTagNameStart(data, pos, firstCode) {
	// Reject C1 control characters (0x80..0x9F) and UTF-16 surrogates (0xD800..0xDFFF)
	if (firstCode <= 0x9f || (firstCode >= 0xd800 && firstCode <= 0xdfff)) return false
	return data[pos].trim().length > 0
}

function isTagNameStartCode(data, pos, code) {
	if ((code >= 97 && code <= 122) || (code >= 65 && code <= 90) || code === 95) return true
	if (code < 0x80) return false
	return isNonAsciiTagNameStart(data, pos, code)
}

function isSelfCloseSlash(data, pos, allowTagWhitespace) {
	let p = pos + 1;
	if (allowTagWhitespace) {
		while (p < data.length && isAsciiWsCode(data.charCodeAt(p))) p++;
	}
	return data.charCodeAt(p) === 62 // '>'
}

function computeLineCol(data, targetIndex) {
	let line = 1;
	let col = 1;
	const limit = Math.min(targetIndex, data.length);
	for (let k = 0; k < limit; k++) {
		if (data.charCodeAt(k) === 10) {
			line++;
			col = 1;
		} else {
			col++;
		}
	}
	return { line, column: col }
}

/**
 * Zero-allocation single-pass streaming tokenizer.
 * Calls direct primitive handler methods without allocating per-token or per-attribute objects.
 * Returns the index in `data` that was consumed (always `data.length` unless `isPartialChunk: true`).
 *
 * @param {string} data
 * @param {object} options
 * @param {object} handlers
 * @returns {number}
 */
function tokenizeStream(data, options, handlers) {
	const xmlStrict = Boolean(options.xmlStrict);
	const strict = xmlStrict || Boolean(options.strict);
	const htmlMode = Boolean(options.htmlMode);
	const allowTagWhitespace = xmlStrict ? false : options.allowTagWhitespace !== false;
	const stripBOM = options.stripBOM !== false;
	const isPartialChunk = Boolean(options.isPartialChunk);
	const streamState = options.streamState ?? null;
	const offsetBase = options.offsetBase ?? 0;
	const onSnapshot = typeof options.onSnapshot === "function" ? options.onSnapshot : null;
	const onError = typeof options.onError === "function" ? options.onError : null;
	const externalGetErrPos = typeof options.getErrPos === "function" ? options.getErrPos : null;
	let lazyLocIndex = null;

	const len = data.length;
	let i = 0;
	let line = 1;
	let column = 1;

	if (stripBOM && offsetBase === 0 && len > 0 && data.charCodeAt(0) === 0xfeff) {
		i = 1;
	}

	if (xmlStrict) {
		for (let k = i; k < len; k++) {
			const code = data.charCodeAt(k);
			if (code < 0x20 && code !== 9 && code !== 10 && code !== 13) {
				const err = new UnexpectedTokenError(
					data[k],
					offsetBase + k + 1,
					"Illegal XML 1.0 control character",
					errPosAt(k)
				);
				if (onError !== null) onError(err);
				throw err
			}
		}
	}

	let pendingText = "";
	let textStart = -1;

	let rawTextTarget = streamState ? streamState.rawTextTarget : null;
	let rawTextCaseInsensitive = streamState ? Boolean(streamState.rawTextCaseInsensitive) : false;
	let rawTextFromContext = streamState ? Boolean(streamState.rawTextFromContext) : false;
	let inPlaintext = streamState ? Boolean(streamState.inPlaintext) : false;

	// Reused scratch arrays (zero per-tag allocations)
	const attrNames = [];
	const attrValues = [];
	const attrHasValue = [];
	const attrQuotes = [];
	const visitedAttrPos = [];

	// Lazy caches to guarantee O(n) worst-case complexity on hostile rollback inputs
	let cachedNextGt = -2;
	let noDqFrom = len + 1;
	let noSqFrom = len + 1;
	let abortedAttrPositions = null;

	const controller = {
		enterRawText(tagName, caseInsensitive = false) {
			rawTextTarget = tagName;
			rawTextCaseInsensitive = Boolean(caseInsensitive);
			rawTextFromContext = false;
		},
		enterPlaintext() {
			inPlaintext = true;
		}
	};

	function errPosAt(idx) {
		if (onSnapshot) return { line, column }
		if (externalGetErrPos !== null) return externalGetErrPos(offsetBase + idx)
		if (onError !== null) {
			if (lazyLocIndex === null) lazyLocIndex = new LocationIndex(data);
			return lazyLocIndex.positionAt(idx)
		}
		return computeLineCol(data, idx)
	}

	function reportError(char, charNumber, message, posIdx) {
		const err = new UnexpectedTokenError(char, charNumber, message, errPosAt(posIdx));
		if (onError !== null) onError(err);
		if (strict) throw err
	}

	function advanceTo(targetIdx, state = STATE.DATA) {
		if (!onSnapshot) {
			i = targetIdx;
			return
		}
		while (i < targetIdx) {
			const ch = data[i];
			onSnapshot({
				char: ch,
				index: offsetBase + i,
				line,
				column,
				state
			});
			if (ch === "\n") {
				line++;
				column = 1;
			} else {
				column++;
			}
			i++;
		}
	}

	function appendText(slice, startIdx) {
		if (textStart === -1) {
			textStart = startIdx;
			pendingText = slice;
		} else {
			pendingText += slice;
		}
	}

	function flushText(endIdx) {
		if (textStart === -1) return
		const value = pendingText;
		const start = textStart;
		pendingText = "";
		textStart = -1;
		handlers.onText(value, offsetBase + start, offsetBase + endIdx, controller);
	}

	function saveStreamState() {
		if (streamState) {
			streamState.rawTextTarget = rawTextTarget;
			streamState.rawTextCaseInsensitive = rawTextCaseInsensitive;
			streamState.rawTextFromContext = rawTextFromContext;
			streamState.inPlaintext = inPlaintext;
		}
	}

	function pauseAt(cutIdx) {
		flushText(cutIdx);
		saveStreamState();
		return cutIdx
	}

	function consumeRawText() {
		const target = rawTextTarget;
		const caseInsensitive = rawTextCaseInsensitive;
		const lowerTarget = caseInsensitive ? target.toLowerCase() : target;
		const targetLen = target.length;
		const rawStart = i;

		let pos = i;
		while (pos < len) {
			const closeIdx = data.indexOf("</", pos);
			if (closeIdx === -1) {
				if (isPartialChunk) {
					// Keep trailing '<' in case next chunk starts with '/'
					const cut = len > rawStart && data.charCodeAt(len - 1) === 60 ? len - 1 : len;
					if (cut > rawStart) {
						handlers.onText(data.slice(rawStart, cut), offsetBase + rawStart, offsetBase + cut, controller);
					}
					advanceTo(cut, STATE.RAW_TEXT);
					saveStreamState();
					return cut
				}
				const fromContext = rawTextFromContext;
				rawTextTarget = null;
				rawTextCaseInsensitive = false;
				rawTextFromContext = false;
				if (!fromContext && (strict || onError !== null)) {
					reportError("EOF", offsetBase + len, `Unterminated raw text element <${target}>`, len);
				}
				if (len > rawStart) {
					handlers.onText(data.slice(rawStart, len), offsetBase + rawStart, offsetBase + len, controller);
				}
				advanceTo(len, STATE.RAW_TEXT);
				return len
			}

			const nameStart = closeIdx + 2;
			const nameEnd = nameStart + targetLen;
			if (nameEnd <= len) {
				const candidate = data.slice(nameStart, nameEnd);
				const matches = caseInsensitive ? candidate.toLowerCase() === lowerTarget : candidate === target;
				if (matches) {
					let k = nameEnd;
					while (k < len && isAsciiWsCode(data.charCodeAt(k))) k++;
					if (k >= len && isPartialChunk) {
						if (closeIdx > rawStart) {
							handlers.onText(data.slice(rawStart, closeIdx), offsetBase + rawStart, offsetBase + closeIdx, controller);
						}
						advanceTo(closeIdx, STATE.RAW_TEXT);
						saveStreamState();
						return closeIdx
					}
					if (k < len && data.charCodeAt(k) === 62) {
						rawTextTarget = null;
						rawTextCaseInsensitive = false;
						rawTextFromContext = false;
						if (closeIdx > rawStart) {
							handlers.onText(data.slice(rawStart, closeIdx), offsetBase + rawStart, offsetBase + closeIdx, controller);
						}
						advanceTo(closeIdx, STATE.RAW_TEXT);
						handlers.onCloseTag(candidate, offsetBase + closeIdx, offsetBase + k + 1, controller);
						advanceTo(k + 1, STATE.CLOSE_TAG_NAME);
						return -1
					}
				}
			} else if (isPartialChunk) {
				const partialName = data.slice(nameStart, len);
				const cmpTarget = caseInsensitive ? lowerTarget : target;
				const cmpPartial = caseInsensitive ? partialName.toLowerCase() : partialName;
				if (cmpTarget.startsWith(cmpPartial)) {
					if (closeIdx > rawStart) {
						handlers.onText(data.slice(rawStart, closeIdx), offsetBase + rawStart, offsetBase + closeIdx, controller);
					}
					advanceTo(closeIdx, STATE.RAW_TEXT);
					saveStreamState();
					return closeIdx
				}
			}

			pos = closeIdx + 2;
		}

		if (isPartialChunk) {
			if (len > rawStart) {
				handlers.onText(data.slice(rawStart, len), offsetBase + rawStart, offsetBase + len, controller);
			}
			advanceTo(len, STATE.RAW_TEXT);
			saveStreamState();
			return len
		}

		const fromContext = rawTextFromContext;
		rawTextTarget = null;
		rawTextCaseInsensitive = false;
		rawTextFromContext = false;
		if (!fromContext && (strict || onError !== null)) {
			reportError("EOF", offsetBase + len, `Unterminated raw text element <${target}>`, len);
		}
		if (len > rawStart) {
			handlers.onText(data.slice(rawStart, len), offsetBase + rawStart, offsetBase + len, controller);
		}
		advanceTo(len, STATE.RAW_TEXT);
		return len
	}

	if (inPlaintext) {
		if (len > i) {
			handlers.onText(data.slice(i), offsetBase + i, offsetBase + len, controller);
			advanceTo(len, STATE.RAW_TEXT);
		}
		saveStreamState();
		return len
	}

	while (i < len) {
		if (inPlaintext) {
			if (len > i) {
				handlers.onText(data.slice(i), offsetBase + i, offsetBase + len, controller);
				advanceTo(len, STATE.RAW_TEXT);
			}
			saveStreamState();
			return len
		}

		if (rawTextTarget !== null) {
			const res = consumeRawText();
			if (res !== -1) return res
			continue
		}

		const nextLt = data.indexOf("<", i);
		if (nextLt === -1) {
			appendText(data.slice(i), i);
			advanceTo(len, STATE.DATA);
			break
		}

		if (nextLt > i) {
			appendText(data.slice(i, nextLt), i);
			advanceTo(nextLt, STATE.DATA);
		}

		const ltIdx = i;

		// Case 1: Trailing '<' at EOF
		if (ltIdx + 1 >= len) {
			if (isPartialChunk) return pauseAt(ltIdx)
			if (strict || onError !== null) {
				reportError("<", offsetBase + ltIdx + 1, "Unexpected '<' at end of input", ltIdx);
			}
			appendText("<", ltIdx);
			advanceTo(ltIdx + 1, STATE.TAG_OPEN);
			break
		}

		const nextCode = data.charCodeAt(ltIdx + 1);

		// Case 2: '<!...' (Comment, CDATA, DOCTYPE, or bogus)
		if (nextCode === 33) {
			if (isPartialChunk && ltIdx + 2 >= len) return pauseAt(ltIdx)
			const c2 = data.charCodeAt(ltIdx + 2);

			// 2a: Comment <!--
			if (c2 === 45) {
				if (isPartialChunk && ltIdx + 3 >= len) return pauseAt(ltIdx)
				if (data.charCodeAt(ltIdx + 3) === 45) {
					if (isPartialChunk && ltIdx + 4 >= len) return pauseAt(ltIdx)
					flushText(ltIdx);

					// HTML5 abrupt empty comments: <!--> and <!--->
					if (data.charCodeAt(ltIdx + 4) === 62) {
						if (strict || onError !== null) {
							reportError(">", offsetBase + ltIdx + 5, "Abruptly closed comment", ltIdx);
						}
						handlers.onComment("", offsetBase + ltIdx, offsetBase + ltIdx + 5, controller);
						advanceTo(ltIdx + 5, STATE.COMMENT);
						continue
					}
					if (data.charCodeAt(ltIdx + 4) === 45) {
						if (isPartialChunk && ltIdx + 5 >= len) return pauseAt(ltIdx)
						if (data.charCodeAt(ltIdx + 5) === 62) {
							if (strict || onError !== null) {
								reportError(">", offsetBase + ltIdx + 6, "Abruptly closed comment", ltIdx);
							}
							handlers.onComment("", offsetBase + ltIdx, offsetBase + ltIdx + 6, controller);
							advanceTo(ltIdx + 6, STATE.COMMENT);
							continue
						}
					}

					const endComment = data.indexOf("-->", ltIdx + 4);
					if (endComment === -1) {
						if (isPartialChunk) return pauseAt(ltIdx)
						if (strict || onError !== null) {
							reportError("EOF", offsetBase + len, "Unterminated comment", len);
						}
						handlers.onComment(data.slice(ltIdx + 4), offsetBase + ltIdx, offsetBase + len, controller);
						advanceTo(len, STATE.COMMENT);
						continue
					}

					const commentVal = data.slice(ltIdx + 4, endComment);
					if (xmlStrict && (commentVal.includes("--") || commentVal.endsWith("-"))) {
						const err = new UnexpectedTokenError(
							"--",
							offsetBase + ltIdx + 4,
							"Invalid '--' inside XML comment",
							errPosAt(ltIdx + 4)
						);
						if (onError !== null) onError(err);
						throw err
					}
					handlers.onComment(commentVal, offsetBase + ltIdx, offsetBase + endComment + 3, controller);
					advanceTo(endComment + 3, STATE.COMMENT);
					continue
				}
			}

			// 2b: CDATA <![CDATA[
			if (c2 === 91) {
				if (isPartialChunk && len - ltIdx < 9) {
					const prefix = data.slice(ltIdx);
					const targetPrefix = strict && !htmlMode ? "<![CDATA[" : prefix.toUpperCase();
					if ("<![CDATA[".startsWith(strict && !htmlMode ? prefix : targetPrefix)) {
						return pauseAt(ltIdx)
					}
				}
				const cdataHeader = data.slice(ltIdx, ltIdx + 9);
				const isCdata = strict && !htmlMode ? cdataHeader === "<![CDATA[" : cdataHeader.toUpperCase() === "<![CDATA[";
				if (isCdata) {
					flushText(ltIdx);
					const endCdata = data.indexOf("]]>", ltIdx + 9);
					if (endCdata === -1) {
						if (isPartialChunk) return pauseAt(ltIdx)
						if (strict || onError !== null) {
							reportError("EOF", offsetBase + len, "Unterminated CDATA section", len);
						}
						handlers.onCDATA(data.slice(ltIdx + 9), offsetBase + ltIdx, offsetBase + len, controller);
						advanceTo(len, STATE.CDATA);
						continue
					}

					handlers.onCDATA(data.slice(ltIdx + 9, endCdata), offsetBase + ltIdx, offsetBase + endCdata + 3, controller);
					advanceTo(endCdata + 3, STATE.CDATA);
					continue
				}
			}

			// 2c: DOCTYPE <!DOCTYPE
			if (c2 === 68 || c2 === 100) {
				if (isPartialChunk && len - ltIdx < 9 && "<!DOCTYPE".startsWith(data.slice(ltIdx).toUpperCase())) {
					return pauseAt(ltIdx)
				}
				if (
					data.slice(ltIdx, ltIdx + 9).toUpperCase() === "<!DOCTYPE" &&
					(ltIdx + 9 >= len ||
						isAsciiWsCode(data.charCodeAt(ltIdx + 9)) ||
						data.charCodeAt(ltIdx + 9) === 62 ||
						data.charCodeAt(ltIdx + 9) === 91)
				) {
					flushText(ltIdx);
					let p = ltIdx + 9;
					let subsetDepth = 0;
					let quote = 0;

					while (p < len) {
						const code = data.charCodeAt(p);
						if (quote !== 0) {
							if (code === quote) quote = 0;
							p++;
							continue
						}
						if (code === 34 || code === 39) {
							quote = code;
							p++;
							continue
						}
						if (subsetDepth > 0 && code === 60 && data.startsWith("<!--", p)) {
							const endC = data.indexOf("-->", p + 4);
							if (endC !== -1) {
								p = endC + 3;
								continue
							}
						}
						if (code === 91) {
							subsetDepth++;
							p++;
							continue
						}
						if (code === 93 && subsetDepth > 0) {
							subsetDepth--;
							p++;
							continue
						}
						if (code === 62 && subsetDepth === 0) {
							break
						}
						p++;
					}

					if (p >= len || data.charCodeAt(p) !== 62) {
						if (isPartialChunk) return pauseAt(ltIdx)
						if (strict || onError !== null) {
							reportError("EOF", offsetBase + len, "Unterminated DOCTYPE declaration", len);
						}
						handlers.onDoctype(data.slice(ltIdx + 9), offsetBase + ltIdx, offsetBase + len, controller);
						advanceTo(len, STATE.DOCTYPE);
						continue
					}

					handlers.onDoctype(data.slice(ltIdx + 9, p), offsetBase + ltIdx, offsetBase + p + 1, controller);
					advanceTo(p + 1, STATE.DOCTYPE);
					continue
				}
			}

			// 2d: Bogus <!...>
			if (strict || onError !== null) {
				reportError("!", offsetBase + ltIdx + 2, "Unexpected '<!' sequence", ltIdx + 1);
			}
			const bogusEnd = data.indexOf(">", ltIdx + 2);
			if (bogusEnd === -1) {
				if (isPartialChunk) return pauseAt(ltIdx)
				flushText(ltIdx);
				handlers.onComment(data.slice(ltIdx + 2), offsetBase + ltIdx, offsetBase + len, controller);
				advanceTo(len, STATE.COMMENT);
			} else {
				flushText(ltIdx);
				handlers.onComment(data.slice(ltIdx + 2, bogusEnd), offsetBase + ltIdx, offsetBase + bogusEnd + 1, controller);
				advanceTo(bogusEnd + 1, STATE.COMMENT);
			}
			continue
		}

		// Case 3: '<?...' (XML Declaration or Processing Instruction)
		if (nextCode === 63) {
			const endPi = data.indexOf("?>", ltIdx + 2);
			if (endPi === -1 && isPartialChunk) return pauseAt(ltIdx)

			flushText(ltIdx);
			let inner;
			let nextPos;

			if (endPi === -1) {
				if (strict || onError !== null) {
					reportError("EOF", offsetBase + len, "Unterminated processing instruction", len);
				}
				inner = data.slice(ltIdx + 2);
				nextPos = len;
			} else {
				inner = data.slice(ltIdx + 2, endPi);
				nextPos = endPi + 2;
			}

			let tEnd = 0;
			while (tEnd < inner.length && !isAsciiWsCode(inner.charCodeAt(tEnd))) tEnd++;
			const target = inner.slice(0, tEnd);
			const isXmlTarget = strict ? target === "xml" : target.toLowerCase() === "xml";

			if (isXmlTarget) {
				handlers.onXmlDecl(inner.slice(tEnd), offsetBase + ltIdx, offsetBase + nextPos, controller);
			} else {
				let vStart = tEnd;
				while (vStart < inner.length && isAsciiWsCode(inner.charCodeAt(vStart))) vStart++;
				handlers.onPI(target, inner.slice(vStart), offsetBase + ltIdx, offsetBase + nextPos, controller);
			}

			advanceTo(nextPos, STATE.PI);
			continue
		}

		// Case 4: Closing tag '</...' or '< /...'
		let probe = ltIdx + 1;
		let probeCode = nextCode;
		if (allowTagWhitespace && isAsciiWsCode(probeCode)) {
			probe++;
			while (probe < len && isAsciiWsCode(data.charCodeAt(probe))) probe++;
			if (probe >= len && isPartialChunk) return pauseAt(ltIdx)
			probeCode = probe < len ? data.charCodeAt(probe) : 0;
		}

		if (probe < len && probeCode === 47) {
			let p = probe + 1;
			if (allowTagWhitespace) {
				while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++;
			}

			const nameStart = p;
			while (p < len) {
				const c = data.charCodeAt(p);
				if (isAsciiWsCode(c) || c === 62 || c === 60 || c === 47) break
				p++;
			}
			const closeName = data.slice(nameStart, p);

			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++;

			if (p >= len && isPartialChunk) return pauseAt(ltIdx)

			if (p < len && data.charCodeAt(p) === 62 && closeName.length > 0) {
				flushText(ltIdx);
				handlers.onCloseTag(closeName, offsetBase + ltIdx, offsetBase + p + 1, controller);
				advanceTo(p + 1, STATE.CLOSE_TAG_NAME);
				continue
			}

			if (p < len && data.charCodeAt(p) === 62 && closeName.length === 0) {
				if (strict || onError !== null) {
					reportError(">", offsetBase + p + 1, "Empty closing tag", p);
				}
				flushText(ltIdx);
				advanceTo(p + 1, STATE.CLOSE_TAG_NAME);
				continue
			}

			// Extra unexpected tokens before '>' (e.g. `</div foo>` or `</div/>`)
			if (p < len && data.charCodeAt(p) !== 60 && closeName.length > 0) {
				if (strict || onError !== null) {
					reportError(data[p], offsetBase + p + 1, "Unexpected token in closing tag", p);
				}
				const gtPos = data.indexOf(">", p);
				const ltAfter = data.indexOf("<", p);
				if (gtPos === -1 && ltAfter === -1 && isPartialChunk) return pauseAt(ltIdx)
				if (gtPos !== -1 && (ltAfter === -1 || gtPos < ltAfter)) {
					flushText(ltIdx);
					handlers.onCloseTag(closeName, offsetBase + ltIdx, offsetBase + gtPos + 1, controller);
					advanceTo(gtPos + 1, STATE.CLOSE_TAG_NAME);
					continue
				}
			}

			// Unclosed or invalid closing tag (e.g. `</` at EOF, `</div` before `<`)
			if (strict || onError !== null) {
				const errIdx = p < len ? p : len - 1;
				reportError(
					data[p] ?? "EOF",
					offsetBase + (p < len ? p + 1 : len),
					"Malformed closing tag",
					errIdx
				);
			}
			appendText("<", ltIdx);
			advanceTo(ltIdx + 1, STATE.TAG_OPEN);
			continue
		}

		// Case 5: Opening / Self-Closing tag '<tagName ...>'
		let p = probe;
		if (p >= len || !isTagNameStartCode(data, p, probeCode)) {
			if (strict || onError !== null) {
				const errIdx = p < len ? p : len - 1;
				reportError(
					data[p] ?? "EOF",
					offsetBase + (p < len ? p + 1 : len),
					"Invalid tag name start",
					errIdx
				);
			}
			appendText("<", ltIdx);
			advanceTo(ltIdx + 1, STATE.TAG_OPEN);
			continue
		}

		if (cachedNextGt < ltIdx) {
			cachedNextGt = data.indexOf(">", ltIdx);
		}
		if (cachedNextGt === -1) {
			if (isPartialChunk) return pauseAt(ltIdx)
			if (strict || onError !== null) {
				reportError("EOF", offsetBase + len, "Unterminated tag", len);
			}
			appendText("<", ltIdx);
			advanceTo(ltIdx + 1, STATE.TAG_OPEN);
			continue
		}

		const tagNameStart = p;
		p++;
		while (p < len) {
			const c = data.charCodeAt(p);
			if (isAsciiWsCode(c) || c === 62 || c === 47 || c === 60 || c === 61 || c === 34 || c === 39) break
			p++;
		}
		const tagName = data.slice(tagNameStart, p);

		// Fast path: zero-attribute `<tag>` or `<tag/>`
		if (p < len) {
			const afterNameCode = data.charCodeAt(p);
			if (afterNameCode === 62) {
				flushText(ltIdx);
				handlers.onOpenTag(
					tagName,
					attrNames,
					attrValues,
					attrHasValue,
					attrQuotes,
					0,
					false,
					offsetBase + ltIdx,
					offsetBase + p + 1,
					controller
				);
				advanceTo(p + 1, STATE.TAG_NAME);
				continue
			}
			if (afterNameCode === 47 && p + 1 < len && data.charCodeAt(p + 1) === 62) {
				flushText(ltIdx);
				handlers.onOpenTag(
					tagName,
					attrNames,
					attrValues,
					attrHasValue,
					attrQuotes,
					0,
					true,
					offsetBase + ltIdx,
					offsetBase + p + 2,
					controller
				);
				advanceTo(p + 2, STATE.TAG_NAME);
				continue
			}
		}

		let attrCount = 0;
		let visitedCount = 0;
		let selfClosing = false;
		let abortedToText = false;
		let needMoreChunk = false;
		let tagDone = false;

		while (!tagDone) {
			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++;

			if (p >= len) {
				if (isPartialChunk) {
					needMoreChunk = true;
					break
				}
				if (strict || onError !== null) {
					reportError("EOF", offsetBase + len, `Unterminated tag <${tagName}>`, len);
				}
				abortedToText = true;
				break
			}

			if (abortedAttrPositions !== null && abortedAttrPositions.has(p)) {
				abortedToText = true;
				break
			}
			visitedAttrPos[visitedCount++] = p;

			const c = data.charCodeAt(p);
			if (c === 62) {
				p++;
				tagDone = true;
				break
			}

			if (c === 60) {
				if (strict || onError !== null) {
					reportError("<", offsetBase + p + 1, `Unexpected '<' inside tag <${tagName}>`, p);
				}
				abortedToText = true;
				break
			}

			if (c === 47) {
				let slashEnd = p + 1;
				if (allowTagWhitespace) {
					while (slashEnd < len && isAsciiWsCode(data.charCodeAt(slashEnd))) slashEnd++;
				}
				if (slashEnd >= len && isPartialChunk) {
					needMoreChunk = true;
					break
				}
				if (slashEnd < len && data.charCodeAt(slashEnd) === 62) {
					selfClosing = true;
					p = slashEnd + 1;
					tagDone = true;
					break
				}
				if (strict || onError !== null) {
					reportError("/", offsetBase + p + 1, `Unexpected '/' inside tag <${tagName}>`, p);
				}
				p++;
				continue
			}

			if (c === 61 || c === 34 || c === 39) {
				const ch = data[p];
				if (strict || onError !== null) {
					reportError(
						ch,
						offsetBase + p + 1,
						`Unexpected '${ch}' where attribute name was expected`,
						p
					);
				}
				if (c === 34 || c === 39) {
					const noQuoteFrom = c === 34 ? noDqFrom : noSqFrom;
					const endQ = p + 1 >= noQuoteFrom ? -1 : data.indexOf(ch, p + 1);
					if (endQ === -1) {
						if (isPartialChunk) {
							needMoreChunk = true;
							break
						}
						if (c === 34) {
							if (p + 1 < noDqFrom) noDqFrom = p + 1;
						} else if (p + 1 < noSqFrom) {
							noSqFrom = p + 1;
						}
						abortedToText = true;
						break
					}
					p = endQ + 1;
				} else {
					p++;
				}
				continue
			}

			// Read attribute name
			const attrStart = p;
			while (p < len) {
				const ac = data.charCodeAt(p);
				if (isAsciiWsCode(ac) || ac === 61 || ac === 62 || ac === 47 || ac === 60 || ac === 34 || ac === 39) break
				p++;
			}
			const attrName = data.slice(attrStart, p);

			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++;

			if (p >= len && isPartialChunk) {
				needMoreChunk = true;
				break
			}

			if (p >= len || data.charCodeAt(p) !== 61) {
				if (xmlStrict) {
					const err = new UnexpectedTokenError(
						attrName,
						offsetBase + attrStart + 1,
						`Missing attribute value for '${attrName}' in strict XML mode`,
						errPosAt(attrStart)
					);
					if (onError !== null) onError(err);
					throw err
				}
				// Boolean attribute
				attrNames[attrCount] = attrName;
				attrValues[attrCount] = null;
				attrHasValue[attrCount] = false;
				attrQuotes[attrCount] = null;
				attrCount++;
				continue
			}

			// Consume '='
			p++;
			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++;

			if (p >= len) {
				if (isPartialChunk) {
					needMoreChunk = true;
					break
				}
				if (strict || onError !== null) {
					reportError("EOF", offsetBase + len, `Expected value after '${attrName}='`, len);
				}
				abortedToText = true;
				break
			}

			const vcCode = data.charCodeAt(p);
			if (vcCode === 34 || vcCode === 39) {
				const quote = data[p];
				const valStart = p + 1;
				const noQuoteFrom = vcCode === 34 ? noDqFrom : noSqFrom;
				const closeQ = valStart >= noQuoteFrom ? -1 : data.indexOf(quote, valStart);
				if (closeQ === -1) {
					if (isPartialChunk) {
						needMoreChunk = true;
						break
					}
					if (vcCode === 34) {
						if (valStart < noDqFrom) noDqFrom = valStart;
					} else if (valStart < noSqFrom) {
						noSqFrom = valStart;
					}
					if (strict || onError !== null) {
						reportError("EOF", offsetBase + len, `Unterminated quoted attribute '${attrName}'`, p);
					}
					abortedToText = true;
					break
				}
				attrNames[attrCount] = attrName;
				attrValues[attrCount] = data.slice(valStart, closeQ);
				attrHasValue[attrCount] = true;
				attrQuotes[attrCount] = quote;
				attrCount++;
				p = closeQ + 1;
			} else if (vcCode === 62 || (vcCode === 47 && isSelfCloseSlash(data, p, allowTagWhitespace))) {
				if (strict || onError !== null) {
					reportError(data[p], offsetBase + p + 1, `Missing value for attribute '${attrName}'`, p);
				}
				attrNames[attrCount] = attrName;
				attrValues[attrCount] = "";
				attrHasValue[attrCount] = true;
				attrQuotes[attrCount] = null;
				attrCount++;
			} else if (vcCode === 60) {
				if (strict || onError !== null) {
					reportError("<", offsetBase + p + 1, `Unexpected '<' after '${attrName}='`, p);
				}
				abortedToText = true;
				break
			} else {
				if (xmlStrict) {
					const err = new UnexpectedTokenError(
						data[p],
						offsetBase + p + 1,
						`Attribute '${attrName}' value must be quoted in strict XML mode`,
						errPosAt(p)
					);
					if (onError !== null) onError(err);
					throw err
				}
				const valStart = p;
				while (p < len) {
					const uc = data.charCodeAt(p);
					if (isAsciiWsCode(uc) || uc === 62 || uc === 60) break
					if (uc === 47 && isSelfCloseSlash(data, p, allowTagWhitespace)) break
					p++;
				}
				if (p >= len && isPartialChunk) {
					needMoreChunk = true;
					break
				}
				attrNames[attrCount] = attrName;
				attrValues[attrCount] = data.slice(valStart, p);
				attrHasValue[attrCount] = true;
				attrQuotes[attrCount] = null;
				attrCount++;
			}
		}

		if (needMoreChunk) {
			return pauseAt(ltIdx)
		}

		if (abortedToText) {
			if (abortedAttrPositions === null) abortedAttrPositions = new Set();
			for (let v = 0; v < visitedCount; v++) {
				abortedAttrPositions.add(visitedAttrPos[v]);
			}
			appendText("<", ltIdx);
			advanceTo(ltIdx + 1, STATE.TAG_OPEN);
			continue
		}

		flushText(ltIdx);
		handlers.onOpenTag(
			tagName,
			attrNames,
			attrValues,
			attrHasValue,
			attrQuotes,
			attrCount,
			selfClosing,
			offsetBase + ltIdx,
			offsetBase + p,
			controller
		);
		advanceTo(p, STATE.TAG_NAME);
	}

	flushText(len);
	saveStreamState();
	return len
}

/**
 * Tokenizes HTML/XML markup into a stream of structural token objects.
 *
 * @param {string} data
 * @param {object} options
 * @param {(token: object, controller: { enterRawText: (tagName: string, caseInsensitive?: boolean) => void }) => void} onToken
 */
function tokenize(data, options, onToken) {
	if (typeof options === "function") {
		onToken = options;
		options = {};
	} else if (options == null) {
		options = {};
	}
	tokenizeStream(data, options, {
		onText(value, start, end, controller) {
			onToken({ type: TOKEN.TEXT, value, start, end }, controller);
		},
		onOpenTag(name, attrNames, attrValues, attrHasValue, attrQuotes, attrCount, selfClosing, start, end, controller) {
			let attributes = EMPTY_ATTRS;
			if (attrCount > 0) {
				attributes = new Array(attrCount);
				for (let k = 0; k < attrCount; k++) {
					attributes[k] = {
						name: attrNames[k],
						value: attrValues[k],
						hasValue: attrHasValue[k],
						quote: attrQuotes[k]
					};
				}
			}
			onToken({ type: TOKEN.OPEN_TAG, name, attributes, selfClosing, start, end }, controller);
		},
		onCloseTag(name, start, end, controller) {
			onToken({ type: TOKEN.CLOSE_TAG, name, start, end }, controller);
		},
		onComment(value, start, end, controller) {
			onToken({ type: TOKEN.COMMENT, value, start, end }, controller);
		},
		onCDATA(value, start, end, controller) {
			onToken({ type: TOKEN.CDATA, value, start, end }, controller);
		},
		onXmlDecl(raw, start, end, controller) {
			onToken({ type: TOKEN.XML_DECLARATION, raw, start, end }, controller);
		},
		onPI(target, value, start, end, controller) {
			onToken({ type: TOKEN.PROCESSING_INSTRUCTION, target, value, start, end }, controller);
		},
		onDoctype(raw, start, end, controller) {
			onToken({ type: TOKEN.DOCTYPE, raw, start, end }, controller);
		}
	});
}

function hashArray(arr, toLowerCase) {
	const hash = Object.create(null);

	for (const item of arr) {
		if (toLowerCase) {
			hash[`${item}`.toLowerCase()] = true;
		} else {
			hash[`${item}`] = true;
		}
	}

	return hash
}

/**
 * Truncates all multiple-sequenced whitespace characters into a single space (U+0020) character.
 *
 * @param {string} string The string to truncate whitespace from
 * @param {boolean} includeSymbols Include symbolic images representing whitespace (passthrough arg to utils/isWhitespace.js)
 * @returns {string}
 */
function truncateWhitespace(string, includeSymbols = false) {
	if (typeof string !== "string") throw new TypeError("Expected 'string' to be a string")

	let n = "";

	for (let c of string) {
		const p = n[n.length - 1];

		if (isWhitespace(c, includeSymbols)) {
			if (p === "\u0020") continue

			n = `${n}\u0020`;
			continue
		}

		n = `${n}${c}`;
	}

	return n
}

const FOREIGN_ELEMENT_SET$1 = new Set(HTML_FOREIGN_ELEMENTS);
const INTEGRATION_POINT_SET$1 = new Set(HTML_FOREIGN_INTEGRATION_POINTS.map(name => name.toLowerCase()));

function isPlainObject(val) {
	return Object.prototype.toString.call(val) === "[object Object]"
}

function isAllWhitespace(str) {
	for (let i = 0; i < str.length; i++) {
		if (!isWhitespace(str[i])) return false
	}
	return true
}

function normalizeImplicitCloseRules(rawRules, htmlMode) {
	if (!rawRules) return null
	const normalized = Object.create(null);
	for (const [tag, spec] of Object.entries(rawRules)) {
		const key = htmlMode ? tag.toLowerCase() : tag;
		if (Array.isArray(spec)) {
			normalized[key] = {
				triggers: new Set(htmlMode ? spec.map(t => String(t).toLowerCase()) : spec.map(String)),
				barriers: null
			};
		} else if (isPlainObject(spec)) {
			const triggers = Array.isArray(spec.triggers) ? spec.triggers : [];
			const barriers = Array.isArray(spec.barriers) ? spec.barriers : null;
			normalized[key] = {
				triggers: new Set(htmlMode ? triggers.map(t => String(t).toLowerCase()) : triggers.map(String)),
				barriers: barriers
					? new Set(htmlMode ? barriers.map(b => String(b).toLowerCase()) : barriers.map(String))
					: null
			};
		}
	}
	return normalized
}

function buildImplicitCloseMap(options, htmlMode) {
	if (options.implicitClose === false) return null
	const base = htmlMode ? normalizeImplicitCloseRules(HTML_IMPLICIT_CLOSE_MAP, true) : Object.create(null);
	if (isPlainObject(options.implicitClose)) {
		const custom = normalizeImplicitCloseRules(options.implicitClose, htmlMode);
		return Object.assign(Object.create(null), base, custom)
	}
	return htmlMode ? base : null
}

function resolveEntityMode(options, htmlMode) {
	if (options.decodeEntities === "xml") return "xml"
	if (options.decodeEntities === "html") return "html"
	if (options.decodeEntities === true) return htmlMode ? "html" : "xml"
	return null
}

function setAttrSafe$1(attrs, name, value) {
	if (name === "__proto__") {
		Object.defineProperty(attrs, "__proto__", {
			value,
			enumerable: true,
			writable: true,
			configurable: true
		});
	} else {
		attrs[name] = value;
	}
}

function insertManyBeforeNode(parentNode, targetNode, nodes) {
	if (!parentNode || !targetNode || !nodes || nodes.length === 0) return
	if (targetNode.previous) {
		targetNode.previous.appendSibling(nodes);
		return
	}
	const rest = parentNode.children.slice(1);
	parentNode.children.length = 0;
	parentNode.appendChild(nodes);
	parentNode.appendChild(targetNode);
	if (rest.length > 0) parentNode.appendChild(rest);
}

/**
 * Internal shared tree builder used by both `parse()` and `StreamParser`.
 *
 * @param {object} options
 * @param {() => string} getErrData
 * @param {LocationIndex|null} locationIndex
 * @param {boolean} coalesceText
 * @returns {object}
 */
function createTreeBuilder(options = {}, getErrData = () => "", locationIndex = null, coalesceText = false) {
	if (!isPlainObject(options)) options = {};

	const htmlMode = typeof options.htmlMode === "boolean" ? options.htmlMode : false;
	const xmlStrict = typeof options.xmlStrict === "boolean" ? options.xmlStrict : false;
	const strict = xmlStrict || (typeof options.strict === "boolean" ? options.strict : false);
	const allowTagWhitespace = xmlStrict
		? false
		: typeof options.allowTagWhitespace === "boolean"
			? options.allowTagWhitespace
			: true;
	const stripBOM = typeof options.stripBOM === "boolean" ? options.stripBOM : true;
	const encoding =
		typeof options.encoding === "string" && options.encoding.trim().length > 0 ? options.encoding.trim() : null;
	const normalizeLineEndings = typeof options.normalizeLineEndings === "boolean" ? options.normalizeLineEndings : false;
	const contextTag =
		typeof options.context === "string" && options.context.trim().length > 0 ? options.context.trim() : null;
	const contextLookup = contextTag ? (htmlMode ? contextTag.toLowerCase() : contextTag) : null;

	const ignoreEmptyText = typeof options.ignoreEmptyText === "boolean" ? options.ignoreEmptyText : false;
	const ignoreComments = typeof options.ignoreComments === "boolean" ? options.ignoreComments : false;
	const ignoreCDATA = typeof options.ignoreCDATA === "boolean" ? options.ignoreCDATA : false;
	const ignoreProcessingInstructions =
		typeof options.ignoreProcessingInstructions === "boolean" ? options.ignoreProcessingInstructions : false;
	const ignoreAttributes = typeof options.ignoreAttributes === "boolean" ? options.ignoreAttributes : false;
	const trimText = typeof options.trimText === "boolean" ? options.trimText : false;
	const truncateText = typeof options.truncateText === "boolean" ? options.truncateText : false;
	const trimAttributes = typeof options.trimAttributes === "boolean" ? options.trimAttributes : false;
	const truncateAttributes = typeof options.truncateAttributes === "boolean" ? options.truncateAttributes : false;
	const trimComments = typeof options.trimComments === "boolean" ? options.trimComments : false;
	const respectXmlSpace = typeof options.respectXmlSpace === "boolean" ? options.respectXmlSpace : true;

	const entityMode = resolveEntityMode(options, htmlMode);
	const expandDtdEntities =
		typeof options.expandDtdEntities === "boolean" ? options.expandDtdEntities : entityMode !== null;

	const html5Repair = typeof options.html5Repair === "boolean" ? options.html5Repair : false;
	const adoptionAgency = typeof options.adoptionAgency === "boolean" ? options.adoptionAgency : html5Repair;
	const fosterParenting = typeof options.fosterParenting === "boolean" ? options.fosterParenting : html5Repair;
	const insertImpliedElements =
		typeof options.insertImpliedElements === "boolean" ? options.insertImpliedElements : html5Repair;
	const normalizeForeignNames =
		typeof options.normalizeForeignNames === "boolean" ? options.normalizeForeignNames : html5Repair;
	const wrapDocument = typeof options.wrapDocument === "boolean" ? options.wrapDocument : false;

	const resolveNamespaces = typeof options.resolveNamespaces === "boolean" ? options.resolveNamespaces : false;
	const trackLocations = typeof options.trackLocations === "boolean" ? options.trackLocations : false;

	const onText = typeof options.onText === "function" ? options.onText : null;
	const onAttribute = typeof options.onAttribute === "function" ? options.onAttribute : null;
	const onComment = typeof options.onComment === "function" ? options.onComment : null;
	const onCDATA = typeof options.onCDATA === "function" ? options.onCDATA : null;
	const onElement = typeof options.onElement === "function" ? options.onElement : null;
	const onSnapshot = typeof options.onSnapshot === "function" ? options.onSnapshot : null;
	const onError = typeof options.onError === "function" ? options.onError : null;

	const booleanAttributeValue =
		typeof options.booleanAttributeValue === "string" || typeof options.booleanAttributeValue === "function"
			? options.booleanAttributeValue
			: "";

	const hasCustomRaw = Array.isArray(options.rawTextElements) && options.rawTextElements.length > 0;
	const hasRawText = htmlMode || hasCustomRaw;
	const customRaw = hasCustomRaw ? hashArray(options.rawTextElements, htmlMode) : Object.create(null);
	const rawTextMap = htmlMode
		? Object.assign(Object.create(null), hashArray(HTML_RAW_TEXT_ELEMENTS, true), customRaw)
		: customRaw;

	const hasCustomVoid = Array.isArray(options.voidElements) && options.voidElements.length > 0;
	const hasVoid = htmlMode || hasCustomVoid;
	const customVoid = hasCustomVoid ? hashArray(options.voidElements, htmlMode) : Object.create(null);
	const voidMap = htmlMode
		? Object.assign(Object.create(null), hashArray(HTML_VOID_ELEMENTS, true), customVoid)
		: customVoid;

	const hasPreserveWS =
		Array.isArray(options.preserveWhitespaceElements) && options.preserveWhitespaceElements.length > 0;
	const preserveWhitespaceMap = hasPreserveWS
		? hashArray(options.preserveWhitespaceElements, htmlMode)
		: Object.create(null);

	const hasTextTransforms = trimText || truncateText || ignoreEmptyText;
	const hasAttrTransforms = trimAttributes || truncateAttributes;
	const hasNodeHooks = Boolean(onText || onComment || onCDATA || onElement);
	const hasBooleanFn = typeof booleanAttributeValue === "function";
	const useBatchedAppend = !hasNodeHooks && !fosterParenting && !adoptionAgency && !wrapDocument;

	const implicitCloseMap = buildImplicitCloseMap(options, htmlMode);
	const allBarriers = implicitCloseMap ? new Set(["template", "table", "svg", "math"]) : null;
	if (implicitCloseMap) {
		for (const rule of Object.values(implicitCloseMap)) {
			if (rule.barriers) {
				for (const b of rule.barriers) allBarriers.add(b);
			}
		}
	}

	const ctxIsForeign = Boolean(htmlMode && contextLookup !== null && FOREIGN_ELEMENT_SET$1.has(contextLookup));
	const ctxForeignRoot = ctxIsForeign ? contextLookup : null;
	const ctxIsPlaintext = Boolean(htmlMode && contextLookup === "plaintext");
	const ctxIsRawText = Boolean(contextLookup !== null && !ctxIsPlaintext && hasRawText && !ctxIsForeign && rawTextMap[contextLookup]);
	const ctxInRawNonRcdata = ctxIsPlaintext || (ctxIsRawText && !(htmlMode && HTML_RCDATA_ELEMENTS.has(contextLookup)));
	const ctxPreserveWS = ctxIsPlaintext || Boolean(contextLookup !== null && hasPreserveWS && preserveWhitespaceMap[contextLookup]);

	let initialRawContext = null;
	if (ctxIsPlaintext) {
		initialRawContext = { plaintext: true };
	} else if (ctxIsRawText) {
		initialRawContext = {
			rawTextTarget: contextTag,
			rawTextCaseInsensitive: htmlMode
		};
	}

	const doc = new virty.Node({ type: virty.Document });
	const rootNsScope = resolveNamespaces ? Object.create(null) : null;
	const stack = [
		{
			node: doc,
			lookupName: contextLookup ?? "#document",
			inForeign: ctxIsForeign,
			foreignRoot: ctxForeignRoot,
			inRawNonRcdata: ctxInRawNonRcdata,
			xmlSpacePreserve: ctxIsPlaintext,
			preserveWS: ctxPreserveWS,
			nsScope: rootNsScope,
			locRec: null,
			children: null,
			fosterBefore: null
		}
	];
	const implicitIndices = [];
	const barrierIndices = [];
	if (implicitCloseMap !== null && contextLookup !== null && (ctxIsForeign || allBarriers.has(contextLookup))) {
		barrierIndices.push(0);
	}

	const pendingLocations = trackLocations ? [] : null;
	let customEntities = null;

	// Monomorphic scratch init objects for Virty Node construction
	const textInit = { type: virty.Text, value: "" };
	const commentInit = { type: virty.Comment, value: "" };
	const cdataInit = { type: virty.CDATA, value: "" };
	const piInit = { type: virty.ProcessingInstruction, value: "" };
	const elInit = { type: virty.Element, name: "", attributes: undefined };
	const voidInit = { type: virty.VoidElement, name: "", attributes: undefined };

	let pendingTextVal = "";
	let pendingTextStart = -1;
	let pendingTextEnd = -1;
	let lazyLocIndex = null;

	function getErrPos(offset) {
		if (locationIndex) return locationIndex.positionAt(offset)
		if (onError !== null) {
			if (lazyLocIndex === null) lazyLocIndex = new LocationIndex(getErrData());
			return lazyLocIndex.positionAt(offset)
		}
		return computeLineCol(getErrData(), offset)
	}

	function reportError(err, shouldThrow = strict) {
		if (onError !== null) onError(err);
		if (shouldThrow) throw err
	}

	function addChild(frame, childNode) {
		if (!frame.node) return
		if (!useBatchedAppend) {
			frame.node.appendChild(childNode);
		} else if (frame.children === null) {
			frame.children = [childNode];
		} else {
			frame.children.push(childNode);
		}
	}

	function recordLocation(node, start, end, openTagEnd) {
		if (!trackLocations || !node) return
		const rec = { node, start, end };
		if (openTagEnd !== undefined) rec.openTagEnd = openTagEnd;
		pendingLocations.push(rec);
	}

	function findFosterTableIndex() {
		const top = stack[stack.length - 1];
		if (!fosterParenting || !TABLE_FOSTER_CONTAINERS.has(top.lookupName)) return -1
		for (let s = stack.length - 1; s >= 1; s--) {
			if (stack[s].lookupName === "table") {
				if (stack[s].node !== null && stack[s - 1].node !== null) return s
				return -1
			}
		}
		return -1
	}

	function fosterNode(tableIdx, node) {
		const tableFrame = stack[tableIdx];
		if (!hasNodeHooks) {
			if (tableFrame.fosterBefore === null) {
				tableFrame.fosterBefore = [node];
			} else {
				tableFrame.fosterBefore.push(node);
			}
		} else {
			insertManyBeforeNode(stack[tableIdx - 1].node, tableFrame.node, [node]);
		}
	}

	function truncateStack(newLen, closeEnd) {
		if (useBatchedAppend) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				const f = stack[s];
				if (f.children !== null && f.node !== null) {
					f.node.appendChild(f.children);
				}
			}
		}
		if (fosterParenting) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				const f = stack[s];
				if (f.fosterBefore !== null && f.node !== null && s - 1 >= 0 && stack[s - 1].node !== null) {
					insertManyBeforeNode(stack[s - 1].node, f.node, f.fosterBefore);
				}
			}
		}
		if (trackLocations) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				const f = stack[s];
				if (f.locRec !== null) {
					f.locRec.end = closeEnd;
					pendingLocations.push(f.locRec);
				}
			}
		}
		stack.length = newLen;
		while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= newLen) {
			implicitIndices.pop();
		}
		while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= newLen) {
			barrierIndices.pop();
		}
	}

	function shouldCloseImplicitly(incomingLookupName, atOffset) {
		if (!implicitCloseMap || implicitIndices.length === 0) return
		let changed = true;
		while (changed && implicitIndices.length > 0) {
			changed = false;
			if (stack[stack.length - 1].inForeign) break
			for (let idxPos = implicitIndices.length - 1; idxPos >= 0; idxPos--) {
				const s = implicitIndices[idxPos];
				const frame = stack[s];
				if (frame.inForeign) break
				const rule = implicitCloseMap[frame.lookupName];

				let hardBlocked = false;
				let ruleBlocked = false;
				for (let bPos = barrierIndices.length - 1; bPos >= 0; bPos--) {
					const bIdx = barrierIndices[bPos];
					if (bIdx <= s) break
					const bFrame = stack[bIdx];
					if (
						bFrame.inForeign ||
						bFrame.lookupName === "template" ||
						bFrame.lookupName === "table" ||
						bFrame.lookupName === "svg" ||
						bFrame.lookupName === "math"
					) {
						hardBlocked = true;
						break
					}
					if (rule && rule.barriers && rule.barriers.has(bFrame.lookupName)) {
						ruleBlocked = true;
					}
				}
				if (hardBlocked) break

				if (!ruleBlocked && rule && rule.triggers.has(incomingLookupName)) {
					truncateStack(s, atOffset);
					changed = true;
					break
				}
			}
		}
	}

	function canAutoCloseRange(fromTopIdx, downToIdxExclusive) {
		if (implicitCloseMap === null) return false
		for (let k = fromTopIdx; k > downToIdxExclusive; k--) {
			const frame = stack[k];
			if (frame.inForeign) return false
			const isImplicit =
				Boolean(implicitCloseMap[frame.lookupName]) ||
				(htmlMode && (frame.lookupName === "body" || frame.lookupName === "head"));
			if (!isImplicit) return false
		}
		return true
	}

	function emitTextNode(value, start, end) {
		const top = stack[stack.length - 1];
		if (!top.node) return

		let val = value;
		if (entityMode !== null && !top.inRawNonRcdata) {
			val = decodeEntities(val, entityMode, customEntities);
		}

		if (xmlStrict && top === stack[0] && contextLookup === null && !isAllWhitespace(val)) {
			reportError(
				new UnexpectedTokenError(
					val.trim()[0] ?? val[0],
					start + 1,
					"Character data is not allowed at Document root in strict XML mode",
					getErrPos(start)
				),
				true
			);
		}

		if (onText) {
			val = onText(val, { parent: top.node });
			if (val === null) return
			if (typeof val !== "string") throw new TypeError("Expected the result of 'onText' to be a string")
		}

		if (hasTextTransforms && !top.xmlSpacePreserve && !top.preserveWS) {
			if (trimText) val = val.trim();
			if (truncateText) val = truncateWhitespace(val);
			if (ignoreEmptyText && isAllWhitespace(val)) return
		}

		textInit.value = val;
		const tNode = new virty.Node(textInit);
		recordLocation(tNode, start, end);

		const fosterTableIdx = findFosterTableIndex();
		if (fosterTableIdx !== -1 && !isAllWhitespace(val)) {
			fosterNode(fosterTableIdx, tNode);
			return
		}

		addChild(top, tNode);
	}

	function flushPendingText() {
		if (!coalesceText || pendingTextStart === -1) return
		const val = pendingTextVal;
		const s = pendingTextStart;
		const e = pendingTextEnd;
		pendingTextVal = "";
		pendingTextStart = -1;
		pendingTextEnd = -1;
		emitTextNode(val, s, e);
	}

	const handlers = {
		onXmlDecl(raw, start) {
			flushPendingText();
			doc.setXmlDeclaration(parseXmlDeclaration(raw, { strict, startIndex: start, onError }));
		},

		onDoctype(raw, start) {
			flushPendingText();
			const decl = parseDoctypeDeclaration(raw, { strict, startIndex: start, onError });
			doc.setDoctypeDeclaration(decl);
			if (expandDtdEntities && decl.internalSubset) {
				for (const rule of decl.internalSubset) {
					if (
						virty.EntityDeclaration.isEntityDeclaration(rule) &&
						rule.isInternal &&
						!rule.isParameterEntityDeclaration &&
						rule.name &&
						typeof rule.value === "string"
					) {
						if (customEntities === null) customEntities = Object.create(null);
						customEntities[rule.name] = rule.value;
					}
				}
			}
		},

		onPI(target, value, start, end) {
			flushPendingText();
			const top = stack[stack.length - 1];
			if (ignoreProcessingInstructions || !top.node) return
			piInit.value = value;
			const piNode = new virty.Node(piInit);
			if (target && target.trim().length > 0) {
				piNode.setName(target);
			}
			recordLocation(piNode, start, end);
			addChild(top, piNode);
		},

		onComment(value, start, end) {
			flushPendingText();
			const top = stack[stack.length - 1];
			if (ignoreComments || !top.node) return
			let val = trimComments ? value.trim() : value;
			if (onComment) {
				val = onComment(val, { parent: top.node });
				if (val === null) return
				if (typeof val !== "string") throw new TypeError("Expected the result of 'onComment' to be a string")
			}
			commentInit.value = val;
			const cNode = new virty.Node(commentInit);
			recordLocation(cNode, start, end);
			addChild(top, cNode);
		},

		onCDATA(value, start, end) {
			flushPendingText();
			const top = stack[stack.length - 1];
			if (ignoreCDATA || !top.node) return
			let val = value;
			if (onCDATA) {
				val = onCDATA(val, { parent: top.node });
				if (val === null) return
				if (typeof val !== "string") throw new TypeError("Expected the result of 'onCDATA' to be a string")
			}
			cdataInit.value = val;
			const cdNode = new virty.Node(cdataInit);
			recordLocation(cdNode, start, end);
			addChild(top, cdNode);
		},

		onText(value, start, end) {
			if (coalesceText) {
				if (pendingTextStart === -1) {
					pendingTextVal = value;
					pendingTextStart = start;
					pendingTextEnd = end;
				} else {
					pendingTextVal += value;
					pendingTextEnd = end;
				}
				return
			}
			emitTextNode(value, start, end);
		},

		onOpenTag(name, attrNames, attrValues, attrHasValue, attrQuotes, attrCount, selfClosing, start, end, controller) {
			flushPendingText();
			const top = stack[stack.length - 1];
			const parentInForeign = top.inForeign;
			const lookupName = htmlMode ? name.toLowerCase() : name;

			let tagName;
			if (htmlMode) {
				if (parentInForeign) {
					if (normalizeForeignNames && top.foreignRoot === "svg") {
						tagName = SVG_TAG_ADJUSTMENTS[lookupName] ?? name;
					} else {
						tagName = name;
					}
				} else {
					tagName = lookupName;
				}
			} else {
				tagName = name;
			}

			if (!tagName.trim().length) {
				if (strict || onError !== null) {
					reportError(new UnexpectedTokenError(name, start + 1, "Invalid whitespace-only tag name", getErrPos(start)));
				}
				return
			}

			const isForeignRoot = htmlMode && !parentInForeign && FOREIGN_ELEMENT_SET$1.has(lookupName);
			const activeForeignRoot = isForeignRoot ? lookupName : top.foreignRoot;
			const preserveAttrCase = parentInForeign || isForeignRoot;

			if (!parentInForeign && implicitCloseMap !== null) {
				shouldCloseImplicitly(lookupName, start);
			}

			let currentTop = stack[stack.length - 1];
			if (insertImpliedElements && htmlMode && !parentInForeign && currentTop.lookupName === "table" && lookupName === "tr") {
				const tbodyNode = new virty.Node({ type: virty.Element, name: "tbody" });
				addChild(currentTop, tbodyNode);
				const tbodyIdx = stack.length;
				stack.push({
					node: tbodyNode,
					lookupName: "tbody",
					inForeign: false,
					foreignRoot: null,
					inRawNonRcdata: false,
					xmlSpacePreserve: currentTop.xmlSpacePreserve,
					preserveWS: currentTop.preserveWS,
					nsScope: currentTop.nsScope,
					locRec: trackLocations ? { node: tbodyNode, start, openTagEnd: start, end: start } : null,
					children: null,
					fosterBefore: null
				});
				if (implicitCloseMap !== null && implicitCloseMap.tbody) {
					implicitIndices.push(tbodyIdx);
				}
				currentTop = stack[stack.length - 1];
			}

			let attrs;
			let hasAttrs = false;
			let xmlSpaceAttr;

			if (attrCount > 0) {
				if (!ignoreAttributes) {
					attrs = {};
					for (let k = 0; k < attrCount; k++) {
						const rawName = attrNames[k];
						let attrName;
						if (htmlMode) {
							if (preserveAttrCase) {
								if (normalizeForeignNames) {
									const lowerA = rawName.toLowerCase();
									attrName =
										activeForeignRoot === "svg"
											? (SVG_ATTR_ADJUSTMENTS[lowerA] ?? rawName)
											: activeForeignRoot === "math"
												? (MATHML_ATTR_ADJUSTMENTS[lowerA] ?? rawName)
												: rawName;
								} else {
									attrName = rawName;
								}
							} else {
								attrName = rawName.toLowerCase();
							}
						} else {
							attrName = rawName;
						}

						if (!attrName.trim().length) {
							if (strict || onError !== null) {
								reportError(
									new UnexpectedTokenError(
										rawName,
										start + 1,
										"Invalid whitespace-only attribute name",
										getErrPos(start)
									)
								);
							}
							continue
						}

						if (xmlStrict && Object.hasOwn(attrs, attrName)) {
							reportError(
								new UnexpectedTokenError(
									attrName,
									start + 1,
									`Duplicate attribute '${attrName}' on <${tagName}> in strict XML mode`,
									getErrPos(start)
								),
								true
							);
						}

						let attrVal;
						if (attrHasValue[k]) {
							attrVal = entityMode !== null ? decodeEntities(attrValues[k], entityMode, customEntities) : attrValues[k];
						} else {
							attrVal = hasBooleanFn
								? (() => {
										const r = booleanAttributeValue(attrName, tagName);
										return r === undefined || r === null ? "" : String(r)
									})()
								: booleanAttributeValue;
						}

						if (hasAttrTransforms) {
							if (trimAttributes) attrVal = attrVal.trim();
							if (truncateAttributes) attrVal = truncateWhitespace(attrVal);
						}

						if (onAttribute) {
							const hookRes = onAttribute(attrName, attrVal, {
								name: tagName,
								attributes: { ...attrs }
							});
							if (hookRes === null) continue
							if (
								Array.isArray(hookRes) &&
								typeof hookRes[0] === "string" &&
								hookRes[0].trim().length > 0 &&
								(typeof hookRes[1] === "string" ||
									typeof hookRes[1] === "number" ||
									typeof hookRes[1] === "boolean")
							) {
								attrName = hookRes[0];
								attrVal = String(hookRes[1]);
							}
						}

						setAttrSafe$1(attrs, attrName, attrVal);
						hasAttrs = true;
						if (respectXmlSpace && attrName === "xml:space") xmlSpaceAttr = attrVal;
					}
				} else if (respectXmlSpace) {
					for (let k = 0; k < attrCount; k++) {
						if (attrNames[k] === "xml:space" && attrHasValue[k]) xmlSpaceAttr = attrValues[k];
					}
				}
			}

			const isPlaintext = htmlMode && !parentInForeign && lookupName === "plaintext";
			const isRawText = !isPlaintext && hasRawText && !parentInForeign && Boolean(rawTextMap[lookupName]);
			const isVoid = !isPlaintext && hasVoid && !isRawText && !parentInForeign && Boolean(voidMap[lookupName]);

			let elNode;
			if (isVoid) {
				voidInit.name = tagName;
				voidInit.attributes = hasAttrs ? attrs : undefined;
				elNode = new virty.Node(voidInit);
			} else {
				elInit.name = tagName;
				elInit.attributes = hasAttrs ? attrs : undefined;
				elNode = new virty.Node(elInit);
			}

			if (onElement) {
				const hookNode = onElement(elNode, { parent: currentTop.node, selfClosing });
				if (hookNode === null) {
					elNode = null;
				} else if (virty.Node.isNode(hookNode)) {
					elNode = hookNode;
				}
			}

			let nextNsScope = currentTop.nsScope;
			if (resolveNamespaces && elNode !== null) {
				const nsRes = resolveElementNamespaces(
					tagName,
					hasAttrs ? attrs : undefined,
					currentTop.nsScope,
					strict,
					start,
					strict || onError !== null ? () => getErrPos(start) : null,
					onError
				);
				nextNsScope = nsRes.scope;
				setNamespace(elNode, nsRes.info);
			}

			const fosterTableIdx = elNode !== null && !TABLE_VALID_CHILDREN.has(lookupName) ? findFosterTableIndex() : -1;
			if (elNode !== null) {
				if (fosterTableIdx !== -1) {
					fosterNode(fosterTableIdx, elNode);
				} else {
					addChild(currentTop, elNode);
				}
			}

			if (isPlaintext) {
				const locRec = trackLocations && elNode ? { node: elNode, start, openTagEnd: end, end } : null;
				stack.push({
					node: elNode,
					lookupName,
					inForeign: false,
					foreignRoot: null,
					inRawNonRcdata: true,
					xmlSpacePreserve: true,
					preserveWS: true,
					nsScope: nextNsScope,
					locRec,
					children: null,
					fosterBefore: null
				});
				controller.enterPlaintext();
				return
			}

			if (isVoid || selfClosing) {
				recordLocation(elNode, start, end, end);
				return
			}

			let childInForeign = parentInForeign;
			let childForeignRoot = activeForeignRoot;
			if (htmlMode) {
				if (isForeignRoot) {
					childInForeign = true;
					childForeignRoot = lookupName;
				} else if (parentInForeign && INTEGRATION_POINT_SET$1.has(lookupName)) {
					childInForeign = false;
					childForeignRoot = null;
				}
			}

			let xmlSpacePreserve = currentTop.xmlSpacePreserve;
			if (respectXmlSpace && xmlSpaceAttr !== undefined) {
				const normalizedSpace = xmlSpaceAttr.trim().toLowerCase();
				if (normalizedSpace === "preserve") xmlSpacePreserve = true;
				else if (normalizedSpace === "default") xmlSpacePreserve = false;
			}

			const preserveWS = currentTop.preserveWS || (hasPreserveWS && Boolean(preserveWhitespaceMap[lookupName]));
			const inRawNonRcdata = isRawText && !(htmlMode && HTML_RCDATA_ELEMENTS.has(lookupName));
			const locRec = trackLocations && elNode ? { node: elNode, start, openTagEnd: end, end } : null;

			const newIdx = stack.length;
			stack.push({
				node: elNode,
				lookupName,
				inForeign: childInForeign,
				foreignRoot: childForeignRoot,
				inRawNonRcdata,
				xmlSpacePreserve,
				preserveWS,
				nsScope: nextNsScope,
				locRec,
				children: null,
				fosterBefore: null
			});
			if (implicitCloseMap !== null) {
				if (!childInForeign && implicitCloseMap[lookupName]) {
					implicitIndices.push(newIdx);
				}
				if (childInForeign || allBarriers.has(lookupName)) {
					barrierIndices.push(newIdx);
				}
			}

			if (isRawText) {
				controller.enterRawText(tagName, htmlMode && !parentInForeign);
			}
		},

		onCloseTag(name, start, end) {
			flushPendingText();
			const top = stack[stack.length - 1];
			const closeLookup = htmlMode ? name.toLowerCase() : name;

			if (stack.length > 1 && top.lookupName === closeLookup) {
				truncateStack(stack.length - 1, end);
				return
			}

			if (hasVoid && !top.inForeign && voidMap[closeLookup] && (!hasRawText || !rawTextMap[closeLookup])) {
				let onStack = false;
				for (let s = stack.length - 1; s >= 1; s--) {
					if (stack[s].lookupName === closeLookup) {
						onStack = true;
						break
					}
				}
				if (!onStack) {
					if (strict || onError !== null) {
						reportError(
							new UnmatchedClosingTag(
								start + 1,
								`Unexpected closing tag </${name}> for void element`,
								getErrPos(start)
							)
						);
					}
					return
				}
			}

			let matchIdx = -1;
			for (let s = stack.length - 1; s >= 1; s--) {
				if (stack[s].lookupName === closeLookup) {
					matchIdx = s;
					break
				}
			}

			if (strict) {
				if (matchIdx !== -1 && canAutoCloseRange(stack.length - 1, matchIdx)) {
					truncateStack(matchIdx, end);
					return
				}

				const expected = stack.length > 1 ? stack[stack.length - 1].node?.name : (contextTag ?? "Document");
				reportError(
					new UnmatchedClosingTag(
						start + 1,
						`Expected closing tag for <${expected}>, instead found </${name}>`,
						getErrPos(start)
					),
					true
				);
			}

			if (onError !== null) {
				if (matchIdx === -1) {
					reportError(
						new UnmatchedClosingTag(start + 1, `Unmatched closing tag </${name}>`, getErrPos(start)),
						false
					);
				} else if (!canAutoCloseRange(stack.length - 1, matchIdx)) {
					const expected = stack[stack.length - 1].node?.name ?? stack[stack.length - 1].lookupName;
					reportError(
						new UnmatchedClosingTag(
							start + 1,
							`Expected closing tag for <${expected}>, instead found </${name}>`,
							getErrPos(start)
						),
						false
					);
				}
			}

			if (matchIdx !== -1) {
				let reopenedFormatting = null;
				if (adoptionAgency && matchIdx < stack.length - 1) {
					const tagCounts = Object.create(null);
					for (let k = stack.length - 1; k > matchIdx; k--) {
						const frame = stack[k];
						if (!frame.inForeign && frame.node && HTML_FORMATTING_ELEMENTS.has(frame.lookupName)) {
							const count = tagCounts[frame.lookupName] ?? 0;
							if (count >= 3) continue
							tagCounts[frame.lookupName] = count + 1;
							if (reopenedFormatting === null) reopenedFormatting = [];
							reopenedFormatting.push(frame);
							if (reopenedFormatting.length >= 8) break
						}
					}
					if (reopenedFormatting !== null) reopenedFormatting.reverse();
				}

				truncateStack(matchIdx, end);

				if (reopenedFormatting !== null) {
					for (let r = 0; r < reopenedFormatting.length; r++) {
						const fmt = reopenedFormatting[r];
						const fmtAttrs = fmt.node.attributes;
						const hasFmtAttrs = Object.keys(fmtAttrs).length > 0;
						const clone = new virty.Node({
							type: virty.Element,
							name: fmt.node.name,
							attributes: hasFmtAttrs ? fmtAttrs : undefined
						});
						const parentFrame = stack[stack.length - 1];
						addChild(parentFrame, clone);
						stack.push({
							node: clone,
							lookupName: fmt.lookupName,
							inForeign: fmt.inForeign,
							foreignRoot: fmt.foreignRoot,
							inRawNonRcdata: false,
							xmlSpacePreserve: fmt.xmlSpacePreserve,
							preserveWS: fmt.preserveWS,
							nsScope: parentFrame.nsScope,
							locRec: trackLocations ? { node: clone, start: end, openTagEnd: end, end } : null,
							children: null,
							fosterBefore: null
						});
					}
				}
			}
		}
	};

	function finish(totalLen) {
		flushPendingText();

		if ((strict || onError !== null) && stack.length > 1) {
			const unclosed = stack[stack.length - 1].node?.name ?? stack[stack.length - 1].lookupName;
			reportError(new UnmatchedClosingTag(totalLen, `Unexpected end of input: unclosed element <${unclosed}>`));
		}

		if (useBatchedAppend) {
			for (let s = stack.length - 1; s >= 0; s--) {
				const f = stack[s];
				if (f.children !== null && f.node !== null) {
					f.node.appendChild(f.children);
				}
			}
		}

		if (fosterParenting) {
			for (let s = stack.length - 1; s >= 1; s--) {
				const f = stack[s];
				if (f.fosterBefore !== null && f.node !== null && stack[s - 1].node !== null) {
					insertManyBeforeNode(stack[s - 1].node, f.node, f.fosterBefore);
				}
			}
		}

		if (xmlStrict && contextLookup === null) {
			let rootElementCount = 0;
			for (const child of doc.children) {
				if (virty.Node.isElement(child)) rootElementCount++;
			}
			if (rootElementCount !== 1) {
				reportError(
					new UnexpectedTokenError(
						"EOF",
						totalLen,
						`Expected exactly 1 root element in strict XML mode, found ${rootElementCount}`
					),
					true
				);
			}
		}

		if (wrapDocument) {
			wrapInHtmlDocument(doc);
		}

		if (trackLocations) {
			for (let s = stack.length - 1; s >= 1; s--) {
				const f = stack[s];
				if (f.locRec !== null) {
					f.locRec.end = totalLen;
					pendingLocations.push(f.locRec);
				}
			}
			const idx = locationIndex ?? new LocationIndex(getErrData());
			for (let i = 0; i < pendingLocations.length; i++) {
				const rec = pendingLocations[i];
				setLocation(rec.node, idx.resolve(rec));
			}
		}

		return doc
	}

	return {
		doc,
		handlers,
		finish,
		encoding,
		normalizeLineEndings,
		stripBOM,
		initialRawContext,
		tokenizerOptions: {
			strict,
			xmlStrict,
			htmlMode,
			allowTagWhitespace,
			stripBOM: false,
			onSnapshot,
			onError,
			getErrPos: locationIndex ? offset => locationIndex.positionAt(offset) : null
		}
	}
}

const textDecoderCache = new Map();

function getStatelessDecoder(encoding, stripBOM) {
	const key = `${encoding}\0${stripBOM ? "1" : "0"}`;
	let decoder = textDecoderCache.get(key);
	if (decoder === undefined) {
		decoder = new TextDecoder(encoding, { ignoreBOM: !stripBOM });
		textDecoderCache.set(key, decoder);
	}
	return decoder
}

function toUint8Array(data) {
	if (data instanceof Uint8Array) return data
	if (data instanceof ArrayBuffer) return new Uint8Array(data)
	if (ArrayBuffer.isView(data)) {
		return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
	}
	return null
}

/**
 * Normalizes CRLF (`\r\n`) and standalone CR (`\r`) line endings to LF (`\n`).
 * Returns the original string untouched on the fast path when no `\r` is present.
 * @param {string} str
 * @returns {string}
 */
function normalizeLineEndingsStr(str) {
	if (str.indexOf("\r") === -1) return str
	return str.replace(/\r\n?/g, "\n")
}

/**
 * Inspects leading bytes for a UTF-8, UTF-16LE, or UTF-16BE Byte Order Mark.
 * @param {Uint8Array} bytes
 * @returns {{ encoding: string, bomLength: number } | null}
 */
function detectBomEncoding(bytes) {
	if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
		return { encoding: "utf-8", bomLength: 3 }
	}
	if (bytes.length >= 2) {
		if (bytes[0] === 0xff && bytes[1] === 0xfe) {
			return { encoding: "utf-16le", bomLength: 2 }
		}
		if (bytes[0] === 0xfe && bytes[1] === 0xff) {
			return { encoding: "utf-16be", bomLength: 2 }
		}
	}
	return null
}

/**
 * Decodes a string, Buffer, Uint8Array, ArrayBuffer, or TypedArray view into a JS string.
 * Auto-detects UTF-8 / UTF-16LE / UTF-16BE BOMs when `encoding` is omitted.
 * @param {string | ArrayBuffer | ArrayBufferView} data
 * @param {string | null} [encoding=null]
 * @param {boolean} [stripBOM=true]
 * @returns {string}
 */
function decodeBuffer(data, encoding = null, stripBOM = true) {
	if (typeof data === "string") {
		if (stripBOM && data.charCodeAt(0) === 0xfeff) {
			return data.slice(1)
		}
		return data
	}

	const bytes = toUint8Array(data);
	if (bytes === null) {
		return String(data)
	}

	let resolvedEncoding = encoding && encoding !== "auto" ? encoding : null;
	if (resolvedEncoding === null) {
		const bom = detectBomEncoding(bytes);
		resolvedEncoding = bom !== null ? bom.encoding : "utf-8";
	}

	return getStatelessDecoder(resolvedEncoding, stripBOM).decode(bytes)
}

/**
 * Creates a stateful chunk decoder for streaming string and binary inputs,
 * supporting split BOM sequences and split multi-byte characters across chunks.
 * @param {string | null} [encoding=null]
 * @param {boolean} [stripBOM=true]
 */
function createChunkDecoder(encoding = null, stripBOM = true) {
	const explicitEncoding = encoding && encoding !== "auto" ? encoding : null;
	let decoder = explicitEncoding !== null
		? new TextDecoder(explicitEncoding, { ignoreBOM: !stripBOM })
		: null;
	let bomBuf = null;
	let bomBytesSeen = 0;
	let sawStringFirstChunk = false;

	function resolveFromPendingBytes() {
		const bom = detectBomEncoding(bomBuf);
		const detected = bom !== null ? bom.encoding : "utf-8";
		decoder = new TextDecoder(detected, { ignoreBOM: !stripBOM });
		const pending = bomBuf;
		bomBuf = null;
		return decoder.decode(pending, { stream: true })
	}

	return {
		/**
		 * @param {string | ArrayBuffer | ArrayBufferView} chunk
		 * @returns {string}
		 */
		decode(chunk) {
			if (typeof chunk === "string") {
				if (!chunk.length) return ""
				if (!sawStringFirstChunk) {
					sawStringFirstChunk = true;
					if (decoder === null && bomBuf === null) {
						// String chunks already established the stream start; avoid re-sniffing BOM on later binary chunks.
						decoder = new TextDecoder(explicitEncoding ?? "utf-8", { ignoreBOM: true });
					}
					if (stripBOM && chunk.charCodeAt(0) === 0xfeff) {
						return chunk.slice(1)
					}
				}
				return chunk
			}

			const bytes = toUint8Array(chunk);
			if (bytes === null) return String(chunk)
			if (bytes.length === 0) return ""

			if (decoder !== null) {
				return decoder.decode(bytes, { stream: true })
			}

			// Accumulate up to 3 leading bytes when sniffing for a BOM across small chunks.
			if (bomBuf === null) {
				const b0 = bytes[0];
				if (b0 !== 0xef && b0 !== 0xff && b0 !== 0xfe) {
					decoder = new TextDecoder("utf-8", { ignoreBOM: !stripBOM });
					return decoder.decode(bytes, { stream: true })
				}
				bomBuf = bytes.slice();
				bomBytesSeen = bomBuf.length;
			} else {
				const combined = new Uint8Array(bomBytesSeen + bytes.length);
				combined.set(bomBuf, 0);
				combined.set(bytes, bomBytesSeen);
				bomBuf = combined;
				bomBytesSeen = combined.length;
			}

			const b0 = bomBuf[0];
			if (b0 === 0xff || b0 === 0xfe) {
				if (bomBytesSeen < 2) return ""
				return resolveFromPendingBytes()
			}
			// b0 === 0xEF -> need 3 bytes to confirm UTF-8 BOM
			if (bomBytesSeen < 3) return ""
			return resolveFromPendingBytes()
		},

		/**
		 * Flushes any buffered BOM bytes or incomplete multi-byte trailing sequence.
		 * @returns {string}
		 */
		flush() {
			let out = "";
			if (decoder === null && bomBuf !== null) {
				out += resolveFromPendingBytes();
			}
			if (decoder !== null) {
				out += decoder.decode();
			}
			return out
		}
	}
}

const FOREIGN_ELEMENT_SET = new Set(HTML_FOREIGN_ELEMENTS);
const INTEGRATION_POINT_SET = new Set(HTML_FOREIGN_INTEGRATION_POINTS.map(name => name.toLowerCase()));

function setAttrSafe(attrs, name, value) {
	if (name === "__proto__") {
		Object.defineProperty(attrs, "__proto__", {
			value,
			enumerable: true,
			writable: true,
			configurable: true
		});
	} else {
		attrs[name] = value;
	}
}

/**
 * Creates a DOM-less SAX event runner backed directly by `tokenizeStream` with
 * zero Virty element/text node allocations.
 *
 * @param {object} [userHandlers]
 * @param {object} [options]
 * @param {() => string} [getErrData]
 * @param {LocationIndex|null} [locationIndex]
 * @param {boolean} [coalesceText]
 * @returns {object}
 */
function createEventRunner(
	userHandlers = {},
	options = {},
	getErrData = () => "",
	locationIndex = null,
	coalesceText = false
) {
	if (!isPlainObject(userHandlers)) userHandlers = {};
	if (!isPlainObject(options)) options = {};

	const htmlMode = typeof options.htmlMode === "boolean" ? options.htmlMode : false;
	const xmlStrict = typeof options.xmlStrict === "boolean" ? options.xmlStrict : false;
	const strict = xmlStrict || (typeof options.strict === "boolean" ? options.strict : false);
	const allowTagWhitespace = xmlStrict
		? false
		: typeof options.allowTagWhitespace === "boolean"
			? options.allowTagWhitespace
			: true;
	const stripBOM = typeof options.stripBOM === "boolean" ? options.stripBOM : true;
	const encoding =
		typeof options.encoding === "string" && options.encoding.trim().length > 0 ? options.encoding.trim() : null;
	const normalizeLineEndings = typeof options.normalizeLineEndings === "boolean" ? options.normalizeLineEndings : false;
	const contextTag =
		typeof options.context === "string" && options.context.trim().length > 0 ? options.context.trim() : null;
	const contextLookup = contextTag ? (htmlMode ? contextTag.toLowerCase() : contextTag) : null;

	const ignoreEmptyText = typeof options.ignoreEmptyText === "boolean" ? options.ignoreEmptyText : false;
	const ignoreComments = typeof options.ignoreComments === "boolean" ? options.ignoreComments : false;
	const ignoreCDATA = typeof options.ignoreCDATA === "boolean" ? options.ignoreCDATA : false;
	const ignoreProcessingInstructions =
		typeof options.ignoreProcessingInstructions === "boolean" ? options.ignoreProcessingInstructions : false;
	const ignoreAttributes = typeof options.ignoreAttributes === "boolean" ? options.ignoreAttributes : false;
	const trimText = typeof options.trimText === "boolean" ? options.trimText : false;
	const truncateText = typeof options.truncateText === "boolean" ? options.truncateText : false;
	const trimAttributes = typeof options.trimAttributes === "boolean" ? options.trimAttributes : false;
	const truncateAttributes = typeof options.truncateAttributes === "boolean" ? options.truncateAttributes : false;
	const trimComments = typeof options.trimComments === "boolean" ? options.trimComments : false;
	const respectXmlSpace = typeof options.respectXmlSpace === "boolean" ? options.respectXmlSpace : true;
	const normalizeForeignNames =
		typeof options.normalizeForeignNames === "boolean"
			? options.normalizeForeignNames
			: Boolean(options.html5Repair);

	const entityMode = resolveEntityMode(options, htmlMode);
	const expandDtdEntities =
		typeof options.expandDtdEntities === "boolean" ? options.expandDtdEntities : entityMode !== null;

	const booleanAttributeValue =
		typeof options.booleanAttributeValue === "string" || typeof options.booleanAttributeValue === "function"
			? options.booleanAttributeValue
			: "";

	const onOpenTagCb = typeof userHandlers.onOpenTag === "function" ? userHandlers.onOpenTag : null;
	const onCloseTagCb = typeof userHandlers.onCloseTag === "function" ? userHandlers.onCloseTag : null;
	const onTextCb = typeof userHandlers.onText === "function" ? userHandlers.onText : null;
	const onCommentCb = typeof userHandlers.onComment === "function" ? userHandlers.onComment : null;
	const onCDATACb = typeof userHandlers.onCDATA === "function" ? userHandlers.onCDATA : null;
	const onPICb =
		typeof userHandlers.onProcessingInstruction === "function" ? userHandlers.onProcessingInstruction : null;
	const onXmlDeclCb = typeof userHandlers.onXmlDeclaration === "function" ? userHandlers.onXmlDeclaration : null;
	const onDoctypeCb = typeof userHandlers.onDoctype === "function" ? userHandlers.onDoctype : null;
	const onEndCb = typeof userHandlers.onEnd === "function" ? userHandlers.onEnd : null;
	const onSnapshot = typeof options.onSnapshot === "function" ? options.onSnapshot : null;

	const handlerOnError = typeof userHandlers.onError === "function" ? userHandlers.onError : null;
	const optionOnError = typeof options.onError === "function" ? options.onError : null;
	const onError =
		handlerOnError && optionOnError && handlerOnError !== optionOnError
			? err => {
					handlerOnError(err);
					optionOnError(err);
				}
			: (handlerOnError ?? optionOnError);

	const hasCustomRaw = Array.isArray(options.rawTextElements) && options.rawTextElements.length > 0;
	const hasRawText = htmlMode || hasCustomRaw;
	const customRaw = hasCustomRaw ? hashArray(options.rawTextElements, htmlMode) : Object.create(null);
	const rawTextMap = htmlMode
		? Object.assign(Object.create(null), hashArray(HTML_RAW_TEXT_ELEMENTS, true), customRaw)
		: customRaw;

	const hasCustomVoid = Array.isArray(options.voidElements) && options.voidElements.length > 0;
	const hasVoid = htmlMode || hasCustomVoid;
	const customVoid = hasCustomVoid ? hashArray(options.voidElements, htmlMode) : Object.create(null);
	const voidMap = htmlMode
		? Object.assign(Object.create(null), hashArray(HTML_VOID_ELEMENTS, true), customVoid)
		: customVoid;

	const hasPreserveWS =
		Array.isArray(options.preserveWhitespaceElements) && options.preserveWhitespaceElements.length > 0;
	const preserveWhitespaceMap = hasPreserveWS
		? hashArray(options.preserveWhitespaceElements, htmlMode)
		: Object.create(null);

	const hasTextTransforms = trimText || truncateText || ignoreEmptyText;
	const hasAttrTransforms = trimAttributes || truncateAttributes;
	const hasBooleanFn = typeof booleanAttributeValue === "function";

	const implicitCloseMap = buildImplicitCloseMap(options, htmlMode);
	const allBarriers = implicitCloseMap ? new Set(["template", "table", "svg", "math"]) : null;
	if (implicitCloseMap) {
		for (const rule of Object.values(implicitCloseMap)) {
			if (rule.barriers) {
				for (const b of rule.barriers) allBarriers.add(b);
			}
		}
	}

	const ctxIsForeign = Boolean(htmlMode && contextLookup !== null && FOREIGN_ELEMENT_SET.has(contextLookup));
	const ctxForeignRoot = ctxIsForeign ? contextLookup : null;
	const ctxIsPlaintext = Boolean(htmlMode && contextLookup === "plaintext");
	const ctxIsRawText = Boolean(
		contextLookup !== null && !ctxIsPlaintext && hasRawText && !ctxIsForeign && rawTextMap[contextLookup]
	);
	const ctxInRawNonRcdata = ctxIsPlaintext || (ctxIsRawText && !(htmlMode && HTML_RCDATA_ELEMENTS.has(contextLookup)));
	const ctxPreserveWS =
		ctxIsPlaintext || Boolean(contextLookup !== null && hasPreserveWS && preserveWhitespaceMap[contextLookup]);

	let initialRawContext = null;
	if (ctxIsPlaintext) {
		initialRawContext = { plaintext: true };
	} else if (ctxIsRawText) {
		initialRawContext = {
			rawTextTarget: contextTag,
			rawTextCaseInsensitive: htmlMode
		};
	}

	const stack = [
		{
			name: contextTag ?? "#document",
			lookupName: contextLookup ?? "#document",
			inForeign: ctxIsForeign,
			foreignRoot: ctxForeignRoot,
			inRawNonRcdata: ctxInRawNonRcdata,
			xmlSpacePreserve: ctxIsPlaintext,
			preserveWS: ctxPreserveWS
		}
	];
	const implicitIndices = [];
	const barrierIndices = [];
	if (implicitCloseMap !== null && contextLookup !== null && (ctxIsForeign || allBarriers.has(contextLookup))) {
		barrierIndices.push(0);
	}

	let customEntities = null;
	let rootElementCount = 0;
	let pendingTextVal = "";
	let pendingTextStart = -1;
	let pendingTextEnd = -1;
	let lazyLocIndex = null;

	function getErrPos(offset) {
		if (locationIndex) return locationIndex.positionAt(offset)
		if (onError !== null) {
			if (lazyLocIndex === null) lazyLocIndex = new LocationIndex(getErrData());
			return lazyLocIndex.positionAt(offset)
		}
		return computeLineCol(getErrData(), offset)
	}

	function reportError(err, shouldThrow = strict) {
		if (onError !== null) onError(err);
		if (shouldThrow) throw err
	}

	function truncateStack(newLen, closeEnd, implicit = true) {
		if (onCloseTagCb !== null) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				onCloseTagCb(stack[s].name, { start: closeEnd, end: closeEnd, implicit });
			}
		}
		stack.length = newLen;
		while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= newLen) {
			implicitIndices.pop();
		}
		while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= newLen) {
			barrierIndices.pop();
		}
	}

	function shouldCloseImplicitly(incomingLookupName, atOffset) {
		if (!implicitCloseMap || implicitIndices.length === 0) return
		let changed = true;
		while (changed && implicitIndices.length > 0) {
			changed = false;
			if (stack[stack.length - 1].inForeign) break
			for (let idxPos = implicitIndices.length - 1; idxPos >= 0; idxPos--) {
				const s = implicitIndices[idxPos];
				const frame = stack[s];
				if (frame.inForeign) break
				const rule = implicitCloseMap[frame.lookupName];

				let hardBlocked = false;
				let ruleBlocked = false;
				for (let bPos = barrierIndices.length - 1; bPos >= 0; bPos--) {
					const bIdx = barrierIndices[bPos];
					if (bIdx <= s) break
					const bFrame = stack[bIdx];
					if (
						bFrame.inForeign ||
						bFrame.lookupName === "template" ||
						bFrame.lookupName === "table" ||
						bFrame.lookupName === "svg" ||
						bFrame.lookupName === "math"
					) {
						hardBlocked = true;
						break
					}
					if (rule && rule.barriers && rule.barriers.has(bFrame.lookupName)) {
						ruleBlocked = true;
					}
				}
				if (hardBlocked) break

				if (!ruleBlocked && rule && rule.triggers.has(incomingLookupName)) {
					truncateStack(s, atOffset, true);
					changed = true;
					break
				}
			}
		}
	}

	function canAutoCloseRange(fromTopIdx, downToIdxExclusive) {
		if (implicitCloseMap === null) return false
		for (let k = fromTopIdx; k > downToIdxExclusive; k--) {
			const frame = stack[k];
			if (frame.inForeign) return false
			const isImplicit =
				Boolean(implicitCloseMap[frame.lookupName]) ||
				(htmlMode && (frame.lookupName === "body" || frame.lookupName === "head"));
			if (!isImplicit) return false
		}
		return true
	}

	function emitText(value, start, end) {
		const top = stack[stack.length - 1];
		let val = value;
		if (entityMode !== null && !top.inRawNonRcdata) {
			val = decodeEntities(val, entityMode, customEntities);
		}

		if (xmlStrict && top === stack[0] && contextLookup === null && !isAllWhitespace(val)) {
			reportError(
				new UnexpectedTokenError(
					val.trim()[0] ?? val[0],
					start + 1,
					"Character data is not allowed at Document root in strict XML mode",
					getErrPos(start)
				),
				true
			);
		}

		if (hasTextTransforms && !top.xmlSpacePreserve && !top.preserveWS) {
			if (trimText) val = val.trim();
			if (truncateText) val = truncateWhitespace(val);
			if (ignoreEmptyText && isAllWhitespace(val)) return
		}

		if (onTextCb !== null) {
			onTextCb(val, { start, end });
		}
	}

	function flushPendingText() {
		if (!coalesceText || pendingTextStart === -1) return
		const val = pendingTextVal;
		const s = pendingTextStart;
		const e = pendingTextEnd;
		pendingTextVal = "";
		pendingTextStart = -1;
		pendingTextEnd = -1;
		emitText(val, s, e);
	}

	const handlers = {
		onXmlDecl(raw, start, end) {
			flushPendingText();
			if (onXmlDeclCb !== null || strict || onError !== null) {
				const decl = parseXmlDeclaration(raw, { strict, startIndex: start, onError });
				if (onXmlDeclCb !== null) onXmlDeclCb(decl, { start, end });
			}
		},

		onDoctype(raw, start, end) {
			flushPendingText();
			if (onDoctypeCb !== null || expandDtdEntities || strict || onError !== null) {
				const decl = parseDoctypeDeclaration(raw, { strict, startIndex: start, onError });
				if (expandDtdEntities && decl.internalSubset) {
					for (const rule of decl.internalSubset) {
						if (
							virty.EntityDeclaration.isEntityDeclaration(rule) &&
							rule.isInternal &&
							!rule.isParameterEntityDeclaration &&
							rule.name &&
							typeof rule.value === "string"
						) {
							if (customEntities === null) customEntities = Object.create(null);
							customEntities[rule.name] = rule.value;
						}
					}
				}
				if (onDoctypeCb !== null) onDoctypeCb(decl, { start, end });
			}
		},

		onPI(target, value, start, end) {
			flushPendingText();
			if (ignoreProcessingInstructions || onPICb === null) return
			onPICb(target, value, { start, end });
		},

		onComment(value, start, end) {
			flushPendingText();
			if (ignoreComments || onCommentCb === null) return
			const val = trimComments ? value.trim() : value;
			onCommentCb(val, { start, end });
		},

		onCDATA(value, start, end) {
			flushPendingText();
			if (ignoreCDATA || onCDATACb === null) return
			onCDATACb(value, { start, end });
		},

		onText(value, start, end) {
			if (coalesceText) {
				if (pendingTextStart === -1) {
					pendingTextVal = value;
					pendingTextStart = start;
					pendingTextEnd = end;
				} else {
					pendingTextVal += value;
					pendingTextEnd = end;
				}
				return
			}
			emitText(value, start, end);
		},

		onOpenTag(name, attrNames, attrValues, attrHasValue, attrQuotes, attrCount, selfClosing, start, end, controller) {
			flushPendingText();
			const top = stack[stack.length - 1];
			const parentInForeign = top.inForeign;
			const lookupName = htmlMode ? name.toLowerCase() : name;

			let tagName;
			if (htmlMode) {
				if (parentInForeign) {
					if (normalizeForeignNames && top.foreignRoot === "svg") {
						tagName = SVG_TAG_ADJUSTMENTS[lookupName] ?? name;
					} else {
						tagName = name;
					}
				} else {
					tagName = lookupName;
				}
			} else {
				tagName = name;
			}

			if (!tagName.trim().length) {
				if (strict || onError !== null) {
					reportError(new UnexpectedTokenError(name, start + 1, "Invalid whitespace-only tag name", getErrPos(start)));
				}
				return
			}

			const isForeignRoot = htmlMode && !parentInForeign && FOREIGN_ELEMENT_SET.has(lookupName);
			const activeForeignRoot = isForeignRoot ? lookupName : top.foreignRoot;
			const preserveAttrCase = parentInForeign || isForeignRoot;

			if (!parentInForeign && implicitCloseMap !== null) {
				shouldCloseImplicitly(lookupName, start);
			}

			const currentTop = stack[stack.length - 1];
			if (xmlStrict && stack.length === 1 && contextLookup === null) {
				rootElementCount++;
			}

			let attrs;
			let xmlSpaceAttr;

			if (attrCount > 0) {
				if (!ignoreAttributes && (onOpenTagCb !== null || xmlStrict || strict || onError !== null || respectXmlSpace)) {
					attrs = {};
					for (let k = 0; k < attrCount; k++) {
						const rawName = attrNames[k];
						let attrName;
						if (htmlMode) {
							if (preserveAttrCase) {
								if (normalizeForeignNames) {
									const lowerA = rawName.toLowerCase();
									attrName =
										activeForeignRoot === "svg"
											? (SVG_ATTR_ADJUSTMENTS[lowerA] ?? rawName)
											: activeForeignRoot === "math"
												? (MATHML_ATTR_ADJUSTMENTS[lowerA] ?? rawName)
												: rawName;
								} else {
									attrName = rawName;
								}
							} else {
								attrName = rawName.toLowerCase();
							}
						} else {
							attrName = rawName;
						}

						if (!attrName.trim().length) {
							if (strict || onError !== null) {
								reportError(
									new UnexpectedTokenError(
										rawName,
										start + 1,
										"Invalid whitespace-only attribute name",
										getErrPos(start)
									)
								);
							}
							continue
						}

						if (xmlStrict && Object.hasOwn(attrs, attrName)) {
							reportError(
								new UnexpectedTokenError(
									attrName,
									start + 1,
									`Duplicate attribute '${attrName}' on <${tagName}> in strict XML mode`,
									getErrPos(start)
								),
								true
							);
						}

						if (onOpenTagCb !== null || (respectXmlSpace && attrName === "xml:space") || xmlStrict) {
							let attrVal;
							if (attrHasValue[k]) {
								attrVal =
									entityMode !== null ? decodeEntities(attrValues[k], entityMode, customEntities) : attrValues[k];
							} else {
								attrVal = hasBooleanFn
									? (() => {
											const r = booleanAttributeValue(attrName, tagName);
											return r === undefined || r === null ? "" : String(r)
										})()
									: booleanAttributeValue;
							}

							if (hasAttrTransforms) {
								if (trimAttributes) attrVal = attrVal.trim();
								if (truncateAttributes) attrVal = truncateWhitespace(attrVal);
							}

							setAttrSafe(attrs, attrName, attrVal);
							if (respectXmlSpace && attrName === "xml:space") xmlSpaceAttr = attrVal;
						}
					}
				} else if (respectXmlSpace) {
					for (let k = 0; k < attrCount; k++) {
						if (attrNames[k] === "xml:space" && attrHasValue[k]) xmlSpaceAttr = attrValues[k];
					}
				}
			}

			const isPlaintext = htmlMode && !parentInForeign && lookupName === "plaintext";
			const isRawText = !isPlaintext && hasRawText && !parentInForeign && Boolean(rawTextMap[lookupName]);
			const isVoid = !isPlaintext && hasVoid && !isRawText && !parentInForeign && Boolean(voidMap[lookupName]);

			if (onOpenTagCb !== null) {
				onOpenTagCb(tagName, attrs ?? {}, { selfClosing, isVoid, start, end });
			}

			if (isPlaintext) {
				stack.push({
					name: tagName,
					lookupName,
					inForeign: false,
					foreignRoot: null,
					inRawNonRcdata: true,
					xmlSpacePreserve: true,
					preserveWS: true
				});
				controller.enterPlaintext();
				return
			}

			if (isVoid || selfClosing) {
				return
			}

			let childInForeign = parentInForeign;
			let childForeignRoot = activeForeignRoot;
			if (htmlMode) {
				if (isForeignRoot) {
					childInForeign = true;
					childForeignRoot = lookupName;
				} else if (parentInForeign && INTEGRATION_POINT_SET.has(lookupName)) {
					childInForeign = false;
					childForeignRoot = null;
				}
			}

			let xmlSpacePreserve = currentTop.xmlSpacePreserve;
			if (respectXmlSpace && xmlSpaceAttr !== undefined) {
				const normalizedSpace = xmlSpaceAttr.trim().toLowerCase();
				if (normalizedSpace === "preserve") xmlSpacePreserve = true;
				else if (normalizedSpace === "default") xmlSpacePreserve = false;
			}

			const preserveWS = currentTop.preserveWS || (hasPreserveWS && Boolean(preserveWhitespaceMap[lookupName]));
			const inRawNonRcdata = isRawText && !(htmlMode && HTML_RCDATA_ELEMENTS.has(lookupName));

			const newIdx = stack.length;
			stack.push({
				name: tagName,
				lookupName,
				inForeign: childInForeign,
				foreignRoot: childForeignRoot,
				inRawNonRcdata,
				xmlSpacePreserve,
				preserveWS
			});
			if (implicitCloseMap !== null) {
				if (!childInForeign && implicitCloseMap[lookupName]) {
					implicitIndices.push(newIdx);
				}
				if (childInForeign || allBarriers.has(lookupName)) {
					barrierIndices.push(newIdx);
				}
			}

			if (isRawText) {
				controller.enterRawText(tagName, htmlMode && !parentInForeign);
			}
		},

		onCloseTag(name, start, end) {
			flushPendingText();
			const top = stack[stack.length - 1];
			const closeLookup = htmlMode ? name.toLowerCase() : name;

			if (stack.length > 1 && top.lookupName === closeLookup) {
				const popped = stack.pop();
				while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= stack.length) {
					implicitIndices.pop();
				}
				while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= stack.length) {
					barrierIndices.pop();
				}
				if (onCloseTagCb !== null) {
					onCloseTagCb(popped.name, { start, end, implicit: false });
				}
				return
			}

			if (hasVoid && !top.inForeign && voidMap[closeLookup] && (!hasRawText || !rawTextMap[closeLookup])) {
				let onStack = false;
				for (let s = stack.length - 1; s >= 1; s--) {
					if (stack[s].lookupName === closeLookup) {
						onStack = true;
						break
					}
				}
				if (!onStack) {
					if (strict || onError !== null) {
						reportError(
							new UnmatchedClosingTag(
								start + 1,
								`Unexpected closing tag </${name}> for void element`,
								getErrPos(start)
							)
						);
					}
					return
				}
			}

			let matchIdx = -1;
			for (let s = stack.length - 1; s >= 1; s--) {
				if (stack[s].lookupName === closeLookup) {
					matchIdx = s;
					break
				}
			}

			if (strict) {
				if (matchIdx !== -1 && canAutoCloseRange(stack.length - 1, matchIdx)) {
					if (onCloseTagCb !== null) {
						for (let s = stack.length - 1; s > matchIdx; s--) {
							onCloseTagCb(stack[s].name, { start, end, implicit: true });
						}
						onCloseTagCb(stack[matchIdx].name, { start, end, implicit: false });
					}
					stack.length = matchIdx;
					while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= matchIdx) {
						implicitIndices.pop();
					}
					while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= matchIdx) {
						barrierIndices.pop();
					}
					return
				}

				const expected = stack.length > 1 ? stack[stack.length - 1].name : (contextTag ?? "Document");
				reportError(
					new UnmatchedClosingTag(
						start + 1,
						`Expected closing tag for <${expected}>, instead found </${name}>`,
						getErrPos(start)
					),
					true
				);
			}

			if (onError !== null) {
				if (matchIdx === -1) {
					reportError(
						new UnmatchedClosingTag(start + 1, `Unmatched closing tag </${name}>`, getErrPos(start)),
						false
					);
				} else if (!canAutoCloseRange(stack.length - 1, matchIdx)) {
					const expected = stack[stack.length - 1].name;
					reportError(
						new UnmatchedClosingTag(
							start + 1,
							`Expected closing tag for <${expected}>, instead found </${name}>`,
							getErrPos(start)
						),
						false
					);
				}
			}

			if (matchIdx !== -1) {
				if (onCloseTagCb !== null) {
					for (let s = stack.length - 1; s > matchIdx; s--) {
						onCloseTagCb(stack[s].name, { start, end, implicit: true });
					}
					onCloseTagCb(stack[matchIdx].name, { start, end, implicit: false });
				}
				stack.length = matchIdx;
				while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= matchIdx) {
					implicitIndices.pop();
				}
				while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= matchIdx) {
					barrierIndices.pop();
				}
			}
		}
	};

	function finish(totalLen) {
		flushPendingText();

		if ((strict || onError !== null) && stack.length > 1) {
			const unclosed = stack[stack.length - 1].name;
			reportError(new UnmatchedClosingTag(totalLen, `Unexpected end of input: unclosed element <${unclosed}>`));
		}

		if (stack.length > 1) {
			truncateStack(1, totalLen, true);
		}

		if (xmlStrict && contextLookup === null && rootElementCount !== 1) {
			reportError(
				new UnexpectedTokenError(
					"EOF",
					totalLen,
					`Expected exactly 1 root element in strict XML mode, found ${rootElementCount}`
				),
				true
			);
		}

		if (onEndCb !== null) {
			onEndCb();
		}
	}

	return {
		handlers,
		finish,
		encoding,
		normalizeLineEndings,
		stripBOM,
		initialRawContext,
		tokenizerOptions: {
			strict,
			xmlStrict,
			htmlMode,
			allowTagWhitespace,
			stripBOM: false,
			onSnapshot,
			onError,
			getErrPos: locationIndex ? offset => locationIndex.positionAt(offset) : null
		}
	}
}

/**
 * Parses HTML/XML input in DOM-less SAX event mode, emitting events to `handlers`
 * without constructing Virty `Node` trees.
 *
 * @param {string|ArrayBuffer|ArrayBufferView} data
 * @param {object} [handlers]
 * @param {object} [options]
 */
function parseEvents(data, handlers = {}, options = {}) {
	if (typeof data !== "string" && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) {
		throw new TypeError("Expected 'data' to be a string, Buffer, Uint8Array, or ArrayBuffer")
	}

	const runner = createEventRunner(handlers, options, () => text, null, false);
	let text = decodeBuffer(data, runner.encoding, runner.stripBOM);
	if (runner.normalizeLineEndings) {
		text = normalizeLineEndingsStr(text);
	}

	const streamState = runner.initialRawContext
		? {
				rawTextTarget: runner.initialRawContext.rawTextTarget ?? null,
				rawTextCaseInsensitive: Boolean(runner.initialRawContext.rawTextCaseInsensitive),
				rawTextFromContext: Boolean(runner.initialRawContext.rawTextTarget),
				inPlaintext: Boolean(runner.initialRawContext.plaintext)
			}
		: null;

	tokenizeStream(
		text,
		streamState ? { ...runner.tokenizerOptions, streamState } : runner.tokenizerOptions,
		runner.handlers
	);
	runner.finish(text.length);
}

/**
 * Incremental, chunked HTML/XML parser producing a Virty Document Node (or emitting
 * DOM-less SAX events when `options.events` is provided).
 * Supports arbitrary string, Buffer, Uint8Array, or ArrayBuffer chunk boundaries
 * (including split BOMs, split UTF-8/UTF-16 sequences, split CRLF, and split tags).
 */
class StreamParser {
	#runner
	#eventMode
	#decoder
	#normalizeLineEndings
	#trailingCr = false
	#buffer = ""
	#offsetBase = 0
	#ended = false
	#locationIndex
	#streamState

	/**
	 * @param {object} [options] Same options supported by `parse()`, plus optional `events` handlers object for SAX mode
	 */
	constructor(options = {}) {
		const opts = isPlainObject(options) ? options : {};
		const trackLocations = Boolean(opts.trackLocations);
		this.#eventMode = isPlainObject(opts.events);
		const needErrLoc = Boolean(
			opts.strict ||
				opts.xmlStrict ||
				typeof opts.onError === "function" ||
				(this.#eventMode && typeof opts.events.onError === "function")
		);
		this.#locationIndex = (trackLocations && !this.#eventMode) || needErrLoc ? new LocationIndex() : null;
		this.#runner = this.#eventMode
			? createEventRunner(opts.events, opts, () => this.#buffer, this.#locationIndex, true)
			: createTreeBuilder(opts, () => this.#buffer, this.#locationIndex, true);

		this.#decoder = createChunkDecoder(this.#runner.encoding, this.#runner.stripBOM);
		this.#normalizeLineEndings = this.#runner.normalizeLineEndings;
		this.#streamState = this.#runner.initialRawContext
			? {
					rawTextTarget: this.#runner.initialRawContext.rawTextTarget ?? null,
					rawTextCaseInsensitive: Boolean(this.#runner.initialRawContext.rawTextCaseInsensitive),
					rawTextFromContext: Boolean(this.#runner.initialRawContext.rawTextTarget),
					inPlaintext: Boolean(this.#runner.initialRawContext.plaintext)
				}
			: {
					rawTextTarget: null,
					rawTextCaseInsensitive: false,
					rawTextFromContext: false,
					inPlaintext: false
				};
	}

	#normalizeDecoded(str) {
		if (!this.#normalizeLineEndings || !str.length) return str
		if (this.#trailingCr) {
			this.#trailingCr = false;
			if (str.charCodeAt(0) === 10) {
				str = str.slice(1);
			}
		}
		if (!str.length) return ""
		this.#trailingCr = str.charCodeAt(str.length - 1) === 13;
		return normalizeLineEndingsStr(str)
	}

	/**
	 * Feeds a string, Buffer, Uint8Array, or ArrayBuffer chunk into the parser.
	 *
	 * @param {string|ArrayBuffer|ArrayBufferView} chunk
	 * @returns {StreamParser} `this` for chaining
	 */
	write(chunk) {
		if (this.#ended) throw new Error("Cannot write to StreamParser after end()")

		if (typeof chunk !== "string" && !ArrayBuffer.isView(chunk) && !(chunk instanceof ArrayBuffer)) {
			throw new TypeError("Expected 'chunk' to be a string, Buffer, Uint8Array, or ArrayBuffer")
		}

		let str = this.#decoder.decode(chunk);
		str = this.#normalizeDecoded(str);
		if (!str.length) return this

		if (this.#locationIndex) {
			const tailStart = this.#offsetBase + this.#buffer.length;
			this.#locationIndex.append(str, tailStart);
		}

		const combined = this.#buffer.length ? this.#buffer + str : str;
		const consumed = tokenizeStream(
			combined,
			{
				...this.#runner.tokenizerOptions,
				isPartialChunk: true,
				streamState: this.#streamState,
				offsetBase: this.#offsetBase
			},
			this.#runner.handlers
		);

		this.#offsetBase += consumed;
		this.#buffer = consumed < combined.length ? combined.slice(consumed) : "";
		return this
	}

	/**
	 * Finalizes parsing (optionally writing a final chunk) and returns the Virty Document Node
	 * (or `null` when configured in SAX `events` mode).
	 *
	 * @param {string|ArrayBuffer|ArrayBufferView} [finalChunk]
	 * @returns {import("virty").Node | null}
	 */
	end(finalChunk) {
		if (this.#ended) return this.#eventMode ? null : this.#runner.doc
		if (finalChunk !== undefined) this.write(finalChunk);
		this.#ended = true;

		const flushed = this.#normalizeDecoded(this.#decoder.flush());
		if (flushed.length && this.#locationIndex) {
			this.#locationIndex.append(flushed, this.#offsetBase + this.#buffer.length);
		}

		const tail = flushed.length ? this.#buffer + flushed : this.#buffer;
		if (tail.length > 0 || this.#offsetBase === 0 || this.#streamState.rawTextTarget !== null) {
			tokenizeStream(
				tail,
				{
					...this.#runner.tokenizerOptions,
					isPartialChunk: false,
					streamState: this.#streamState,
					offsetBase: this.#offsetBase
				},
				this.#runner.handlers
			);
			this.#offsetBase += tail.length;
			this.#buffer = "";
		}

		const result = this.#runner.finish(this.#offsetBase);
		return this.#eventMode ? null : result
	}

	/**
	 * Returns a Node.js `Writable` stream wrapping this `StreamParser`.
	 * Once finished, the parsed Virty Document is available on `writable.document` (or `null` in SAX mode).
	 *
	 * @returns {Writable & { document: import("virty").Node | null }}
	 */
	toWritable() {
		const parser = this;
		const writable = new node_stream.Writable({
			decodeStrings: false,
			write(chunk, _encoding, callback) {
				try {
					parser.write(chunk);
					callback();
				} catch (err) {
					callback(err);
				}
			},
			final(callback) {
				try {
					writable.document = parser.end();
					callback();
				} catch (err) {
					callback(err);
				}
			}
		});
		writable.document = null;
		return writable
	}
}

/**
 * Factory helper returning a new `StreamParser` instance.
 *
 * @param {object} [options]
 * @returns {StreamParser}
 */
function createStreamParser(options = {}) {
	return new StreamParser(options)
}

/**
 * Consumes an async iterable / Node Readable stream and resolves with the parsed Virty Document Node.
 *
 * @param {AsyncIterable<string|ArrayBuffer|ArrayBufferView>} readable
 * @param {object} [options]
 * @returns {Promise<import("virty").Node>}
 */
async function parseStream(readable, options = {}) {
	const parser = new StreamParser(options);
	for await (const chunk of readable) {
		parser.write(chunk);
	}
	return parser.end()
}

/**
 * Consumes an async iterable / Node Readable stream in DOM-less SAX event mode.
 *
 * @param {AsyncIterable<string|ArrayBuffer|ArrayBufferView>} readable
 * @param {object} [handlers]
 * @param {object} [options]
 * @returns {Promise<void>}
 */
async function parseEventsStream(readable, handlers = {}, options = {}) {
	const parser = new StreamParser({ ...options, events: handlers });
	for await (const chunk of readable) {
		parser.write(chunk);
	}
	parser.end();
}

/**
 * Parses the given HTML/XML data into a Virty Document Node.
 *
 * @param {string|ArrayBuffer|ArrayBufferView} data The HTML/XML data to parse
 * @param {object} [options]
 * @returns {import("virty").Node}
 */
function parse(data, options = {}) {
	if (typeof data !== "string" && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) {
		throw new TypeError("Expected 'data' to be a string, Buffer, Uint8Array, or ArrayBuffer")
	}

	const builder = createTreeBuilder(options, () => text, null, false);
	let text = decodeBuffer(data, builder.encoding, builder.stripBOM);
	if (builder.normalizeLineEndings) {
		text = normalizeLineEndingsStr(text);
	}

	const streamState = builder.initialRawContext
		? {
				rawTextTarget: builder.initialRawContext.rawTextTarget ?? null,
				rawTextCaseInsensitive: Boolean(builder.initialRawContext.rawTextCaseInsensitive),
				rawTextFromContext: Boolean(builder.initialRawContext.rawTextTarget),
				inPlaintext: Boolean(builder.initialRawContext.plaintext)
			}
		: null;

	tokenizeStream(
		text,
		streamState ? { ...builder.tokenizerOptions, streamState } : builder.tokenizerOptions,
		builder.handlers
	);
	return builder.finish(text.length)
}

exports.HTML_IMPLICIT_CLOSE_MAP = HTML_IMPLICIT_CLOSE_MAP;
exports.HTML_RAW_TEXT_ELEMENTS = HTML_RAW_TEXT_ELEMENTS;
exports.HTML_VOID_ELEMENTS = HTML_VOID_ELEMENTS;
exports.StreamParser = StreamParser;
exports.TOKEN = TOKEN;
exports.UnexpectedTokenError = UnexpectedTokenError;
exports.UnmatchedClosingTag = UnmatchedClosingTag;
exports.createStreamParser = createStreamParser;
exports.decodeEntities = decodeEntities;
exports.default = parse;
exports.getLocation = getLocation;
exports.getNamespace = getNamespace;
exports.parse = parse;
exports.parseEvents = parseEvents;
exports.parseEventsStream = parseEventsStream;
exports.parseStream = parseStream;
exports.tokenize = tokenize;
exports.tokenizeStream = tokenizeStream;
module.exports = Object.assign(parse, exports);
