import { STATE, TOKEN } from "./constants.js"
import { LocationIndex } from "./locations.js"
import { UnexpectedTokenError } from "./utils/errors.js"

const EMPTY_ATTRS = Object.freeze([])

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
	let p = pos + 1
	if (allowTagWhitespace) {
		while (p < data.length && isAsciiWsCode(data.charCodeAt(p))) p++
	}
	return data.charCodeAt(p) === 62 // '>'
}

export function computeLineCol(data, targetIndex) {
	let line = 1
	let col = 1
	const limit = Math.min(targetIndex, data.length)
	for (let k = 0; k < limit; k++) {
		if (data.charCodeAt(k) === 10) {
			line++
			col = 1
		} else {
			col++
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
export function tokenizeStream(data, options, handlers) {
	const xmlStrict = Boolean(options.xmlStrict)
	const strict = xmlStrict || Boolean(options.strict)
	const htmlMode = Boolean(options.htmlMode)
	const allowTagWhitespace = xmlStrict ? false : options.allowTagWhitespace !== false
	const stripBOM = options.stripBOM !== false
	const isPartialChunk = Boolean(options.isPartialChunk)
	const streamState = options.streamState ?? null
	const offsetBase = options.offsetBase ?? 0
	const onSnapshot = typeof options.onSnapshot === "function" ? options.onSnapshot : null
	const onError = typeof options.onError === "function" ? options.onError : null
	const externalGetErrPos = typeof options.getErrPos === "function" ? options.getErrPos : null
	let lazyLocIndex = null

	const len = data.length
	let i = 0
	let line = 1
	let column = 1

	if (stripBOM && offsetBase === 0 && len > 0 && data.charCodeAt(0) === 0xfeff) {
		i = 1
	}

	if (xmlStrict) {
		for (let k = i; k < len; k++) {
			const code = data.charCodeAt(k)
			if (code < 0x20 && code !== 9 && code !== 10 && code !== 13) {
				const err = new UnexpectedTokenError(
					data[k],
					offsetBase + k + 1,
					"Illegal XML 1.0 control character",
					errPosAt(k)
				)
				if (onError !== null) onError(err)
				throw err
			}
		}
	}

	let pendingText = ""
	let textStart = -1

	let rawTextTarget = streamState ? streamState.rawTextTarget : null
	let rawTextCaseInsensitive = streamState ? Boolean(streamState.rawTextCaseInsensitive) : false
	let rawTextFromContext = streamState ? Boolean(streamState.rawTextFromContext) : false
	let inPlaintext = streamState ? Boolean(streamState.inPlaintext) : false

	// Reused scratch arrays (zero per-tag allocations)
	const attrNames = []
	const attrValues = []
	const attrHasValue = []
	const attrQuotes = []
	const visitedAttrPos = []

	// Lazy caches to guarantee O(n) worst-case complexity on hostile rollback inputs
	let cachedNextGt = -2
	let noDqFrom = len + 1
	let noSqFrom = len + 1
	let abortedAttrPositions = null

	const controller = {
		enterRawText(tagName, caseInsensitive = false) {
			rawTextTarget = tagName
			rawTextCaseInsensitive = Boolean(caseInsensitive)
			rawTextFromContext = false
		},
		enterPlaintext() {
			inPlaintext = true
		}
	}

	function errPosAt(idx) {
		if (onSnapshot) return { line, column }
		if (externalGetErrPos !== null) return externalGetErrPos(offsetBase + idx)
		if (onError !== null) {
			if (lazyLocIndex === null) lazyLocIndex = new LocationIndex(data)
			return lazyLocIndex.positionAt(idx)
		}
		return computeLineCol(data, idx)
	}

	function reportError(char, charNumber, message, posIdx) {
		const err = new UnexpectedTokenError(char, charNumber, message, errPosAt(posIdx))
		if (onError !== null) onError(err)
		if (strict) throw err
	}

	function advanceTo(targetIdx, state = STATE.DATA) {
		if (!onSnapshot) {
			i = targetIdx
			return
		}
		while (i < targetIdx) {
			const ch = data[i]
			onSnapshot({
				char: ch,
				index: offsetBase + i,
				line,
				column,
				state
			})
			if (ch === "\n") {
				line++
				column = 1
			} else {
				column++
			}
			i++
		}
	}

	function appendText(slice, startIdx) {
		if (textStart === -1) {
			textStart = startIdx
			pendingText = slice
		} else {
			pendingText += slice
		}
	}

	function flushText(endIdx) {
		if (textStart === -1) return
		const value = pendingText
		const start = textStart
		pendingText = ""
		textStart = -1
		handlers.onText(value, offsetBase + start, offsetBase + endIdx, controller)
	}

	function saveStreamState() {
		if (streamState) {
			streamState.rawTextTarget = rawTextTarget
			streamState.rawTextCaseInsensitive = rawTextCaseInsensitive
			streamState.rawTextFromContext = rawTextFromContext
			streamState.inPlaintext = inPlaintext
		}
	}

	function pauseAt(cutIdx) {
		flushText(cutIdx)
		saveStreamState()
		return cutIdx
	}

	function consumeRawText() {
		const target = rawTextTarget
		const caseInsensitive = rawTextCaseInsensitive
		const lowerTarget = caseInsensitive ? target.toLowerCase() : target
		const targetLen = target.length
		const rawStart = i

		let pos = i
		while (pos < len) {
			const closeIdx = data.indexOf("</", pos)
			if (closeIdx === -1) {
				if (isPartialChunk) {
					// Keep trailing '<' in case next chunk starts with '/'
					const cut = len > rawStart && data.charCodeAt(len - 1) === 60 ? len - 1 : len
					if (cut > rawStart) {
						handlers.onText(data.slice(rawStart, cut), offsetBase + rawStart, offsetBase + cut, controller)
					}
					advanceTo(cut, STATE.RAW_TEXT)
					saveStreamState()
					return cut
				}
				const fromContext = rawTextFromContext
				rawTextTarget = null
				rawTextCaseInsensitive = false
				rawTextFromContext = false
				if (!fromContext && (strict || onError !== null)) {
					reportError("EOF", offsetBase + len, `Unterminated raw text element <${target}>`, len)
				}
				if (len > rawStart) {
					handlers.onText(data.slice(rawStart, len), offsetBase + rawStart, offsetBase + len, controller)
				}
				advanceTo(len, STATE.RAW_TEXT)
				return len
			}

			const nameStart = closeIdx + 2
			const nameEnd = nameStart + targetLen
			if (nameEnd <= len) {
				const candidate = data.slice(nameStart, nameEnd)
				const matches = caseInsensitive ? candidate.toLowerCase() === lowerTarget : candidate === target
				if (matches) {
					let k = nameEnd
					while (k < len && isAsciiWsCode(data.charCodeAt(k))) k++
					if (k >= len && isPartialChunk) {
						if (closeIdx > rawStart) {
							handlers.onText(data.slice(rawStart, closeIdx), offsetBase + rawStart, offsetBase + closeIdx, controller)
						}
						advanceTo(closeIdx, STATE.RAW_TEXT)
						saveStreamState()
						return closeIdx
					}
					if (k < len && data.charCodeAt(k) === 62) {
						rawTextTarget = null
						rawTextCaseInsensitive = false
						rawTextFromContext = false
						if (closeIdx > rawStart) {
							handlers.onText(data.slice(rawStart, closeIdx), offsetBase + rawStart, offsetBase + closeIdx, controller)
						}
						advanceTo(closeIdx, STATE.RAW_TEXT)
						handlers.onCloseTag(candidate, offsetBase + closeIdx, offsetBase + k + 1, controller)
						advanceTo(k + 1, STATE.CLOSE_TAG_NAME)
						return -1
					}
				}
			} else if (isPartialChunk) {
				const partialName = data.slice(nameStart, len)
				const cmpTarget = caseInsensitive ? lowerTarget : target
				const cmpPartial = caseInsensitive ? partialName.toLowerCase() : partialName
				if (cmpTarget.startsWith(cmpPartial)) {
					if (closeIdx > rawStart) {
						handlers.onText(data.slice(rawStart, closeIdx), offsetBase + rawStart, offsetBase + closeIdx, controller)
					}
					advanceTo(closeIdx, STATE.RAW_TEXT)
					saveStreamState()
					return closeIdx
				}
			}

			pos = closeIdx + 2
		}

		if (isPartialChunk) {
			if (len > rawStart) {
				handlers.onText(data.slice(rawStart, len), offsetBase + rawStart, offsetBase + len, controller)
			}
			advanceTo(len, STATE.RAW_TEXT)
			saveStreamState()
			return len
		}

		const fromContext = rawTextFromContext
		rawTextTarget = null
		rawTextCaseInsensitive = false
		rawTextFromContext = false
		if (!fromContext && (strict || onError !== null)) {
			reportError("EOF", offsetBase + len, `Unterminated raw text element <${target}>`, len)
		}
		if (len > rawStart) {
			handlers.onText(data.slice(rawStart, len), offsetBase + rawStart, offsetBase + len, controller)
		}
		advanceTo(len, STATE.RAW_TEXT)
		return len
	}

	if (inPlaintext) {
		if (len > i) {
			handlers.onText(data.slice(i), offsetBase + i, offsetBase + len, controller)
			advanceTo(len, STATE.RAW_TEXT)
		}
		saveStreamState()
		return len
	}

	while (i < len) {
		if (inPlaintext) {
			if (len > i) {
				handlers.onText(data.slice(i), offsetBase + i, offsetBase + len, controller)
				advanceTo(len, STATE.RAW_TEXT)
			}
			saveStreamState()
			return len
		}

		if (rawTextTarget !== null) {
			const res = consumeRawText()
			if (res !== -1) return res
			continue
		}

		const nextLt = data.indexOf("<", i)
		if (nextLt === -1) {
			appendText(data.slice(i), i)
			advanceTo(len, STATE.DATA)
			break
		}

		if (nextLt > i) {
			appendText(data.slice(i, nextLt), i)
			advanceTo(nextLt, STATE.DATA)
		}

		const ltIdx = i

		// Case 1: Trailing '<' at EOF
		if (ltIdx + 1 >= len) {
			if (isPartialChunk) return pauseAt(ltIdx)
			if (strict || onError !== null) {
				reportError("<", offsetBase + ltIdx + 1, "Unexpected '<' at end of input", ltIdx)
			}
			appendText("<", ltIdx)
			advanceTo(ltIdx + 1, STATE.TAG_OPEN)
			break
		}

		const nextCode = data.charCodeAt(ltIdx + 1)

		// Case 2: '<!...' (Comment, CDATA, DOCTYPE, or bogus)
		if (nextCode === 33) {
			if (isPartialChunk && ltIdx + 2 >= len) return pauseAt(ltIdx)
			const c2 = data.charCodeAt(ltIdx + 2)

			// 2a: Comment <!--
			if (c2 === 45) {
				if (isPartialChunk && ltIdx + 3 >= len) return pauseAt(ltIdx)
				if (data.charCodeAt(ltIdx + 3) === 45) {
					if (isPartialChunk && ltIdx + 4 >= len) return pauseAt(ltIdx)
					flushText(ltIdx)

					// HTML5 abrupt empty comments: <!--> and <!--->
					if (data.charCodeAt(ltIdx + 4) === 62) {
						if (strict || onError !== null) {
							reportError(">", offsetBase + ltIdx + 5, "Abruptly closed comment", ltIdx)
						}
						handlers.onComment("", offsetBase + ltIdx, offsetBase + ltIdx + 5, controller)
						advanceTo(ltIdx + 5, STATE.COMMENT)
						continue
					}
					if (data.charCodeAt(ltIdx + 4) === 45) {
						if (isPartialChunk && ltIdx + 5 >= len) return pauseAt(ltIdx)
						if (data.charCodeAt(ltIdx + 5) === 62) {
							if (strict || onError !== null) {
								reportError(">", offsetBase + ltIdx + 6, "Abruptly closed comment", ltIdx)
							}
							handlers.onComment("", offsetBase + ltIdx, offsetBase + ltIdx + 6, controller)
							advanceTo(ltIdx + 6, STATE.COMMENT)
							continue
						}
					}

					const endComment = data.indexOf("-->", ltIdx + 4)
					if (endComment === -1) {
						if (isPartialChunk) return pauseAt(ltIdx)
						if (strict || onError !== null) {
							reportError("EOF", offsetBase + len, "Unterminated comment", len)
						}
						handlers.onComment(data.slice(ltIdx + 4), offsetBase + ltIdx, offsetBase + len, controller)
						advanceTo(len, STATE.COMMENT)
						continue
					}

					const commentVal = data.slice(ltIdx + 4, endComment)
					if (xmlStrict && (commentVal.includes("--") || commentVal.endsWith("-"))) {
						const err = new UnexpectedTokenError(
							"--",
							offsetBase + ltIdx + 4,
							"Invalid '--' inside XML comment",
							errPosAt(ltIdx + 4)
						)
						if (onError !== null) onError(err)
						throw err
					}
					handlers.onComment(commentVal, offsetBase + ltIdx, offsetBase + endComment + 3, controller)
					advanceTo(endComment + 3, STATE.COMMENT)
					continue
				}
			}

			// 2b: CDATA <![CDATA[
			if (c2 === 91) {
				if (isPartialChunk && len - ltIdx < 9) {
					const prefix = data.slice(ltIdx)
					const targetPrefix = strict && !htmlMode ? "<![CDATA[" : prefix.toUpperCase()
					if ("<![CDATA[".startsWith(strict && !htmlMode ? prefix : targetPrefix)) {
						return pauseAt(ltIdx)
					}
				}
				const cdataHeader = data.slice(ltIdx, ltIdx + 9)
				const isCdata = strict && !htmlMode ? cdataHeader === "<![CDATA[" : cdataHeader.toUpperCase() === "<![CDATA["
				if (isCdata) {
					flushText(ltIdx)
					const endCdata = data.indexOf("]]>", ltIdx + 9)
					if (endCdata === -1) {
						if (isPartialChunk) return pauseAt(ltIdx)
						if (strict || onError !== null) {
							reportError("EOF", offsetBase + len, "Unterminated CDATA section", len)
						}
						handlers.onCDATA(data.slice(ltIdx + 9), offsetBase + ltIdx, offsetBase + len, controller)
						advanceTo(len, STATE.CDATA)
						continue
					}

					handlers.onCDATA(data.slice(ltIdx + 9, endCdata), offsetBase + ltIdx, offsetBase + endCdata + 3, controller)
					advanceTo(endCdata + 3, STATE.CDATA)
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
					flushText(ltIdx)
					let p = ltIdx + 9
					let subsetDepth = 0
					let quote = 0

					while (p < len) {
						const code = data.charCodeAt(p)
						if (quote !== 0) {
							if (code === quote) quote = 0
							p++
							continue
						}
						if (code === 34 || code === 39) {
							quote = code
							p++
							continue
						}
						if (subsetDepth > 0 && code === 60 && data.startsWith("<!--", p)) {
							const endC = data.indexOf("-->", p + 4)
							if (endC !== -1) {
								p = endC + 3
								continue
							}
						}
						if (code === 91) {
							subsetDepth++
							p++
							continue
						}
						if (code === 93 && subsetDepth > 0) {
							subsetDepth--
							p++
							continue
						}
						if (code === 62 && subsetDepth === 0) {
							break
						}
						p++
					}

					if (p >= len || data.charCodeAt(p) !== 62) {
						if (isPartialChunk) return pauseAt(ltIdx)
						if (strict || onError !== null) {
							reportError("EOF", offsetBase + len, "Unterminated DOCTYPE declaration", len)
						}
						handlers.onDoctype(data.slice(ltIdx + 9), offsetBase + ltIdx, offsetBase + len, controller)
						advanceTo(len, STATE.DOCTYPE)
						continue
					}

					handlers.onDoctype(data.slice(ltIdx + 9, p), offsetBase + ltIdx, offsetBase + p + 1, controller)
					advanceTo(p + 1, STATE.DOCTYPE)
					continue
				}
			}

			// 2d: Bogus <!...>
			if (strict || onError !== null) {
				reportError("!", offsetBase + ltIdx + 2, "Unexpected '<!' sequence", ltIdx + 1)
			}
			const bogusEnd = data.indexOf(">", ltIdx + 2)
			if (bogusEnd === -1) {
				if (isPartialChunk) return pauseAt(ltIdx)
				flushText(ltIdx)
				handlers.onComment(data.slice(ltIdx + 2), offsetBase + ltIdx, offsetBase + len, controller)
				advanceTo(len, STATE.COMMENT)
			} else {
				flushText(ltIdx)
				handlers.onComment(data.slice(ltIdx + 2, bogusEnd), offsetBase + ltIdx, offsetBase + bogusEnd + 1, controller)
				advanceTo(bogusEnd + 1, STATE.COMMENT)
			}
			continue
		}

		// Case 3: '<?...' (XML Declaration or Processing Instruction)
		if (nextCode === 63) {
			const endPi = data.indexOf("?>", ltIdx + 2)
			if (endPi === -1 && isPartialChunk) return pauseAt(ltIdx)

			flushText(ltIdx)
			let inner
			let nextPos

			if (endPi === -1) {
				if (strict || onError !== null) {
					reportError("EOF", offsetBase + len, "Unterminated processing instruction", len)
				}
				inner = data.slice(ltIdx + 2)
				nextPos = len
			} else {
				inner = data.slice(ltIdx + 2, endPi)
				nextPos = endPi + 2
			}

			let tEnd = 0
			while (tEnd < inner.length && !isAsciiWsCode(inner.charCodeAt(tEnd))) tEnd++
			const target = inner.slice(0, tEnd)
			const isXmlTarget = strict ? target === "xml" : target.toLowerCase() === "xml"

			if (isXmlTarget) {
				handlers.onXmlDecl(inner.slice(tEnd), offsetBase + ltIdx, offsetBase + nextPos, controller)
			} else {
				let vStart = tEnd
				while (vStart < inner.length && isAsciiWsCode(inner.charCodeAt(vStart))) vStart++
				handlers.onPI(target, inner.slice(vStart), offsetBase + ltIdx, offsetBase + nextPos, controller)
			}

			advanceTo(nextPos, STATE.PI)
			continue
		}

		// Case 4: Closing tag '</...' or '< /...'
		let probe = ltIdx + 1
		let probeCode = nextCode
		if (allowTagWhitespace && isAsciiWsCode(probeCode)) {
			probe++
			while (probe < len && isAsciiWsCode(data.charCodeAt(probe))) probe++
			if (probe >= len && isPartialChunk) return pauseAt(ltIdx)
			probeCode = probe < len ? data.charCodeAt(probe) : 0
		}

		if (probe < len && probeCode === 47) {
			let p = probe + 1
			if (allowTagWhitespace) {
				while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++
			}

			const nameStart = p
			while (p < len) {
				const c = data.charCodeAt(p)
				if (isAsciiWsCode(c) || c === 62 || c === 60 || c === 47) break
				p++
			}
			const closeName = data.slice(nameStart, p)

			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++

			if (p >= len && isPartialChunk) return pauseAt(ltIdx)

			if (p < len && data.charCodeAt(p) === 62 && closeName.length > 0) {
				flushText(ltIdx)
				handlers.onCloseTag(closeName, offsetBase + ltIdx, offsetBase + p + 1, controller)
				advanceTo(p + 1, STATE.CLOSE_TAG_NAME)
				continue
			}

			if (p < len && data.charCodeAt(p) === 62 && closeName.length === 0) {
				if (strict || onError !== null) {
					reportError(">", offsetBase + p + 1, "Empty closing tag", p)
				}
				flushText(ltIdx)
				advanceTo(p + 1, STATE.CLOSE_TAG_NAME)
				continue
			}

			// Extra unexpected tokens before '>' (e.g. `</div foo>` or `</div/>`)
			if (p < len && data.charCodeAt(p) !== 60 && closeName.length > 0) {
				if (strict || onError !== null) {
					reportError(data[p], offsetBase + p + 1, "Unexpected token in closing tag", p)
				}
				const gtPos = data.indexOf(">", p)
				const ltAfter = data.indexOf("<", p)
				if (gtPos === -1 && ltAfter === -1 && isPartialChunk) return pauseAt(ltIdx)
				if (gtPos !== -1 && (ltAfter === -1 || gtPos < ltAfter)) {
					flushText(ltIdx)
					handlers.onCloseTag(closeName, offsetBase + ltIdx, offsetBase + gtPos + 1, controller)
					advanceTo(gtPos + 1, STATE.CLOSE_TAG_NAME)
					continue
				}
			}

			// Unclosed or invalid closing tag (e.g. `</` at EOF, `</div` before `<`)
			if (strict || onError !== null) {
				const errIdx = p < len ? p : len - 1
				reportError(
					data[p] ?? "EOF",
					offsetBase + (p < len ? p + 1 : len),
					"Malformed closing tag",
					errIdx
				)
			}
			appendText("<", ltIdx)
			advanceTo(ltIdx + 1, STATE.TAG_OPEN)
			continue
		}

		// Case 5: Opening / Self-Closing tag '<tagName ...>'
		let p = probe
		if (p >= len || !isTagNameStartCode(data, p, probeCode)) {
			if (strict || onError !== null) {
				const errIdx = p < len ? p : len - 1
				reportError(
					data[p] ?? "EOF",
					offsetBase + (p < len ? p + 1 : len),
					"Invalid tag name start",
					errIdx
				)
			}
			appendText("<", ltIdx)
			advanceTo(ltIdx + 1, STATE.TAG_OPEN)
			continue
		}

		if (cachedNextGt < ltIdx) {
			cachedNextGt = data.indexOf(">", ltIdx)
		}
		if (cachedNextGt === -1) {
			if (isPartialChunk) return pauseAt(ltIdx)
			if (strict || onError !== null) {
				reportError("EOF", offsetBase + len, "Unterminated tag", len)
			}
			appendText("<", ltIdx)
			advanceTo(ltIdx + 1, STATE.TAG_OPEN)
			continue
		}

		const tagNameStart = p
		p++
		while (p < len) {
			const c = data.charCodeAt(p)
			if (isAsciiWsCode(c) || c === 62 || c === 47 || c === 60 || c === 61 || c === 34 || c === 39) break
			p++
		}
		const tagName = data.slice(tagNameStart, p)

		// Fast path: zero-attribute `<tag>` or `<tag/>`
		if (p < len) {
			const afterNameCode = data.charCodeAt(p)
			if (afterNameCode === 62) {
				flushText(ltIdx)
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
				)
				advanceTo(p + 1, STATE.TAG_NAME)
				continue
			}
			if (afterNameCode === 47 && p + 1 < len && data.charCodeAt(p + 1) === 62) {
				flushText(ltIdx)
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
				)
				advanceTo(p + 2, STATE.TAG_NAME)
				continue
			}
		}

		let attrCount = 0
		let visitedCount = 0
		let selfClosing = false
		let abortedToText = false
		let needMoreChunk = false
		let tagDone = false

		while (!tagDone) {
			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++

			if (p >= len) {
				if (isPartialChunk) {
					needMoreChunk = true
					break
				}
				if (strict || onError !== null) {
					reportError("EOF", offsetBase + len, `Unterminated tag <${tagName}>`, len)
				}
				abortedToText = true
				break
			}

			if (abortedAttrPositions !== null && abortedAttrPositions.has(p)) {
				abortedToText = true
				break
			}
			visitedAttrPos[visitedCount++] = p

			const c = data.charCodeAt(p)
			if (c === 62) {
				p++
				tagDone = true
				break
			}

			if (c === 60) {
				if (strict || onError !== null) {
					reportError("<", offsetBase + p + 1, `Unexpected '<' inside tag <${tagName}>`, p)
				}
				abortedToText = true
				break
			}

			if (c === 47) {
				let slashEnd = p + 1
				if (allowTagWhitespace) {
					while (slashEnd < len && isAsciiWsCode(data.charCodeAt(slashEnd))) slashEnd++
				}
				if (slashEnd >= len && isPartialChunk) {
					needMoreChunk = true
					break
				}
				if (slashEnd < len && data.charCodeAt(slashEnd) === 62) {
					selfClosing = true
					p = slashEnd + 1
					tagDone = true
					break
				}
				if (strict || onError !== null) {
					reportError("/", offsetBase + p + 1, `Unexpected '/' inside tag <${tagName}>`, p)
				}
				p++
				continue
			}

			if (c === 61 || c === 34 || c === 39) {
				const ch = data[p]
				if (strict || onError !== null) {
					reportError(
						ch,
						offsetBase + p + 1,
						`Unexpected '${ch}' where attribute name was expected`,
						p
					)
				}
				if (c === 34 || c === 39) {
					const noQuoteFrom = c === 34 ? noDqFrom : noSqFrom
					const endQ = p + 1 >= noQuoteFrom ? -1 : data.indexOf(ch, p + 1)
					if (endQ === -1) {
						if (isPartialChunk) {
							needMoreChunk = true
							break
						}
						if (c === 34) {
							if (p + 1 < noDqFrom) noDqFrom = p + 1
						} else if (p + 1 < noSqFrom) {
							noSqFrom = p + 1
						}
						abortedToText = true
						break
					}
					p = endQ + 1
				} else {
					p++
				}
				continue
			}

			// Read attribute name
			const attrStart = p
			while (p < len) {
				const ac = data.charCodeAt(p)
				if (isAsciiWsCode(ac) || ac === 61 || ac === 62 || ac === 47 || ac === 60 || ac === 34 || ac === 39) break
				p++
			}
			const attrName = data.slice(attrStart, p)

			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++

			if (p >= len && isPartialChunk) {
				needMoreChunk = true
				break
			}

			if (p >= len || data.charCodeAt(p) !== 61) {
				if (xmlStrict) {
					const err = new UnexpectedTokenError(
						attrName,
						offsetBase + attrStart + 1,
						`Missing attribute value for '${attrName}' in strict XML mode`,
						errPosAt(attrStart)
					)
					if (onError !== null) onError(err)
					throw err
				}
				// Boolean attribute
				attrNames[attrCount] = attrName
				attrValues[attrCount] = null
				attrHasValue[attrCount] = false
				attrQuotes[attrCount] = null
				attrCount++
				continue
			}

			// Consume '='
			p++
			while (p < len && isAsciiWsCode(data.charCodeAt(p))) p++

			if (p >= len) {
				if (isPartialChunk) {
					needMoreChunk = true
					break
				}
				if (strict || onError !== null) {
					reportError("EOF", offsetBase + len, `Expected value after '${attrName}='`, len)
				}
				abortedToText = true
				break
			}

			const vcCode = data.charCodeAt(p)
			if (vcCode === 34 || vcCode === 39) {
				const quote = data[p]
				const valStart = p + 1
				const noQuoteFrom = vcCode === 34 ? noDqFrom : noSqFrom
				const closeQ = valStart >= noQuoteFrom ? -1 : data.indexOf(quote, valStart)
				if (closeQ === -1) {
					if (isPartialChunk) {
						needMoreChunk = true
						break
					}
					if (vcCode === 34) {
						if (valStart < noDqFrom) noDqFrom = valStart
					} else if (valStart < noSqFrom) {
						noSqFrom = valStart
					}
					if (strict || onError !== null) {
						reportError("EOF", offsetBase + len, `Unterminated quoted attribute '${attrName}'`, p)
					}
					abortedToText = true
					break
				}
				attrNames[attrCount] = attrName
				attrValues[attrCount] = data.slice(valStart, closeQ)
				attrHasValue[attrCount] = true
				attrQuotes[attrCount] = quote
				attrCount++
				p = closeQ + 1
			} else if (vcCode === 62 || (vcCode === 47 && isSelfCloseSlash(data, p, allowTagWhitespace))) {
				if (strict || onError !== null) {
					reportError(data[p], offsetBase + p + 1, `Missing value for attribute '${attrName}'`, p)
				}
				attrNames[attrCount] = attrName
				attrValues[attrCount] = ""
				attrHasValue[attrCount] = true
				attrQuotes[attrCount] = null
				attrCount++
			} else if (vcCode === 60) {
				if (strict || onError !== null) {
					reportError("<", offsetBase + p + 1, `Unexpected '<' after '${attrName}='`, p)
				}
				abortedToText = true
				break
			} else {
				if (xmlStrict) {
					const err = new UnexpectedTokenError(
						data[p],
						offsetBase + p + 1,
						`Attribute '${attrName}' value must be quoted in strict XML mode`,
						errPosAt(p)
					)
					if (onError !== null) onError(err)
					throw err
				}
				const valStart = p
				while (p < len) {
					const uc = data.charCodeAt(p)
					if (isAsciiWsCode(uc) || uc === 62 || uc === 60) break
					if (uc === 47 && isSelfCloseSlash(data, p, allowTagWhitespace)) break
					p++
				}
				if (p >= len && isPartialChunk) {
					needMoreChunk = true
					break
				}
				attrNames[attrCount] = attrName
				attrValues[attrCount] = data.slice(valStart, p)
				attrHasValue[attrCount] = true
				attrQuotes[attrCount] = null
				attrCount++
			}
		}

		if (needMoreChunk) {
			return pauseAt(ltIdx)
		}

		if (abortedToText) {
			if (abortedAttrPositions === null) abortedAttrPositions = new Set()
			for (let v = 0; v < visitedCount; v++) {
				abortedAttrPositions.add(visitedAttrPos[v])
			}
			appendText("<", ltIdx)
			advanceTo(ltIdx + 1, STATE.TAG_OPEN)
			continue
		}

		flushText(ltIdx)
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
		)
		advanceTo(p, STATE.TAG_NAME)
	}

	flushText(len)
	saveStreamState()
	return len
}

