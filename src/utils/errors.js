export class UnexpectedTokenError extends Error {
	constructor(char, charNumber, message, meta) {
		const location =
			meta && typeof meta.line === "number" && typeof meta.column === "number"
				? ` (line ${meta.line}, column ${meta.column})`
				: ""
		super(
			`Unexpected token '${char}' at character ${charNumber}${location}${
				typeof message === "string" && message.length ? ` - ${message}` : ""
			}`
		)
		this.name = "UnexpectedTokenError"
		this.char = char
		this.charNumber = charNumber
		if (meta && typeof meta.line === "number") this.line = meta.line
		if (meta && typeof meta.column === "number") this.column = meta.column

		Error.captureStackTrace(this, UnexpectedTokenError)
	}
}

export class UnmatchedClosingTag extends Error {
	constructor(charNumber, message, meta) {
		const location =
			meta && typeof meta.line === "number" && typeof meta.column === "number"
				? ` (line ${meta.line}, column ${meta.column})`
				: ""
		super(
			`A tag that was never opened is attempting to close at character ${charNumber}${location}${
				typeof message === "string" && message.length ? ` - ${message}` : ""
			}`
		)
		this.name = "UnmatchedClosingTag"
		this.charNumber = charNumber
		if (meta && typeof meta.line === "number") this.line = meta.line
		if (meta && typeof meta.column === "number") this.column = meta.column

		Error.captureStackTrace(this, UnmatchedClosingTag)
	}
}
