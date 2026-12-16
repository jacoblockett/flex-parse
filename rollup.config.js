import commonjs from "@rollup/plugin-commonjs"
import resolve from "@rollup/plugin-node-resolve"

export default [
	{
		input: "src/index.js",
		external: [/^node:/, "virty"],
		output: [
			{
				file: "dist/index.cjs",
				format: "cjs",
				exports: "named",
				footer: "module.exports = Object.assign(parse, exports);"
			},
			{
				file: "dist/index.mjs",
				format: "es"
			}
		],
		plugins: [resolve(), commonjs()]
	}
]
