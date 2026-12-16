import { Element, Node } from "virty"

export const HTML_FORMATTING_ELEMENTS = new Set([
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
])

export const HTML_RCDATA_ELEMENTS = new Set(["title", "textarea"])

export const TABLE_FOSTER_CONTAINERS = new Set(["table", "thead", "tbody", "tfoot", "tr"])

export const TABLE_VALID_CHILDREN = new Set([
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
])

export const SVG_TAG_ADJUSTMENTS = Object.assign(Object.create(null), {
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
})

export const SVG_ATTR_ADJUSTMENTS = Object.assign(Object.create(null), {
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
})

export const MATHML_ATTR_ADJUSTMENTS = Object.assign(Object.create(null), {
	definitionurl: "definitionURL"
})

const HEAD_ELEMENTS = new Set(["base", "link", "meta", "title", "style", "noscript"])

/**
 * Wraps document children into an `<html><head></head><body>...</body></html>` skeleton
 * if the document does not already contain a top-level `<html>` element.
 *
 * @param {Node} doc
 */
export function wrapInHtmlDocument(doc) {
	const existing = [...doc.children]
	for (const child of existing) {
		if (Node.isElement(child) && child.name.toLowerCase() === "html") {
			return
		}
	}

	doc.children.length = 0

	let headEl = null
	let bodyEl = null
	const headChildren = []
	const bodyChildren = []
	let seenBodyContent = false

	for (const child of existing) {
		if (Node.isElement(child)) {
			const lower = child.name.toLowerCase()
			if (lower === "head" && !headEl) {
				headEl = child
				continue
			}
			if (lower === "body" && !bodyEl) {
				bodyEl = child
				seenBodyContent = true
				continue
			}
			if (!seenBodyContent && HEAD_ELEMENTS.has(lower)) {
				headChildren.push(child)
				continue
			}
		} else if (!seenBodyContent && existing.some(c => Node.isElement(c) && c.name.toLowerCase() === "head")) {
			// Whitespace/comments before body go to head or stay before body
			headChildren.push(child)
			continue
		}

		seenBodyContent = true
		bodyChildren.push(child)
	}

	if (!headEl) headEl = new Node({ type: Element, name: "head" })
	if (!bodyEl) bodyEl = new Node({ type: Element, name: "body" })

	if (headChildren.length > 0) headEl.appendChild(headChildren)
	if (bodyChildren.length > 0) bodyEl.appendChild(bodyChildren)

	const htmlEl = new Node({ type: Element, name: "html" })
	htmlEl.appendChild([headEl, bodyEl])
	doc.appendChild(htmlEl)
}
