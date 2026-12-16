import { Writable } from "node:stream"
import { createTreeBuilder, isPlainObject } from "./builder.js"
import { createChunkDecoder, normalizeLineEndingsStr } from "./encoding.js"
import { createEventRunner } from "./events.js"
import { LocationIndex } from "./locations.js"
import { tokenizeStream } from "./tokenizer.js"

/**
 * Incremental, chunked HTML/XML parser producing a Virty Document Node (or emitting
 * DOM-less SAX events when `options.events` is provided).
 * Supports arbitrary string, Buffer, Uint8Array, or ArrayBuffer chunk boundaries
 * (including split BOMs, split UTF-8/UTF-16 sequences, split CRLF, and split tags).
 */
export class StreamParser {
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
		const opts = isPlainObject(options) ? options : {}
		const trackLocations = Boolean(opts.trackLocations)
		this.#eventMode = isPlainObject(opts.events)
		const needErrLoc = Boolean(
			opts.strict ||
				opts.xmlStrict ||
				typeof opts.onError === "function" ||
				(this.#eventMode && typeof opts.events.onError === "function")
		)
		this.#locationIndex = (trackLocations && !this.#eventMode) || needErrLoc ? new LocationIndex() : null
		this.#runner = this.#eventMode
			? createEventRunner(opts.events, opts, () => this.#buffer, this.#locationIndex, true)
			: createTreeBuilder(opts, () => this.#buffer, this.#locationIndex, true)

		this.#decoder = createChunkDecoder(this.#runner.encoding, this.#runner.stripBOM)
		this.#normalizeLineEndings = this.#runner.normalizeLineEndings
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
				}
	}

	#normalizeDecoded(str) {
		if (!this.#normalizeLineEndings || !str.length) return str
		if (this.#trailingCr) {
			this.#trailingCr = false
			if (str.charCodeAt(0) === 10) {
				str = str.slice(1)
			}
		}
		if (!str.length) return ""
		this.#trailingCr = str.charCodeAt(str.length - 1) === 13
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

		let str = this.#decoder.decode(chunk)
		str = this.#normalizeDecoded(str)
		if (!str.length) return this

		if (this.#locationIndex) {
			const tailStart = this.#offsetBase + this.#buffer.length
			this.#locationIndex.append(str, tailStart)
		}

		const combined = this.#buffer.length ? this.#buffer + str : str
		const consumed = tokenizeStream(
			combined,
			{
				...this.#runner.tokenizerOptions,
				isPartialChunk: true,
				streamState: this.#streamState,
				offsetBase: this.#offsetBase
			},
			this.#runner.handlers
		)

		this.#offsetBase += consumed
		this.#buffer = consumed < combined.length ? combined.slice(consumed) : ""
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
		if (finalChunk !== undefined) this.write(finalChunk)
		this.#ended = true

		const flushed = this.#normalizeDecoded(this.#decoder.flush())
		if (flushed.length && this.#locationIndex) {
			this.#locationIndex.append(flushed, this.#offsetBase + this.#buffer.length)
		}

		const tail = flushed.length ? this.#buffer + flushed : this.#buffer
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
			)
			this.#offsetBase += tail.length
			this.#buffer = ""
		}

		const result = this.#runner.finish(this.#offsetBase)
		return this.#eventMode ? null : result
	}

	/**
	 * Returns a Node.js `Writable` stream wrapping this `StreamParser`.
	 * Once finished, the parsed Virty Document is available on `writable.document` (or `null` in SAX mode).
	 *
	 * @returns {Writable & { document: import("virty").Node | null }}
	 */
	toWritable() {
		const parser = this
		const writable = new Writable({
			decodeStrings: false,
			write(chunk, _encoding, callback) {
				try {
					parser.write(chunk)
					callback()
				} catch (err) {
					callback(err)
				}
			},
			final(callback) {
				try {
					writable.document = parser.end()
					callback()
				} catch (err) {
					callback(err)
				}
			}
		})
		writable.document = null
		return writable
	}
}

/**
 * Factory helper returning a new `StreamParser` instance.
 *
 * @param {object} [options]
 * @returns {StreamParser}
 */
export function createStreamParser(options = {}) {
	return new StreamParser(options)
}

/**
 * Consumes an async iterable / Node Readable stream and resolves with the parsed Virty Document Node.
 *
 * @param {AsyncIterable<string|ArrayBuffer|ArrayBufferView>} readable
 * @param {object} [options]
 * @returns {Promise<import("virty").Node>}
 */
export async function parseStream(readable, options = {}) {
	const parser = new StreamParser(options)
	for await (const chunk of readable) {
		parser.write(chunk)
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
export async function parseEventsStream(readable, handlers = {}, options = {}) {
	const parser = new StreamParser({ ...options, events: handlers })
	for await (const chunk of readable) {
		parser.write(chunk)
	}
	parser.end()
}
