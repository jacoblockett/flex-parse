import { CDATA, Comment, Document, Element, EntityDeclaration, Node, ProcessingInstruction, Text, VoidElement } from "virty"
import {
	HTML_FOREIGN_ELEMENTS,
	HTML_FOREIGN_INTEGRATION_POINTS,
	HTML_IMPLICIT_CLOSE_MAP,
	HTML_RAW_TEXT_ELEMENTS,
	HTML_VOID_ELEMENTS
} from "./constants.js"
import { parseDoctypeDeclaration, parseXmlDeclaration } from "./declarations.js"
import { decodeEntities } from "./entities.js"
import {
	HTML_FORMATTING_ELEMENTS,
	HTML_RCDATA_ELEMENTS,
	MATHML_ATTR_ADJUSTMENTS,
	SVG_ATTR_ADJUSTMENTS,
	SVG_TAG_ADJUSTMENTS,
	TABLE_FOSTER_CONTAINERS,
	TABLE_VALID_CHILDREN,
	wrapInHtmlDocument
} from "./html5.js"
import { LocationIndex, setLocation } from "./locations.js"
import { resolveElementNamespaces, setNamespace } from "./namespaces.js"
import { computeLineCol } from "./tokenizer.js"
import { UnexpectedTokenError, UnmatchedClosingTag } from "./utils/errors.js"
import hashArray from "./utils/hashArray.js"
import isWhitespace from "./utils/isWhitespace.js"
import truncateWhitespace from "./utils/truncateWhitespace.js"

const FOREIGN_ELEMENT_SET = new Set(HTML_FOREIGN_ELEMENTS)
const INTEGRATION_POINT_SET = new Set(HTML_FOREIGN_INTEGRATION_POINTS.map(name => name.toLowerCase()))

export function isPlainObject(val) {
	return Object.prototype.toString.call(val) === "[object Object]"
}

export function isAllWhitespace(str) {
	for (let i = 0; i < str.length; i++) {
		if (!isWhitespace(str[i])) return false
	}
	return true
}

export function normalizeImplicitCloseRules(rawRules, htmlMode) {
	if (!rawRules) return null
	const normalized = Object.create(null)
	for (const [tag, spec] of Object.entries(rawRules)) {
		const key = htmlMode ? tag.toLowerCase() : tag
		if (Array.isArray(spec)) {
			normalized[key] = {
				triggers: new Set(htmlMode ? spec.map(t => String(t).toLowerCase()) : spec.map(String)),
				barriers: null
			}
		} else if (isPlainObject(spec)) {
			const triggers = Array.isArray(spec.triggers) ? spec.triggers : []
			const barriers = Array.isArray(spec.barriers) ? spec.barriers : null
			normalized[key] = {
				triggers: new Set(htmlMode ? triggers.map(t => String(t).toLowerCase()) : triggers.map(String)),
				barriers: barriers
					? new Set(htmlMode ? barriers.map(b => String(b).toLowerCase()) : barriers.map(String))
					: null
			}
		}
	}
	return normalized
}

export function buildImplicitCloseMap(options, htmlMode) {
	if (options.implicitClose === false) return null
	const base = htmlMode ? normalizeImplicitCloseRules(HTML_IMPLICIT_CLOSE_MAP, true) : Object.create(null)
	if (isPlainObject(options.implicitClose)) {
		const custom = normalizeImplicitCloseRules(options.implicitClose, htmlMode)
		return Object.assign(Object.create(null), base, custom)
	}
	return htmlMode ? base : null
}

export function resolveEntityMode(options, htmlMode) {
	if (options.decodeEntities === "xml") return "xml"
	if (options.decodeEntities === "html") return "html"
	if (options.decodeEntities === true) return htmlMode ? "html" : "xml"
	return null
}

function setAttrSafe(attrs, name, value) {
	if (name === "__proto__") {
		Object.defineProperty(attrs, "__proto__", {
			value,
			enumerable: true,
			writable: true,
			configurable: true
		})
	} else {
		attrs[name] = value
	}
}

