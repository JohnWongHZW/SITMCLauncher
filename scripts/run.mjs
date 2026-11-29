#!/usr/bin/env node
import { spawn } from 'child_process'
import { existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const [scriptName, ...args] = process.argv.slice(2)

if (!scriptName) {
	console.error('Usage: pnpm scripts <script-name> [args...]')
	console.error('Example: pnpm scripts coverage-i18n --verbose')
	process.exit(1)
}

const scriptPath = join(__dirname, `${scriptName}.ts`)

// Keep arguments out of a shell so metacharacters cannot become commands.
const corepackPnpx = join(
	dirname(process.execPath),
	'node_modules',
	'corepack',
	'dist',
	'pnpx.js',
)
const nodeMajor = Number(process.versions.node.split('.')[0] ?? 0)
let command
let commandArgs
if (nodeMajor >= 24) {
	command = process.execPath
	commandArgs = [scriptPath, ...args]
} else if (process.platform === 'win32' && existsSync(corepackPnpx)) {
	command = process.execPath
	commandArgs = [corepackPnpx, 'tsx', scriptPath, ...args]
} else {
	command = process.platform === 'win32' ? 'pnpx.cmd' : 'pnpx'
	commandArgs = ['tsx', scriptPath, ...args]
}
const child = spawn(command, commandArgs, {
	stdio: 'inherit',
})

child.on('exit', (code) => {
	process.exit(code ?? 0)
})
