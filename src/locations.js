const locationMap = new WeakMap()

/**
 * Attaches source location metadata to a Virty Node.
 *
 * @param {object} node
 * @param {object} loc
 */
export function setLocation(node, loc) {
	if (node && typeof node === "object") {
		locationMap.set(node, loc)
	}
}

/**
 * Retrieves source location metadata for a Virty Node parsed with `trackLocations: true`.
 *
 * @param {object} node
 * @returns {{start: number, end: number, openTagEnd?: number, startLine: number, startColumn: number, endLine: number, endColumn: number}|undefined}
 */
export function getLocation(node) {
	return locationMap.get(node)
}

/**
 * Lazily indexes newline offsets to map character offsets to 1-based `{ line, column }` in O(log L).
 */
export class LocationIndex {
	#lineStarts

	/**
	 * @param {string} [initialData]
	 */
	constructor(initialData = "") {
		this.#lineStarts = [0]
		if (initialData) this.append(initialData, 0)
	}

	/**
	 * Indexes newline positions within a chunk starting at `baseOffset`.
	 *
	 * @param {string} chunk
	 * @param {number} baseOffset
	 */
	append(chunk, baseOffset) {
		let pos = -1
		while ((pos = chunk.indexOf("\n", pos + 1)) !== -1) {
			this.#lineStarts.push(baseOffset + pos + 1)
		}
	}

	/**
	 * Converts a 0-based character offset to 1-based `{ line, column }`.
	 *
	 * @param {number} offset
	 * @returns {{line: number, column: number}}
	 */
	positionAt(offset) {
		const starts = this.#lineStarts
		let lo = 0
		let hi = starts.length - 1
		while (lo <= hi) {
			const mid = (lo + hi) >>> 1
			if (starts[mid] <= offset) {
				lo = mid + 1
			} else {
				hi = mid - 1
			}
		}
		const lineIdx = Math.max(0, lo - 1)
		return {
			line: lineIdx + 1,
			column: offset - starts[lineIdx] + 1
		}
	}

	/**
	 * Resolves start/end line & column fields on a pending location record.
	 *
	 * @param {{start: number, end: number, openTagEnd?: number}} rawLoc
	 * @returns {{start: number, end: number, openTagEnd?: number, startLine: number, startColumn: number, endLine: number, endColumn: number}}
	 */
	resolve(rawLoc) {
		const s = this.positionAt(rawLoc.start)
		const e = this.positionAt(rawLoc.end)
		const resolved = {
			start: rawLoc.start,
			end: rawLoc.end,
			startLine: s.line,
			startColumn: s.column,
			endLine: e.line,
			endColumn: e.column
		}
		if (rawLoc.openTagEnd !== undefined) {
			resolved.openTagEnd = rawLoc.openTagEnd
		}
		return resolved
	}
}
