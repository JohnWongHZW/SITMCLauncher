export const SOCIETY_CAPE_MAX_WIDTH = 1024
export const SOCIETY_CAPE_MAX_HEIGHT = 512

const MAX_LOCAL_CAPE_PNG_BYTES = 16 * 1024 * 1024
const MAX_LOCAL_CAPE_DIMENSION = 8192
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const

export interface PngDimensions {
	width: number
	height: number
}

export function readPngDimensions(bytes: Uint8Array): PngDimensions {
	if (bytes.byteLength < 24 || bytes.byteLength > MAX_LOCAL_CAPE_PNG_BYTES) {
		throw new Error('Invalid PNG image.')
	}
	for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
		if (bytes[i] !== PNG_SIGNATURE[i]) {
			throw new Error('Invalid PNG image.')
		}
	}
	if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
		throw new Error('Invalid PNG header.')
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const width = view.getUint32(16, false)
	const height = view.getUint32(20, false)
	if (
		width < 1 ||
		width > MAX_LOCAL_CAPE_DIMENSION ||
		height < 1 ||
		height > MAX_LOCAL_CAPE_DIMENSION
	) {
		throw new Error(`Unsupported PNG dimensions: ${width}x${height}.`)
	}
	return { width, height }
}

export function canDownscaleCapeForSociety(
	dimensions: PngDimensions | null | undefined,
	maxWidth = SOCIETY_CAPE_MAX_WIDTH,
): boolean {
	const limit = Math.max(64, maxWidth)
	return !!dimensions && dimensions.width > limit && dimensions.width === dimensions.height * 2
}