function insertManyBeforeNode(parentNode, targetNode, nodes) {
	if (!parentNode || !targetNode || !nodes || nodes.length === 0) return
	if (targetNode.previous) {
		targetNode.previous.appendSibling(nodes)
		return
	}
	const rest = parentNode.children.slice(1)
	parentNode.children.length = 0
	parentNode.appendChild(nodes)
	parentNode.appendChild(targetNode)
	if (rest.length > 0) parentNode.appendChild(rest)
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
export function createTreeBuilder(options = {}, getErrData = () => "", locationIndex = null, coalesceText = false) {
	if (!isPlainObject(options)) options = {}

	const htmlMode = typeof options.htmlMode === "boolean" ? options.htmlMode : false
	const xmlStrict = typeof options.xmlStrict === "boolean" ? options.xmlStrict : false
	const strict = xmlStrict || (typeof options.strict === "boolean" ? options.strict : false)
	const allowTagWhitespace = xmlStrict
		? false
		: typeof options.allowTagWhitespace === "boolean"
			? options.allowTagWhitespace
			: true
	const stripBOM = typeof options.stripBOM === "boolean" ? options.stripBOM : true
	const encoding =
		typeof options.encoding === "string" && options.encoding.trim().length > 0 ? options.encoding.trim() : null
	const normalizeLineEndings = typeof options.normalizeLineEndings === "boolean" ? options.normalizeLineEndings : false
	const contextTag =
		typeof options.context === "string" && options.context.trim().length > 0 ? options.context.trim() : null
	const contextLookup = contextTag ? (htmlMode ? contextTag.toLowerCase() : contextTag) : null

	const ignoreEmptyText = typeof options.ignoreEmptyText === "boolean" ? options.ignoreEmptyText : false
	const ignoreComments = typeof options.ignoreComments === "boolean" ? options.ignoreComments : false
	const ignoreCDATA = typeof options.ignoreCDATA === "boolean" ? options.ignoreCDATA : false
	const ignoreProcessingInstructions =
		typeof options.ignoreProcessingInstructions === "boolean" ? options.ignoreProcessingInstructions : false
	const ignoreAttributes = typeof options.ignoreAttributes === "boolean" ? options.ignoreAttributes : false
	const trimText = typeof options.trimText === "boolean" ? options.trimText : false
	const truncateText = typeof options.truncateText === "boolean" ? options.truncateText : false
	const trimAttributes = typeof options.trimAttributes === "boolean" ? options.trimAttributes : false
	const truncateAttributes = typeof options.truncateAttributes === "boolean" ? options.truncateAttributes : false
	const trimComments = typeof options.trimComments === "boolean" ? options.trimComments : false
	const respectXmlSpace = typeof options.respectXmlSpace === "boolean" ? options.respectXmlSpace : true

	const entityMode = resolveEntityMode(options, htmlMode)
	const expandDtdEntities =
		typeof options.expandDtdEntities === "boolean" ? options.expandDtdEntities : entityMode !== null

	const html5Repair = typeof options.html5Repair === "boolean" ? options.html5Repair : false
	const adoptionAgency = typeof options.adoptionAgency === "boolean" ? options.adoptionAgency : html5Repair
	const fosterParenting = typeof options.fosterParenting === "boolean" ? options.fosterParenting : html5Repair
	const insertImpliedElements =
		typeof options.insertImpliedElements === "boolean" ? options.insertImpliedElements : html5Repair
	const normalizeForeignNames =
		typeof options.normalizeForeignNames === "boolean" ? options.normalizeForeignNames : html5Repair
	const wrapDocument = typeof options.wrapDocument === "boolean" ? options.wrapDocument : false

	const resolveNamespaces = typeof options.resolveNamespaces === "boolean" ? options.resolveNamespaces : false
	const trackLocations = typeof options.trackLocations === "boolean" ? options.trackLocations : false

	const onText = typeof options.onText === "function" ? options.onText : null
	const onAttribute = typeof options.onAttribute === "function" ? options.onAttribute : null
	const onComment = typeof options.onComment === "function" ? options.onComment : null
	const onCDATA = typeof options.onCDATA === "function" ? options.onCDATA : null
	const onElement = typeof options.onElement === "function" ? options.onElement : null
	const onSnapshot = typeof options.onSnapshot === "function" ? options.onSnapshot : null
	const onError = typeof options.onError === "function" ? options.onError : null

	const booleanAttributeValue =
		typeof options.booleanAttributeValue === "string" || typeof options.booleanAttributeValue === "function"
			? options.booleanAttributeValue
			: ""

	const hasCustomRaw = Array.isArray(options.rawTextElements) && options.rawTextElements.length > 0
	const hasRawText = htmlMode || hasCustomRaw
	const customRaw = hasCustomRaw ? hashArray(options.rawTextElements, htmlMode) : Object.create(null)
	const rawTextMap = htmlMode
		? Object.assign(Object.create(null), hashArray(HTML_RAW_TEXT_ELEMENTS, true), customRaw)
		: customRaw

	const hasCustomVoid = Array.isArray(options.voidElements) && options.voidElements.length > 0
	const hasVoid = htmlMode || hasCustomVoid
	const customVoid = hasCustomVoid ? hashArray(options.voidElements, htmlMode) : Object.create(null)
	const voidMap = htmlMode
		? Object.assign(Object.create(null), hashArray(HTML_VOID_ELEMENTS, true), customVoid)
		: customVoid

	const hasPreserveWS =
		Array.isArray(options.preserveWhitespaceElements) && options.preserveWhitespaceElements.length > 0
	const preserveWhitespaceMap = hasPreserveWS
		? hashArray(options.preserveWhitespaceElements, htmlMode)
		: Object.create(null)

	const hasTextTransforms = trimText || truncateText || ignoreEmptyText
	const hasAttrTransforms = trimAttributes || truncateAttributes
	const hasNodeHooks = Boolean(onText || onComment || onCDATA || onElement)
	const hasBooleanFn = typeof booleanAttributeValue === "function"
	const useBatchedAppend = !hasNodeHooks && !fosterParenting && !adoptionAgency && !wrapDocument

	const implicitCloseMap = buildImplicitCloseMap(options, htmlMode)
	const allBarriers = implicitCloseMap ? new Set(["template", "table", "svg", "math"]) : null
	if (implicitCloseMap) {
		for (const rule of Object.values(implicitCloseMap)) {
			if (rule.barriers) {
				for (const b of rule.barriers) allBarriers.add(b)
			}
		}
	}

	const ctxIsForeign = Boolean(htmlMode && contextLookup !== null && FOREIGN_ELEMENT_SET.has(contextLookup))
	const ctxForeignRoot = ctxIsForeign ? contextLookup : null
	const ctxIsPlaintext = Boolean(htmlMode && contextLookup === "plaintext")
	const ctxIsRawText = Boolean(contextLookup !== null && !ctxIsPlaintext && hasRawText && !ctxIsForeign && rawTextMap[contextLookup])
	const ctxInRawNonRcdata = ctxIsPlaintext || (ctxIsRawText && !(htmlMode && HTML_RCDATA_ELEMENTS.has(contextLookup)))
	const ctxPreserveWS = ctxIsPlaintext || Boolean(contextLookup !== null && hasPreserveWS && preserveWhitespaceMap[contextLookup])

	let initialRawContext = null
	if (ctxIsPlaintext) {
		initialRawContext = { plaintext: true }
	} else if (ctxIsRawText) {
		initialRawContext = {
			rawTextTarget: contextTag,
			rawTextCaseInsensitive: htmlMode
		}
	}

	const doc = new Node({ type: Document })
	const rootNsScope = resolveNamespaces ? Object.create(null) : null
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
	]
	const implicitIndices = []
	const barrierIndices = []
	if (implicitCloseMap !== null && contextLookup !== null && (ctxIsForeign || allBarriers.has(contextLookup))) {
		barrierIndices.push(0)
	}

	const pendingLocations = trackLocations ? [] : null
	let customEntities = null

	// Monomorphic scratch init objects for Virty Node construction
	const textInit = { type: Text, value: "" }
	const commentInit = { type: Comment, value: "" }
	const cdataInit = { type: CDATA, value: "" }
	const piInit = { type: ProcessingInstruction, value: "" }
	const elInit = { type: Element, name: "", attributes: undefined }
	const voidInit = { type: VoidElement, name: "", attributes: undefined }

	let pendingTextVal = ""
	let pendingTextStart = -1
	let pendingTextEnd = -1
	let lazyLocIndex = null

	function getErrPos(offset) {
		if (locationIndex) return locationIndex.positionAt(offset)
		if (onError !== null) {
			if (lazyLocIndex === null) lazyLocIndex = new LocationIndex(getErrData())
			return lazyLocIndex.positionAt(offset)
		}
		return computeLineCol(getErrData(), offset)
	}

	function reportError(err, shouldThrow = strict) {
		if (onError !== null) onError(err)
		if (shouldThrow) throw err
	}

	function addChild(frame, childNode) {
		if (!frame.node) return
		if (!useBatchedAppend) {
			frame.node.appendChild(childNode)
		} else if (frame.children === null) {
			frame.children = [childNode]
		} else {
			frame.children.push(childNode)
		}
	}

	function recordLocation(node, start, end, openTagEnd) {
		if (!trackLocations || !node) return
		const rec = { node, start, end }
		if (openTagEnd !== undefined) rec.openTagEnd = openTagEnd
		pendingLocations.push(rec)
	}

	function findFosterTableIndex() {
		const top = stack[stack.length - 1]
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
		const tableFrame = stack[tableIdx]
		if (!hasNodeHooks) {
			if (tableFrame.fosterBefore === null) {
				tableFrame.fosterBefore = [node]
			} else {
				tableFrame.fosterBefore.push(node)
			}
		} else {
			insertManyBeforeNode(stack[tableIdx - 1].node, tableFrame.node, [node])
		}
	}

	function truncateStack(newLen, closeEnd) {
		if (useBatchedAppend) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				const f = stack[s]
				if (f.children !== null && f.node !== null) {
					f.node.appendChild(f.children)
				}
			}
		}
		if (fosterParenting) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				const f = stack[s]
				if (f.fosterBefore !== null && f.node !== null && s - 1 >= 0 && stack[s - 1].node !== null) {
					insertManyBeforeNode(stack[s - 1].node, f.node, f.fosterBefore)
				}
			}
		}
		if (trackLocations) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				const f = stack[s]
				if (f.locRec !== null) {
					f.locRec.end = closeEnd
					pendingLocations.push(f.locRec)
				}
			}
		}
		stack.length = newLen
		while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= newLen) {
			implicitIndices.pop()
		}
		while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= newLen) {
			barrierIndices.pop()
		}
	}

	function shouldCloseImplicitly(incomingLookupName, atOffset) {
		if (!implicitCloseMap || implicitIndices.length === 0) return
		let changed = true
		while (changed && implicitIndices.length > 0) {
			changed = false
			if (stack[stack.length - 1].inForeign) break
			for (let idxPos = implicitIndices.length - 1; idxPos >= 0; idxPos--) {
				const s = implicitIndices[idxPos]
				const frame = stack[s]
				if (frame.inForeign) break
				const rule = implicitCloseMap[frame.lookupName]

				let hardBlocked = false
				let ruleBlocked = false
				for (let bPos = barrierIndices.length - 1; bPos >= 0; bPos--) {
					const bIdx = barrierIndices[bPos]
					if (bIdx <= s) break
					const bFrame = stack[bIdx]
					if (
						bFrame.inForeign ||
						bFrame.lookupName === "template" ||
						bFrame.lookupName === "table" ||
						bFrame.lookupName === "svg" ||
						bFrame.lookupName === "math"
					) {
						hardBlocked = true
						break
					}
					if (rule && rule.barriers && rule.barriers.has(bFrame.lookupName)) {
						ruleBlocked = true
					}
				}
				if (hardBlocked) break

				if (!ruleBlocked && rule && rule.triggers.has(incomingLookupName)) {
					truncateStack(s, atOffset)
					changed = true
					break
				}
			}
		}
	}

	function canAutoCloseRange(fromTopIdx, downToIdxExclusive) {
		if (implicitCloseMap === null) return false
		for (let k = fromTopIdx; k > downToIdxExclusive; k--) {
			const frame = stack[k]
			if (frame.inForeign) return false
			const isImplicit =
				Boolean(implicitCloseMap[frame.lookupName]) ||
				(htmlMode && (frame.lookupName === "body" || frame.lookupName === "head"))
			if (!isImplicit) return false
		}
		return true
	}

	function emitTextNode(value, start, end) {
		const top = stack[stack.length - 1]
		if (!top.node) return

		let val = value
		if (entityMode !== null && !top.inRawNonRcdata) {
			val = decodeEntities(val, entityMode, customEntities)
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
			)
		}

		if (onText) {
			val = onText(val, { parent: top.node })
			if (val === null) return
			if (typeof val !== "string") throw new TypeError("Expected the result of 'onText' to be a string")
		}

		if (hasTextTransforms && !top.xmlSpacePreserve && !top.preserveWS) {
			if (trimText) val = val.trim()
			if (truncateText) val = truncateWhitespace(val)
			if (ignoreEmptyText && isAllWhitespace(val)) return
		}

		textInit.value = val
		const tNode = new Node(textInit)
		recordLocation(tNode, start, end)

		const fosterTableIdx = findFosterTableIndex()
		if (fosterTableIdx !== -1 && !isAllWhitespace(val)) {
			fosterNode(fosterTableIdx, tNode)
			return
		}

		addChild(top, tNode)
	}

	function flushPendingText() {
		if (!coalesceText || pendingTextStart === -1) return
		const val = pendingTextVal
		const s = pendingTextStart
		const e = pendingTextEnd
		pendingTextVal = ""
		pendingTextStart = -1
		pendingTextEnd = -1
		emitTextNode(val, s, e)
	}

	const handlers = {
		onXmlDecl(raw, start) {
			flushPendingText()
			doc.setXmlDeclaration(parseXmlDeclaration(raw, { strict, startIndex: start, onError }))
		},

		onDoctype(raw, start) {
			flushPendingText()
			const decl = parseDoctypeDeclaration(raw, { strict, startIndex: start, onError })
			doc.setDoctypeDeclaration(decl)
			if (expandDtdEntities && decl.internalSubset) {
				for (const rule of decl.internalSubset) {
					if (
						EntityDeclaration.isEntityDeclaration(rule) &&
						rule.isInternal &&
						!rule.isParameterEntityDeclaration &&
						rule.name &&
						typeof rule.value === "string"
					) {
						if (customEntities === null) customEntities = Object.create(null)
						customEntities[rule.name] = rule.value
					}
				}
			}
		},

		onPI(target, value, start, end) {
			flushPendingText()
			const top = stack[stack.length - 1]
			if (ignoreProcessingInstructions || !top.node) return
			piInit.value = value
			const piNode = new Node(piInit)
			if (target && target.trim().length > 0) {
				piNode.setName(target)
			}
			recordLocation(piNode, start, end)
			addChild(top, piNode)
		},

		onComment(value, start, end) {
			flushPendingText()
			const top = stack[stack.length - 1]
			if (ignoreComments || !top.node) return
			let val = trimComments ? value.trim() : value
			if (onComment) {
				val = onComment(val, { parent: top.node })
				if (val === null) return
				if (typeof val !== "string") throw new TypeError("Expected the result of 'onComment' to be a string")
			}
			commentInit.value = val
			const cNode = new Node(commentInit)
			recordLocation(cNode, start, end)
			addChild(top, cNode)
		},

		onCDATA(value, start, end) {
			flushPendingText()
			const top = stack[stack.length - 1]
			if (ignoreCDATA || !top.node) return
			let val = value
			if (onCDATA) {
				val = onCDATA(val, { parent: top.node })
				if (val === null) return
				if (typeof val !== "string") throw new TypeError("Expected the result of 'onCDATA' to be a string")
			}
			cdataInit.value = val
			const cdNode = new Node(cdataInit)
			recordLocation(cdNode, start, end)
			addChild(top, cdNode)
		},

		onText(value, start, end) {
			if (coalesceText) {
				if (pendingTextStart === -1) {
					pendingTextVal = value
					pendingTextStart = start
					pendingTextEnd = end
				} else {
					pendingTextVal += value
					pendingTextEnd = end
				}
				return
			}
			emitTextNode(value, start, end)
		},

		onOpenTag(name, attrNames, attrValues, attrHasValue, attrQuotes, attrCount, selfClosing, start, end, controller) {
			flushPendingText()
			const top = stack[stack.length - 1]
			const parentInForeign = top.inForeign
			const lookupName = htmlMode ? name.toLowerCase() : name

			let tagName
			if (htmlMode) {
				if (parentInForeign) {
					if (normalizeForeignNames && top.foreignRoot === "svg") {
						tagName = SVG_TAG_ADJUSTMENTS[lookupName] ?? name
					} else {
						tagName = name
					}
				} else {
					tagName = lookupName
				}
			} else {
				tagName = name
			}

			if (!tagName.trim().length) {
				if (strict || onError !== null) {
					reportError(new UnexpectedTokenError(name, start + 1, "Invalid whitespace-only tag name", getErrPos(start)))
				}
				return
			}

			const isForeignRoot = htmlMode && !parentInForeign && FOREIGN_ELEMENT_SET.has(lookupName)
			const activeForeignRoot = isForeignRoot ? lookupName : top.foreignRoot
			const preserveAttrCase = parentInForeign || isForeignRoot

			if (!parentInForeign && implicitCloseMap !== null) {
				shouldCloseImplicitly(lookupName, start)
			}

			let currentTop = stack[stack.length - 1]
			if (insertImpliedElements && htmlMode && !parentInForeign && currentTop.lookupName === "table" && lookupName === "tr") {
				const tbodyNode = new Node({ type: Element, name: "tbody" })
				addChild(currentTop, tbodyNode)
				const tbodyIdx = stack.length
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
				})
				if (implicitCloseMap !== null && implicitCloseMap.tbody) {
					implicitIndices.push(tbodyIdx)
				}
				currentTop = stack[stack.length - 1]
			}

			let attrs
			let hasAttrs = false
			let xmlSpaceAttr

			if (attrCount > 0) {
				if (!ignoreAttributes) {
					attrs = {}
					for (let k = 0; k < attrCount; k++) {
						const rawName = attrNames[k]
						let attrName
						if (htmlMode) {
							if (preserveAttrCase) {
								if (normalizeForeignNames) {
									const lowerA = rawName.toLowerCase()
									attrName =
										activeForeignRoot === "svg"
											? (SVG_ATTR_ADJUSTMENTS[lowerA] ?? rawName)
											: activeForeignRoot === "math"
												? (MATHML_ATTR_ADJUSTMENTS[lowerA] ?? rawName)
												: rawName
								} else {
									attrName = rawName
								}
							} else {
								attrName = rawName.toLowerCase()
							}
						} else {
							attrName = rawName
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
								)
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
							)
						}

						let attrVal
						if (attrHasValue[k]) {
							attrVal = entityMode !== null ? decodeEntities(attrValues[k], entityMode, customEntities) : attrValues[k]
						} else {
							attrVal = hasBooleanFn
								? (() => {
										const r = booleanAttributeValue(attrName, tagName)
										return r === undefined || r === null ? "" : String(r)
									})()
								: booleanAttributeValue
						}

						if (hasAttrTransforms) {
							if (trimAttributes) attrVal = attrVal.trim()
							if (truncateAttributes) attrVal = truncateWhitespace(attrVal)
						}

						if (onAttribute) {
							const hookRes = onAttribute(attrName, attrVal, {
								name: tagName,
								attributes: { ...attrs }
							})
							if (hookRes === null) continue
							if (
								Array.isArray(hookRes) &&
								typeof hookRes[0] === "string" &&
								hookRes[0].trim().length > 0 &&
								(typeof hookRes[1] === "string" ||
									typeof hookRes[1] === "number" ||
									typeof hookRes[1] === "boolean")
							) {
								attrName = hookRes[0]
								attrVal = String(hookRes[1])
							}
						}

						setAttrSafe(attrs, attrName, attrVal)
						hasAttrs = true
						if (respectXmlSpace && attrName === "xml:space") xmlSpaceAttr = attrVal
					}
				} else if (respectXmlSpace) {
					for (let k = 0; k < attrCount; k++) {
						if (attrNames[k] === "xml:space" && attrHasValue[k]) xmlSpaceAttr = attrValues[k]
					}
				}
			}

			const isPlaintext = htmlMode && !parentInForeign && lookupName === "plaintext"
			const isRawText = !isPlaintext && hasRawText && !parentInForeign && Boolean(rawTextMap[lookupName])
			const isVoid = !isPlaintext && hasVoid && !isRawText && !parentInForeign && Boolean(voidMap[lookupName])

			let elNode
			if (isVoid) {
				voidInit.name = tagName
				voidInit.attributes = hasAttrs ? attrs : undefined
				elNode = new Node(voidInit)
			} else {
				elInit.name = tagName
				elInit.attributes = hasAttrs ? attrs : undefined
				elNode = new Node(elInit)
			}

			if (onElement) {
				const hookNode = onElement(elNode, { parent: currentTop.node, selfClosing })
				if (hookNode === null) {
					elNode = null
				} else if (Node.isNode(hookNode)) {
					elNode = hookNode
				}
			}

			let nextNsScope = currentTop.nsScope
			if (resolveNamespaces && elNode !== null) {
				const nsRes = resolveElementNamespaces(
					tagName,
					hasAttrs ? attrs : undefined,
					currentTop.nsScope,
					strict,
					start,
					strict || onError !== null ? () => getErrPos(start) : null,
					onError
				)
				nextNsScope = nsRes.scope
				setNamespace(elNode, nsRes.info)
			}

			const fosterTableIdx = elNode !== null && !TABLE_VALID_CHILDREN.has(lookupName) ? findFosterTableIndex() : -1
			if (elNode !== null) {
				if (fosterTableIdx !== -1) {
					fosterNode(fosterTableIdx, elNode)
				} else {
					addChild(currentTop, elNode)
				}
			}

			if (isPlaintext) {
				const locRec = trackLocations && elNode ? { node: elNode, start, openTagEnd: end, end } : null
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
				})
				controller.enterPlaintext()
				return
			}

			if (isVoid || selfClosing) {
				recordLocation(elNode, start, end, end)
				return
			}

			let childInForeign = parentInForeign
			let childForeignRoot = activeForeignRoot
			if (htmlMode) {
				if (isForeignRoot) {
					childInForeign = true
					childForeignRoot = lookupName
				} else if (parentInForeign && INTEGRATION_POINT_SET.has(lookupName)) {
					childInForeign = false
					childForeignRoot = null
				}
			}

			let xmlSpacePreserve = currentTop.xmlSpacePreserve
			if (respectXmlSpace && xmlSpaceAttr !== undefined) {
				const normalizedSpace = xmlSpaceAttr.trim().toLowerCase()
				if (normalizedSpace === "preserve") xmlSpacePreserve = true
				else if (normalizedSpace === "default") xmlSpacePreserve = false
			}

			const preserveWS = currentTop.preserveWS || (hasPreserveWS && Boolean(preserveWhitespaceMap[lookupName]))
			const inRawNonRcdata = isRawText && !(htmlMode && HTML_RCDATA_ELEMENTS.has(lookupName))
			const locRec = trackLocations && elNode ? { node: elNode, start, openTagEnd: end, end } : null

			const newIdx = stack.length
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
			})
			if (implicitCloseMap !== null) {
				if (!childInForeign && implicitCloseMap[lookupName]) {
					implicitIndices.push(newIdx)
				}
				if (childInForeign || allBarriers.has(lookupName)) {
					barrierIndices.push(newIdx)
				}
			}

			if (isRawText) {
				controller.enterRawText(tagName, htmlMode && !parentInForeign)
			}
		},

		onCloseTag(name, start, end) {
			flushPendingText()
			const top = stack[stack.length - 1]
			const closeLookup = htmlMode ? name.toLowerCase() : name

			if (stack.length > 1 && top.lookupName === closeLookup) {
				truncateStack(stack.length - 1, end)
				return
			}

			if (hasVoid && !top.inForeign && voidMap[closeLookup] && (!hasRawText || !rawTextMap[closeLookup])) {
				let onStack = false
				for (let s = stack.length - 1; s >= 1; s--) {
					if (stack[s].lookupName === closeLookup) {
						onStack = true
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
						)
					}
					return
				}
			}

			let matchIdx = -1
			for (let s = stack.length - 1; s >= 1; s--) {
				if (stack[s].lookupName === closeLookup) {
					matchIdx = s
					break
				}
			}

			if (strict) {
				if (matchIdx !== -1 && canAutoCloseRange(stack.length - 1, matchIdx)) {
					truncateStack(matchIdx, end)
					return
				}

				const expected = stack.length > 1 ? stack[stack.length - 1].node?.name : (contextTag ?? "Document")
				reportError(
					new UnmatchedClosingTag(
						start + 1,
						`Expected closing tag for <${expected}>, instead found </${name}>`,
						getErrPos(start)
					),
					true
				)
			}

			if (onError !== null) {
				if (matchIdx === -1) {
					reportError(
						new UnmatchedClosingTag(start + 1, `Unmatched closing tag </${name}>`, getErrPos(start)),
						false
					)
				} else if (!canAutoCloseRange(stack.length - 1, matchIdx)) {
					const expected = stack[stack.length - 1].node?.name ?? stack[stack.length - 1].lookupName
					reportError(
						new UnmatchedClosingTag(
							start + 1,
							`Expected closing tag for <${expected}>, instead found </${name}>`,
							getErrPos(start)
						),
						false
					)
				}
			}

			if (matchIdx !== -1) {
				let reopenedFormatting = null
				if (adoptionAgency && matchIdx < stack.length - 1) {
					const tagCounts = Object.create(null)
					for (let k = stack.length - 1; k > matchIdx; k--) {
						const frame = stack[k]
						if (!frame.inForeign && frame.node && HTML_FORMATTING_ELEMENTS.has(frame.lookupName)) {
							const count = tagCounts[frame.lookupName] ?? 0
							if (count >= 3) continue
							tagCounts[frame.lookupName] = count + 1
							if (reopenedFormatting === null) reopenedFormatting = []
							reopenedFormatting.push(frame)
							if (reopenedFormatting.length >= 8) break
						}
					}
					if (reopenedFormatting !== null) reopenedFormatting.reverse()
				}

				truncateStack(matchIdx, end)

				if (reopenedFormatting !== null) {
					for (let r = 0; r < reopenedFormatting.length; r++) {
						const fmt = reopenedFormatting[r]
						const fmtAttrs = fmt.node.attributes
						const hasFmtAttrs = Object.keys(fmtAttrs).length > 0
						const clone = new Node({
							type: Element,
							name: fmt.node.name,
							attributes: hasFmtAttrs ? fmtAttrs : undefined
						})
						const parentFrame = stack[stack.length - 1]
						addChild(parentFrame, clone)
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
						})
					}
				}
			}
		}
	}

	function finish(totalLen) {
		flushPendingText()

		if ((strict || onError !== null) && stack.length > 1) {
			const unclosed = stack[stack.length - 1].node?.name ?? stack[stack.length - 1].lookupName
			reportError(new UnmatchedClosingTag(totalLen, `Unexpected end of input: unclosed element <${unclosed}>`))
		}

		if (useBatchedAppend) {
			for (let s = stack.length - 1; s >= 0; s--) {
				const f = stack[s]
				if (f.children !== null && f.node !== null) {
					f.node.appendChild(f.children)
				}
			}
		}

		if (fosterParenting) {
			for (let s = stack.length - 1; s >= 1; s--) {
				const f = stack[s]
				if (f.fosterBefore !== null && f.node !== null && stack[s - 1].node !== null) {
					insertManyBeforeNode(stack[s - 1].node, f.node, f.fosterBefore)
				}
			}
		}

		if (xmlStrict && contextLookup === null) {
			let rootElementCount = 0
			for (const child of doc.children) {
				if (Node.isElement(child)) rootElementCount++
			}
			if (rootElementCount !== 1) {
				reportError(
					new UnexpectedTokenError(
						"EOF",
						totalLen,
						`Expected exactly 1 root element in strict XML mode, found ${rootElementCount}`
					),
					true
				)
			}
		}

		if (wrapDocument) {
			wrapInHtmlDocument(doc)
		}

		if (trackLocations) {
			for (let s = stack.length - 1; s >= 1; s--) {
				const f = stack[s]
				if (f.locRec !== null) {
					f.locRec.end = totalLen
					pendingLocations.push(f.locRec)
				}
			}
			const idx = locationIndex ?? new LocationIndex(getErrData())
			for (let i = 0; i < pendingLocations.length; i++) {
				const rec = pendingLocations[i]
				setLocation(rec.node, idx.resolve(rec))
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
