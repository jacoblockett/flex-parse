import { EntityDeclaration } from "virty"
import {
	buildImplicitCloseMap,
	isAllWhitespace,
	isPlainObject,
	resolveEntityMode
} from "./builder.js"
import {
	HTML_FOREIGN_ELEMENTS,
	HTML_FOREIGN_INTEGRATION_POINTS,
	HTML_RAW_TEXT_ELEMENTS,
	HTML_VOID_ELEMENTS
} from "./constants.js"
import { parseDoctypeDeclaration, parseXmlDeclaration } from "./declarations.js"
import { decodeBuffer, normalizeLineEndingsStr } from "./encoding.js"
import { decodeEntities } from "./entities.js"
import {
	HTML_RCDATA_ELEMENTS,
	MATHML_ATTR_ADJUSTMENTS,
	SVG_ATTR_ADJUSTMENTS,
	SVG_TAG_ADJUSTMENTS
} from "./html5.js"
import { LocationIndex } from "./locations.js"
import { computeLineCol, tokenizeStream } from "./tokenizer.js"
import { UnexpectedTokenError, UnmatchedClosingTag } from "./utils/errors.js"
import hashArray from "./utils/hashArray.js"
import truncateWhitespace from "./utils/truncateWhitespace.js"

const FOREIGN_ELEMENT_SET = new Set(HTML_FOREIGN_ELEMENTS)
const INTEGRATION_POINT_SET = new Set(HTML_FOREIGN_INTEGRATION_POINTS.map(name => name.toLowerCase()))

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
export function createEventRunner(
	userHandlers = {},
	options = {},
	getErrData = () => "",
	locationIndex = null,
	coalesceText = false
) {
	if (!isPlainObject(userHandlers)) userHandlers = {}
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
	const normalizeForeignNames =
		typeof options.normalizeForeignNames === "boolean"
			? options.normalizeForeignNames
			: Boolean(options.html5Repair)

	const entityMode = resolveEntityMode(options, htmlMode)
	const expandDtdEntities =
		typeof options.expandDtdEntities === "boolean" ? options.expandDtdEntities : entityMode !== null

	const booleanAttributeValue =
		typeof options.booleanAttributeValue === "string" || typeof options.booleanAttributeValue === "function"
			? options.booleanAttributeValue
			: ""

	const onOpenTagCb = typeof userHandlers.onOpenTag === "function" ? userHandlers.onOpenTag : null
	const onCloseTagCb = typeof userHandlers.onCloseTag === "function" ? userHandlers.onCloseTag : null
	const onTextCb = typeof userHandlers.onText === "function" ? userHandlers.onText : null
	const onCommentCb = typeof userHandlers.onComment === "function" ? userHandlers.onComment : null
	const onCDATACb = typeof userHandlers.onCDATA === "function" ? userHandlers.onCDATA : null
	const onPICb =
		typeof userHandlers.onProcessingInstruction === "function" ? userHandlers.onProcessingInstruction : null
	const onXmlDeclCb = typeof userHandlers.onXmlDeclaration === "function" ? userHandlers.onXmlDeclaration : null
	const onDoctypeCb = typeof userHandlers.onDoctype === "function" ? userHandlers.onDoctype : null
	const onEndCb = typeof userHandlers.onEnd === "function" ? userHandlers.onEnd : null
	const onSnapshot = typeof options.onSnapshot === "function" ? options.onSnapshot : null

	const handlerOnError = typeof userHandlers.onError === "function" ? userHandlers.onError : null
	const optionOnError = typeof options.onError === "function" ? options.onError : null
	const onError =
		handlerOnError && optionOnError && handlerOnError !== optionOnError
			? err => {
					handlerOnError(err)
					optionOnError(err)
				}
			: (handlerOnError ?? optionOnError)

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
	const hasBooleanFn = typeof booleanAttributeValue === "function"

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
	const ctxIsRawText = Boolean(
		contextLookup !== null && !ctxIsPlaintext && hasRawText && !ctxIsForeign && rawTextMap[contextLookup]
	)
	const ctxInRawNonRcdata = ctxIsPlaintext || (ctxIsRawText && !(htmlMode && HTML_RCDATA_ELEMENTS.has(contextLookup)))
	const ctxPreserveWS =
		ctxIsPlaintext || Boolean(contextLookup !== null && hasPreserveWS && preserveWhitespaceMap[contextLookup])

	let initialRawContext = null
	if (ctxIsPlaintext) {
		initialRawContext = { plaintext: true }
	} else if (ctxIsRawText) {
		initialRawContext = {
			rawTextTarget: contextTag,
			rawTextCaseInsensitive: htmlMode
		}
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
	]
	const implicitIndices = []
	const barrierIndices = []
	if (implicitCloseMap !== null && contextLookup !== null && (ctxIsForeign || allBarriers.has(contextLookup))) {
		barrierIndices.push(0)
	}

	let customEntities = null
	let rootElementCount = 0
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

	function truncateStack(newLen, closeEnd, implicit = true) {
		if (onCloseTagCb !== null) {
			for (let s = stack.length - 1; s >= newLen; s--) {
				onCloseTagCb(stack[s].name, { start: closeEnd, end: closeEnd, implicit })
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
					truncateStack(s, atOffset, true)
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

	function emitText(value, start, end) {
		const top = stack[stack.length - 1]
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

		if (hasTextTransforms && !top.xmlSpacePreserve && !top.preserveWS) {
			if (trimText) val = val.trim()
			if (truncateText) val = truncateWhitespace(val)
			if (ignoreEmptyText && isAllWhitespace(val)) return
		}

		if (onTextCb !== null) {
			onTextCb(val, { start, end })
		}
	}

	function flushPendingText() {
		if (!coalesceText || pendingTextStart === -1) return
		const val = pendingTextVal
		const s = pendingTextStart
		const e = pendingTextEnd
		pendingTextVal = ""
		pendingTextStart = -1
		pendingTextEnd = -1
		emitText(val, s, e)
	}

	const handlers = {
		onXmlDecl(raw, start, end) {
			flushPendingText()
			if (onXmlDeclCb !== null || strict || onError !== null) {
				const decl = parseXmlDeclaration(raw, { strict, startIndex: start, onError })
				if (onXmlDeclCb !== null) onXmlDeclCb(decl, { start, end })
			}
		},

		onDoctype(raw, start, end) {
			flushPendingText()
			if (onDoctypeCb !== null || expandDtdEntities || strict || onError !== null) {
				const decl = parseDoctypeDeclaration(raw, { strict, startIndex: start, onError })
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
				if (onDoctypeCb !== null) onDoctypeCb(decl, { start, end })
			}
		},

		onPI(target, value, start, end) {
			flushPendingText()
			if (ignoreProcessingInstructions || onPICb === null) return
			onPICb(target, value, { start, end })
		},

		onComment(value, start, end) {
			flushPendingText()
			if (ignoreComments || onCommentCb === null) return
			const val = trimComments ? value.trim() : value
			onCommentCb(val, { start, end })
		},

		onCDATA(value, start, end) {
			flushPendingText()
			if (ignoreCDATA || onCDATACb === null) return
			onCDATACb(value, { start, end })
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
			emitText(value, start, end)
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

			const currentTop = stack[stack.length - 1]
			if (xmlStrict && stack.length === 1 && contextLookup === null) {
				rootElementCount++
			}

			let attrs
			let xmlSpaceAttr

			if (attrCount > 0) {
				if (!ignoreAttributes && (onOpenTagCb !== null || xmlStrict || strict || onError !== null || respectXmlSpace)) {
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

						if (onOpenTagCb !== null || (respectXmlSpace && attrName === "xml:space") || xmlStrict) {
							let attrVal
							if (attrHasValue[k]) {
								attrVal =
									entityMode !== null ? decodeEntities(attrValues[k], entityMode, customEntities) : attrValues[k]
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

							setAttrSafe(attrs, attrName, attrVal)
							if (respectXmlSpace && attrName === "xml:space") xmlSpaceAttr = attrVal
						}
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

			if (onOpenTagCb !== null) {
				onOpenTagCb(tagName, attrs ?? {}, { selfClosing, isVoid, start, end })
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
				})
				controller.enterPlaintext()
				return
			}

			if (isVoid || selfClosing) {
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

			const newIdx = stack.length
			stack.push({
				name: tagName,
				lookupName,
				inForeign: childInForeign,
				foreignRoot: childForeignRoot,
				inRawNonRcdata,
				xmlSpacePreserve,
				preserveWS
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
				const popped = stack.pop()
				while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= stack.length) {
					implicitIndices.pop()
				}
				while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= stack.length) {
					barrierIndices.pop()
				}
				if (onCloseTagCb !== null) {
					onCloseTagCb(popped.name, { start, end, implicit: false })
				}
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
					if (onCloseTagCb !== null) {
						for (let s = stack.length - 1; s > matchIdx; s--) {
							onCloseTagCb(stack[s].name, { start, end, implicit: true })
						}
						onCloseTagCb(stack[matchIdx].name, { start, end, implicit: false })
					}
					stack.length = matchIdx
					while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= matchIdx) {
						implicitIndices.pop()
					}
					while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= matchIdx) {
						barrierIndices.pop()
					}
					return
				}

				const expected = stack.length > 1 ? stack[stack.length - 1].name : (contextTag ?? "Document")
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
					const expected = stack[stack.length - 1].name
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
				if (onCloseTagCb !== null) {
					for (let s = stack.length - 1; s > matchIdx; s--) {
						onCloseTagCb(stack[s].name, { start, end, implicit: true })
					}
					onCloseTagCb(stack[matchIdx].name, { start, end, implicit: false })
				}
				stack.length = matchIdx
				while (implicitIndices.length > 0 && implicitIndices[implicitIndices.length - 1] >= matchIdx) {
					implicitIndices.pop()
				}
				while (barrierIndices.length > 0 && barrierIndices[barrierIndices.length - 1] >= matchIdx) {
					barrierIndices.pop()
				}
			}
		}
	}

	function finish(totalLen) {
		flushPendingText()

		if ((strict || onError !== null) && stack.length > 1) {
			const unclosed = stack[stack.length - 1].name
			reportError(new UnmatchedClosingTag(totalLen, `Unexpected end of input: unclosed element <${unclosed}>`))
		}

		if (stack.length > 1) {
			truncateStack(1, totalLen, true)
		}

		if (xmlStrict && contextLookup === null && rootElementCount !== 1) {
			reportError(
				new UnexpectedTokenError(
					"EOF",
					totalLen,
					`Expected exactly 1 root element in strict XML mode, found ${rootElementCount}`
				),
				true
			)
		}

		if (onEndCb !== null) {
			onEndCb()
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
export function parseEvents(data, handlers = {}, options = {}) {
	if (typeof data !== "string" && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) {
		throw new TypeError("Expected 'data' to be a string, Buffer, Uint8Array, or ArrayBuffer")
	}

	const runner = createEventRunner(handlers, options, () => text, null, false)
	let text = decodeBuffer(data, runner.encoding, runner.stripBOM)
	if (runner.normalizeLineEndings) {
		text = normalizeLineEndingsStr(text)
	}

	const streamState = runner.initialRawContext
		? {
				rawTextTarget: runner.initialRawContext.rawTextTarget ?? null,
				rawTextCaseInsensitive: Boolean(runner.initialRawContext.rawTextCaseInsensitive),
				rawTextFromContext: Boolean(runner.initialRawContext.rawTextTarget),
				inPlaintext: Boolean(runner.initialRawContext.plaintext)
			}
		: null

	tokenizeStream(
		text,
		streamState ? { ...runner.tokenizerOptions, streamState } : runner.tokenizerOptions,
		runner.handlers
	)
	runner.finish(text.length)
}
