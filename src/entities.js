const XML_ENTITIES = Object.assign(Object.create(null), {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'"
})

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
})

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
})

const MAX_ENTITY_DEPTH = 10
const MAX_ENTITY_OUTPUT = 1_000_000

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
	let amp = str.indexOf("&")
	if (amp === -1) return str

	let out = ""
	let last = 0
	let semi = -1

	while (amp !== -1) {
		if (semi <= amp) {
			semi = str.indexOf(";", amp + 1)
			if (semi === -1) break
		}

		// Guard against scanning huge distances for ';'
		if (semi - amp > 64) {
			amp = str.indexOf("&", Math.max(amp + 1, semi - 64))
			continue
		}

		const body = str.slice(amp + 1, semi)
		let replacement = null
		let wasCustom = false

		if (body.length > 0) {
			if (body.charCodeAt(0) === 35) {
				// Numeric character reference: &#...; or &#x...;
				if (body.length > 1 && (body.charCodeAt(1) === 120 || body.charCodeAt(1) === 88)) {
					const hex = body.slice(2)
					if (hex.length > 0 && /^[0-9a-fA-F]+$/.test(hex)) {
						replacement = decodeNumericCodePoint(Number.parseInt(hex, 16), isHtml)
					}
				} else {
					const dec = body.slice(1)
					if (dec.length > 0 && /^[0-9]+$/.test(dec)) {
						replacement = decodeNumericCodePoint(Number.parseInt(dec, 10), isHtml)
					}
				}
			} else if (customEntities !== null && customEntities[body] !== undefined) {
				replacement = customEntities[body]
				wasCustom = true
			} else if (namedMap[body] !== undefined) {
				replacement = namedMap[body]
			}
		}

		if (replacement !== null) {
			const delta = replacement.length - (semi + 1 - amp)
			if (wasCustom && delta > 0 && out.length + (str.length - last) + delta > MAX_ENTITY_OUTPUT) {
				state.capped = true
				return out + str.slice(last)
			}
			out += str.slice(last, amp) + replacement
			if (wasCustom) state.expandedCustom = true
			last = semi + 1
			amp = str.indexOf("&", last)
		} else {
			amp = str.indexOf("&", amp + 1)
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
export function decodeEntities(str, mode = "html", customEntities = null) {
	if (typeof str !== "string" || str.indexOf("&") === -1) return str

	const isHtml = mode !== "xml"
	const namedMap = isHtml ? HTML_ENTITIES : XML_ENTITIES
	const state = { expandedCustom: false, capped: false }

	let result = decodeOnce(str, namedMap, isHtml, customEntities, state)

	if (customEntities !== null && state.expandedCustom && !state.capped) {
		for (let depth = 1; depth < MAX_ENTITY_DEPTH; depth++) {
			state.expandedCustom = false
			if (result.indexOf("&") === -1) break
			const next = decodeOnce(result, namedMap, isHtml, customEntities, state)
			result = next
			if (!state.expandedCustom || state.capped) break
		}
	}

	return result
}
