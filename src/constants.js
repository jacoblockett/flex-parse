export const TOKEN = Object.freeze({
	TEXT: "TEXT",
	OPEN_TAG: "OPEN_TAG",
	CLOSE_TAG: "CLOSE_TAG",
	COMMENT: "COMMENT",
	CDATA: "CDATA",
	XML_DECLARATION: "XML_DECLARATION",
	PROCESSING_INSTRUCTION: "PROCESSING_INSTRUCTION",
	DOCTYPE: "DOCTYPE"
})

export const STATE = Object.freeze({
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
})

export const HTML_VOID_ELEMENTS = Object.freeze([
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
])

export const HTML_RAW_TEXT_ELEMENTS = Object.freeze(["script", "style", "title", "textarea"])

export const HTML_FOREIGN_ELEMENTS = Object.freeze(["svg", "math"])

export const HTML_FOREIGN_INTEGRATION_POINTS = Object.freeze([
	"foreignObject",
	"annotation-xml",
	"desc",
	"title"
])

export const HTML_IMPLICIT_CLOSE_MAP = Object.freeze({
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
})
