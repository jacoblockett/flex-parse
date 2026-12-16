import { UnexpectedTokenError } from "./utils/errors.js"

export const XML_NS = "http://www.w3.org/XML/1998/namespace"
export const XMLNS_NS = "http://www.w3.org/2000/xmlns/"

const namespaceMap = new WeakMap()

/**
 * Attaches resolved XML namespace metadata to a Virty Element/VoidElement Node.
 *
 * @param {object} node
 * @param {object} info
 */
export function setNamespace(node, info) {
	if (node && typeof node === "object") {
		namespaceMap.set(node, info)
	}
}

/**
 * Retrieves resolved XML namespace metadata for a Virty Node parsed with `resolveNamespaces: true`.
 *
 * @param {object} node
 * @returns {{prefix: string|null, localName: string, uri: string|null, attributes: Record<string, {prefix: string|null, localName: string, uri: string|null, value: string}>}|undefined}
 */
export function getNamespace(node) {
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

export function splitQName(qname, strict = false, startOffset = 0, errMeta = null, onError = null) {
	const colon = qname.indexOf(":")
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
			)
			if (onError !== null) onError(err)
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
export function resolveElementNamespaces(
	tagName,
	attrs,
	parentScope,
	strict,
	startOffset,
	errMeta,
	onError = null
) {
	let scope = parentScope
	let cloned = false

	if (attrs) {
		for (const [attrName, attrVal] of Object.entries(attrs)) {
			if (attrName === "xmlns") {
				if (!cloned) {
					scope = Object.assign(Object.create(null), parentScope)
					cloned = true
				}
				scope[""] = attrVal
			} else if (attrName.startsWith("xmlns:")) {
				const nsPrefix = attrName.slice(6)
				if ((strict || onError !== null) && (!nsPrefix || attrVal === "")) {
					const err = new UnexpectedTokenError(
						attrName,
						startOffset + 1,
						`Invalid XML namespace declaration '${attrName}'`,
						resolveErrMeta(errMeta) ?? undefined
					)
					if (onError !== null) onError(err)
					if (strict) throw err
				}
				if (!cloned) {
					scope = Object.assign(Object.create(null), parentScope)
					cloned = true
				}
				scope[nsPrefix] = attrVal
			}
		}
	}

	const { prefix: elPrefix, localName: elLocal } = splitQName(
		tagName,
		strict,
		startOffset,
		errMeta,
		onError
	)
	let elUri = null

	if (elPrefix === null) {
		elUri = scope[""] || null
	} else if (elPrefix === "xml") {
		elUri = XML_NS
	} else if (elPrefix === "xmlns") {
		elUri = XMLNS_NS
	} else {
		elUri = scope[elPrefix] ?? null
		if ((strict || onError !== null) && !elUri) {
			const err = new UnexpectedTokenError(
				tagName,
				startOffset + 1,
				`Unbound XML namespace prefix '${elPrefix}' on element <${tagName}>`,
				resolveErrMeta(errMeta) ?? undefined
			)
			if (onError !== null) onError(err)
			if (strict) throw err
		}
	}

	const resolvedAttrs = Object.create(null)
	if (attrs) {
		for (const [attrName, attrVal] of Object.entries(attrs)) {
			if (attrName === "xmlns") {
				resolvedAttrs[attrName] = { prefix: null, localName: "xmlns", uri: XMLNS_NS, value: attrVal }
				continue
			}
			const { prefix: aPrefix, localName: aLocal } = splitQName(
				attrName,
				strict,
				startOffset,
				errMeta,
				onError
			)
			let aUri = null
			if (aPrefix === "xmlns") {
				aUri = XMLNS_NS
			} else if (aPrefix === "xml") {
				aUri = XML_NS
			} else if (aPrefix !== null) {
				aUri = scope[aPrefix] ?? null
				if ((strict || onError !== null) && !aUri) {
					const err = new UnexpectedTokenError(
						attrName,
						startOffset + 1,
						`Unbound XML namespace prefix '${aPrefix}' on attribute '${attrName}'`,
						resolveErrMeta(errMeta) ?? undefined
					)
					if (onError !== null) onError(err)
					if (strict) throw err
				}
			}
			// Per XML Namespaces 1.0, unprefixed attributes do NOT inherit default xmlns
			resolvedAttrs[attrName] = { prefix: aPrefix, localName: aLocal, uri: aUri, value: attrVal }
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
