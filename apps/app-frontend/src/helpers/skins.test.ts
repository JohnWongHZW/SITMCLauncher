import assert from 'node:assert/strict'
import test from 'node:test'

import { arrayBufferToBase64 } from '../../../../packages/utils/utils.ts'
import { canDownscaleCapeForSociety, readPngDimensions } from './skin-png.ts'

function makeMinimalPngHeader(width: number, height: number): Uint8Array {
	const bytes = new Uint8Array(24)
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
	// IHDR chunk length (13) + type "IHDR"
	bytes.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8)
	const view = new DataView(bytes.buffer)
	view.setUint32(16, width, false)
	view.setUint32(20, height, false)
	return bytes
}

test('arrayBufferToBase64 encodes large PNG buffers without overflowing the call stack', () => {
	const largeBuffer = new Uint8Array(500_000)
	for (let i = 0; i < largeBuffer.length; i += 1) {
		largeBuffer[i] = i & 0xff
	}

	const encoded = arrayBufferToBase64(largeBuffer)
	const expected = Buffer.from(largeBuffer).toString('base64')
	assert.equal(encoded, expected)
})

test('readPngDimensions parses IHDR dimensions and rejects non-PNG or out-of-range inputs', () => {
	assert.deepEqual(readPngDimensions(makeMinimalPngHeader(1280, 640)), {
		width: 1280,
		height: 640,
	})
	assert.deepEqual(readPngDimensions(makeMinimalPngHeader(2048, 1024)), {
		width: 2048,
		height: 1024,
	})
	assert.deepEqual(readPngDimensions(makeMinimalPngHeader(8192, 4096)), {
		width: 8192,
		height: 4096,
	})
	assert.throws(() => readPngDimensions(new Uint8Array([1, 2, 3, 4])))
	assert.throws(() => readPngDimensions(makeMinimalPngHeader(0, 512)))
	assert.throws(() => readPngDimensions(makeMinimalPngHeader(16384, 8192)))
})

test('canDownscaleCapeForSociety respects default 1024px and server-advertised limits', () => {
	assert.equal(canDownscaleCapeForSociety({ width: 1280, height: 640 }), true)
	assert.equal(canDownscaleCapeForSociety({ width: 2048, height: 1024 }), true)
	assert.equal(canDownscaleCapeForSociety({ width: 1024, height: 512 }), false)
	assert.equal(canDownscaleCapeForSociety({ width: 512, height: 256 }), false)
	assert.equal(canDownscaleCapeForSociety({ width: 1280, height: 1280 }), false)
	assert.equal(canDownscaleCapeForSociety(null), false)
	// Upgraded sitmc-launcher server plugin advertises Blessing Skin's max_texture_width (e.g. 8192)
	assert.equal(canDownscaleCapeForSociety({ width: 1280, height: 640 }, 8192), false)
	assert.equal(canDownscaleCapeForSociety({ width: 2048, height: 1024 }, 8192), false)
	assert.equal(canDownscaleCapeForSociety({ width: 4096, height: 2048 }, 2048), true)
})
