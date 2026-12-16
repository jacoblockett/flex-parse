import { createTreeBuilder } from "./builder.js"
import {
	HTML_IMPLICIT_CLOSE_MAP,
	HTML_RAW_TEXT_ELEMENTS,
	HTML_VOID_ELEMENTS,
	TOKEN
} from "./constants.js"
import { decodeBuffer, normalizeLineEndingsStr } from "./encoding.js"
import { decodeEntities } from "./entities.js"
import { parseEvents } from "./events.js"
import { getLocation } from "./locations.js"
import { getNamespace } from "./namespaces.js"
import { StreamParser, createStreamParser, parseEventsStream, parseStream } from "./stream.js"
import { tokenize, tokenizeStream } from "./tokenizer.js"
import { UnexpectedTokenError, UnmatchedClosingTag } from "./utils/errors.js"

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

	const builder = createTreeBuilder(options, () => text, null, false)
	let text = decodeBuffer(data, builder.encoding, builder.stripBOM)
	if (builder.normalizeLineEndings) {
		text = normalizeLineEndingsStr(text)
	}

	const streamState = builder.initialRawContext
		? {
				rawTextTarget: builder.initialRawContext.rawTextTarget ?? null,
				rawTextCaseInsensitive: Boolean(builder.initialRawContext.rawTextCaseInsensitive),
				rawTextFromContext: Boolean(builder.initialRawContext.rawTextTarget),
				inPlaintext: Boolean(builder.initialRawContext.plaintext)
			}
		: null

	tokenizeStream(
		text,
		streamState ? { ...builder.tokenizerOptions, streamState } : builder.tokenizerOptions,
		builder.handlers
	)
	return builder.finish(text.length)
}

export default parse
export {
	parse,
	parseEvents,
	parseEventsStream,
	TOKEN,
	tokenize,
	tokenizeStream,
	StreamParser,
	createStreamParser,
	parseStream,
	decodeEntities,
	getLocation,
	getNamespace,
	UnexpectedTokenError,
	UnmatchedClosingTag,
	HTML_VOID_ELEMENTS,
	HTML_RAW_TEXT_ELEMENTS,
	HTML_IMPLICIT_CLOSE_MAP
}
