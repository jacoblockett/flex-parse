const textDecoderCache = new Map()

function getStatelessDecoder(encoding, stripBOM) {
	const key = `${encoding}\0${stripBOM ? "1" : "0"}`
	let decoder = textDecoderCache.get(key)
	if (decoder === undefined) {
		decoder = new TextDecoder(encoding, { ignoreBOM: !stripBOM })
		textDecoderCache.set(key, decoder)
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
export function normalizeLineEndingsStr(str) {
	if (str.indexOf("\r") === -1) return str
	return str.replace(/\r\n?/g, "\n")
}

/**
 * Inspects leading bytes for a UTF-8, UTF-16LE, or UTF-16BE Byte Order Mark.
 * @param {Uint8Array} bytes
 * @returns {{ encoding: string, bomLength: number } | null}
 */
export function detectBomEncoding(bytes) {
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
export function decodeBuffer(data, encoding = null, stripBOM = true) {
	if (typeof data === "string") {
		if (stripBOM && data.charCodeAt(0) === 0xfeff) {
			return data.slice(1)
		}
		return data
	}

	const bytes = toUint8Array(data)
	if (bytes === null) {
		return String(data)
	}

	let resolvedEncoding = encoding && encoding !== "auto" ? encoding : null
	if (resolvedEncoding === null) {
		const bom = detectBomEncoding(bytes)
		resolvedEncoding = bom !== null ? bom.encoding : "utf-8"
	}

	return getStatelessDecoder(resolvedEncoding, stripBOM).decode(bytes)
}

/**
 * Creates a stateful chunk decoder for streaming string and binary inputs,
 * supporting split BOM sequences and split multi-byte characters across chunks.
 * @param {string | null} [encoding=null]
 * @param {boolean} [stripBOM=true]
 */
export function createChunkDecoder(encoding = null, stripBOM = true) {
	const explicitEncoding = encoding && encoding !== "auto" ? encoding : null
	let decoder = explicitEncoding !== null
		? new TextDecoder(explicitEncoding, { ignoreBOM: !stripBOM })
		: null
	let bomBuf = null
	let bomBytesSeen = 0
	let sawStringFirstChunk = false

	function resolveFromPendingBytes() {
		const bom = detectBomEncoding(bomBuf)
		const detected = bom !== null ? bom.encoding : "utf-8"
		decoder = new TextDecoder(detected, { ignoreBOM: !stripBOM })
		const pending = bomBuf
		bomBuf = null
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
					sawStringFirstChunk = true
					if (decoder === null && bomBuf === null) {
						// String chunks already established the stream start; avoid re-sniffing BOM on later binary chunks.
						decoder = new TextDecoder(explicitEncoding ?? "utf-8", { ignoreBOM: true })
					}
					if (stripBOM && chunk.charCodeAt(0) === 0xfeff) {
						return chunk.slice(1)
					}
				}
				return chunk
			}

			const bytes = toUint8Array(chunk)
			if (bytes === null) return String(chunk)
			if (bytes.length === 0) return ""

			if (decoder !== null) {
				return decoder.decode(bytes, { stream: true })
			}

			// Accumulate up to 3 leading bytes when sniffing for a BOM across small chunks.
			if (bomBuf === null) {
				const b0 = bytes[0]
				if (b0 !== 0xef && b0 !== 0xff && b0 !== 0xfe) {
					decoder = new TextDecoder("utf-8", { ignoreBOM: !stripBOM })
					return decoder.decode(bytes, { stream: true })
				}
				bomBuf = bytes.slice()
				bomBytesSeen = bomBuf.length
			} else {
				const combined = new Uint8Array(bomBytesSeen + bytes.length)
				combined.set(bomBuf, 0)
				combined.set(bytes, bomBytesSeen)
				bomBuf = combined
				bomBytesSeen = combined.length
			}

			const b0 = bomBuf[0]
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
			let out = ""
			if (decoder === null && bomBuf !== null) {
				out += resolveFromPendingBytes()
			}
			if (decoder !== null) {
				out += decoder.decode()
			}
			return out
		}
	}
}