/**
 * Tokenizes HTML/XML markup into a stream of structural token objects.
 *
 * @param {string} data
 * @param {object} options
 * @param {(token: object, controller: { enterRawText: (tagName: string, caseInsensitive?: boolean) => void }) => void} onToken
 */
export function tokenize(data, options, onToken) {
	if (typeof options === "function") {
		onToken = options
		options = {}
	} else if (options == null) {
		options = {}
	}
	tokenizeStream(data, options, {
		onText(value, start, end, controller) {
			onToken({ type: TOKEN.TEXT, value, start, end }, controller)
		},
		onOpenTag(name, attrNames, attrValues, attrHasValue, attrQuotes, attrCount, selfClosing, start, end, controller) {
			let attributes = EMPTY_ATTRS
			if (attrCount > 0) {
				attributes = new Array(attrCount)
				for (let k = 0; k < attrCount; k++) {
					attributes[k] = {
						name: attrNames[k],
						value: attrValues[k],
						hasValue: attrHasValue[k],
						quote: attrQuotes[k]
					}
				}
			}
			onToken({ type: TOKEN.OPEN_TAG, name, attributes, selfClosing, start, end }, controller)
		},
		onCloseTag(name, start, end, controller) {
			onToken({ type: TOKEN.CLOSE_TAG, name, start, end }, controller)
		},
		onComment(value, start, end, controller) {
			onToken({ type: TOKEN.COMMENT, value, start, end }, controller)
		},
		onCDATA(value, start, end, controller) {
			onToken({ type: TOKEN.CDATA, value, start, end }, controller)
		},
		onXmlDecl(raw, start, end, controller) {
			onToken({ type: TOKEN.XML_DECLARATION, raw, start, end }, controller)
		},
		onPI(target, value, start, end, controller) {
			onToken({ type: TOKEN.PROCESSING_INSTRUCTION, target, value, start, end }, controller)
		},
		onDoctype(raw, start, end, controller) {
			onToken({ type: TOKEN.DOCTYPE, raw, start, end }, controller)
		}
	})
}
