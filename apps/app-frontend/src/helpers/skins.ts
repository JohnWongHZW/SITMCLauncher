import { arrayBufferToBase64 } from '@modrinth/utils'
import { invoke } from '@tauri-apps/api/core'

import {
	canDownscaleCapeForSociety,
	type PngDimensions,
	readPngDimensions,
	SOCIETY_CAPE_MAX_HEIGHT,
	SOCIETY_CAPE_MAX_WIDTH,
} from './skin-png.ts'

export {
	canDownscaleCapeForSociety,
	type PngDimensions,
	readPngDimensions,
	SOCIETY_CAPE_MAX_HEIGHT,
	SOCIETY_CAPE_MAX_WIDTH,
}

export interface Cape {
	id: string
	name: string
	texture: string
	is_equipped: boolean
}

export interface SiteSkinLimits {
	max_texture_width?: number | null
	max_upload_file_size_kb?: number | null
}

export type SkinModel = 'CLASSIC' | 'SLIM' | 'UNKNOWN'
export type SkinSource = 'default' | 'custom_external' | 'custom'

export interface Skin {
	texture_key: string
	name?: string
	section?: string
	variant: SkinModel
	cape_id?: string
	texture: string
	source: SkinSource
	is_equipped: boolean
}

export interface SkinTextureUrl {
	original: string
	normalized: string
}

export const DEFAULT_MODEL_SORTING = ['Steve', 'Alex'] as string[]

export const DEFAULT_MODELS: Record<string, SkinModel> = {
	Steve: 'CLASSIC',
	Alex: 'SLIM',
	Zuri: 'CLASSIC',
	Sunny: 'CLASSIC',
	Noor: 'SLIM',
	Makena: 'SLIM',
	Kai: 'CLASSIC',
	Efe: 'SLIM',
	Ari: 'CLASSIC',
}

export function filterSavedSkins(list: Skin[]) {
	const customSkins = list.filter((s) => s.source !== 'default')
	fixUnknownSkins(customSkins)
	return customSkins
}

/**
 * How long a texture may take to decode before it is treated as unreadable. A
 * skin card renders behind a loading skeleton until its texture resolves, so a
 * request that never settles would leave the card loading forever.
 */
const MODEL_TYPE_TIMEOUT_MS = 8000

export async function determineModelType(texture: string): Promise<'SLIM' | 'CLASSIC'> {
	return new Promise((resolve, reject) => {
		const canvas = document.createElement('canvas')
		const context = canvas.getContext('2d')

		if (!context) {
			return reject(new Error('Failed to create canvas rendering context.'))
		}

		const image = new Image()
		let settled = false

		function settle(result: 'SLIM' | 'CLASSIC' | Error) {
			if (settled) return
			settled = true
			window.clearTimeout(timeout)
			image.onload = null
			image.onerror = null

			if (result instanceof Error) {
				reject(result)
			} else {
				resolve(result)
			}
		}

		const timeout = window.setTimeout(
			() => settle(new Error('Timed out reading the skin texture.')),
			MODEL_TYPE_TIMEOUT_MS,
		)

		// The texture server does not send CORS headers, so a cross-origin byte
		// read is not available; the canvas then throws and the caller falls back
		// to the classic model. Asking for CORS instead would make an image that
		// never fires either event, which is what left cards loading forever.
		image.src = texture

		image.onload = () => {
			try {
				canvas.width = image.width
				canvas.height = image.height

				context.drawImage(image, 0, 0)

				const armX = 54
				const armY = 20
				const armWidth = 2
				const armHeight = 12
				const imageData = context.getImageData(armX, armY, armWidth, armHeight).data
				for (let alphaIndex = 3; alphaIndex < imageData.length; alphaIndex += 4) {
					if (imageData[alphaIndex] !== 0) {
						settle('CLASSIC')
						return
					}
				}

				settle('SLIM')
			} catch (error) {
				settle(error instanceof Error ? error : new Error(String(error)))
			}
		}

		image.onerror = () => settle(new Error('Failed to load the image.'))
	})
}

export async function fixUnknownSkins(list: Skin[]) {
	const unknownSkins = list.filter((s) => s.variant === 'UNKNOWN')
	for (const unknownSkin of unknownSkins) {
		try {
			unknownSkin.variant = await determineModelType(unknownSkin.texture)
		} catch (error) {
			console.warn('Failed to determine the model of a skin, assuming classic:', error)
			unknownSkin.variant = 'CLASSIC'
		}
	}
}

export function filterDefaultSkins(list: Skin[]) {
	return list
		.filter(
			(s) =>
				s.source === 'default' &&
				(!s.name || !(s.name in DEFAULT_MODELS) || s.variant === DEFAULT_MODELS[s.name]),
		)
		.sort((a, b) => {
			const aIndex = a.name ? DEFAULT_MODEL_SORTING.indexOf(a.name) : -1
			const bIndex = b.name ? DEFAULT_MODEL_SORTING.indexOf(b.name) : -1
			return (aIndex === -1 ? Infinity : aIndex) - (bIndex === -1 ? Infinity : bIndex)
		})
}

export async function validateLocalPngDataUrl(dataUrl: string): Promise<PngDimensions> {
	return new Promise((resolve, reject) => {
		const image = new Image()
		let settled = false

		function settle(result: PngDimensions | Error) {
			if (settled) return
			settled = true
			window.clearTimeout(timeout)
			image.onload = null
			image.onerror = null
			if (result instanceof Error) {
				reject(result)
			} else {
				resolve(result)
			}
		}

		const timeout = window.setTimeout(
			() => settle(new Error('Timed out decoding the PNG image.')),
			MODEL_TYPE_TIMEOUT_MS,
		)

		image.onload = () => {
			if (image.naturalWidth < 1 || image.naturalHeight < 1) {
				settle(new Error('Invalid PNG image.'))
				return
			}
			settle({ width: image.naturalWidth, height: image.naturalHeight })
		}
		image.onerror = () => settle(new Error('Failed to decode the PNG image.'))
		image.src = dataUrl
	})
}

export async function resizeCapePngToMax(
	dataUrl: string,
	targetWidth = SOCIETY_CAPE_MAX_WIDTH,
	targetHeight = SOCIETY_CAPE_MAX_HEIGHT,
): Promise<Uint8Array> {
	const image = await new Promise<HTMLImageElement>((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to decode the cape image for resizing.'))
		img.src = dataUrl
	})

	const canvas = document.createElement('canvas')
	canvas.width = targetWidth
	canvas.height = targetHeight
	const context = canvas.getContext('2d')
	if (!context) {
		throw new Error('Failed to create canvas rendering context.')
	}
	context.imageSmoothingEnabled = true
	context.imageSmoothingQuality = 'high'
	context.clearRect(0, 0, targetWidth, targetHeight)
	context.drawImage(image, 0, 0, targetWidth, targetHeight)

	const blob = await new Promise<Blob>((resolve, reject) => {
		canvas.toBlob((result) => {
			if (result) {
				resolve(result)
			} else {
				reject(new Error('Failed to encode resized cape PNG.'))
			}
		}, 'image/png')
	})

	return new Uint8Array(await blob.arrayBuffer())
}

export async function get_available_capes(): Promise<Cape[]> {
	return invoke('plugin:minecraft-skins|get_available_capes', {})
}

export async function get_society_skin_limits(): Promise<SiteSkinLimits | null> {
	return invoke('plugin:minecraft-skins|get_society_skin_limits', {})
}

export async function equip_society_cape(capeId: string | null): Promise<void> {
	await invoke('plugin:minecraft-skins|equip_society_cape', { capeId })
}

export async function equip_society_appearance(
	skin: Skin | null,
	changeCape: boolean,
	capeId: string | null,
): Promise<void> {
	await invoke('plugin:minecraft-skins|equip_society_appearance', {
		skin,
		changeCape,
		capeId,
	})
}

export async function upload_society_cape(textureBlob: Uint8Array, name?: string): Promise<Cape> {
	return invoke('plugin:minecraft-skins|upload_society_cape', {
		textureBlob,
		name: name?.trim() ? name.trim() : null,
	})
}

export async function remove_society_cape(capeId: string): Promise<void> {
	await invoke('plugin:minecraft-skins|remove_society_cape', { capeId })
}

export async function validate_cape_texture(dataUrl: string): Promise<void> {
	await invoke<ArrayBuffer>('plugin:minecraft-skins|load_cape_preview_texture', {
		texture: dataUrl,
	})
}

export async function get_available_skins(): Promise<Skin[]> {
	return invoke('plugin:minecraft-skins|get_available_skins', {})
}

export async function add_and_equip_custom_skin(
	textureBlob: Uint8Array,
	variant: SkinModel,
	cape?: Cape,
): Promise<Skin> {
	return await invoke('plugin:minecraft-skins|add_and_equip_custom_skin', {
		textureBlob,
		variant,
		cape,
	})
}

export async function equip_skin(skin: Skin): Promise<void> {
	await invoke('plugin:minecraft-skins|equip_skin', {
		skin,
	})
}

export async function remove_custom_skin(skin: Skin): Promise<void> {
	await invoke('plugin:minecraft-skins|remove_custom_skin', {
		skin,
	})
}

export async function set_custom_skin_order(textureKeys: string[]): Promise<void> {
	await invoke('plugin:minecraft-skins|set_custom_skin_order', {
		textureKeys,
	})
}

export async function save_custom_skin(
	skin: Skin,
	textureBlob: Uint8Array,
	variant: SkinModel,
	cape: Cape | undefined,
	replaceTexture: boolean,
): Promise<Skin> {
	return await invoke('plugin:minecraft-skins|save_custom_skin', {
		skin,
		textureBlob,
		variant,
		cape,
		replaceTexture,
	})
}

export async function get_normalized_skin_texture(skin: Skin): Promise<string> {
	const data = await normalize_skin_texture(skin.texture, true)
	const base64 = arrayBufferToBase64(data)
	return `data:image/png;base64,${base64}`
}

const capePreviewTextures = new Map<string, Promise<string>>()

export function get_cape_preview_texture(texture: string): Promise<string> {
	const cached = capePreviewTextures.get(texture)
	if (cached) return cached
	const request = invoke<ArrayBuffer>('plugin:minecraft-skins|load_cape_preview_texture', {
		texture,
	})
		.then(
			(png) =>
				new Promise<string>((resolve, reject) => {
					const reader = new FileReader()
					reader.onload = () => resolve(String(reader.result))
					reader.onerror = () => reject(reader.error)
					reader.readAsDataURL(new Blob([png], { type: 'image/png' }))
				}),
		)
		.catch((error) => {
			capePreviewTextures.delete(texture)
			throw error
		})
	capePreviewTextures.set(texture, request)
	return request
}

export async function normalize_skin_texture(
	texture: Uint8Array | string,
	preserveInnerAlpha = false,
): Promise<Uint8Array> {
	return await invoke('plugin:minecraft-skins|normalize_skin_texture', {
		texture,
		preserveInnerAlpha,
	})
}

export async function unequip_skin(): Promise<void> {
	await invoke('plugin:minecraft-skins|unequip_skin')
}

export async function flush_pending_skin_change(): Promise<void> {
	await invoke('plugin:minecraft-skins|flush_pending_skin_change')
}

export async function flush_pending_skin_change_for_profile(profileId: string): Promise<void> {
	await invoke('plugin:minecraft-skins|flush_pending_skin_change_for_profile', {
		profileId,
	})
}

export async function get_dragged_skin_data(path: string): Promise<Uint8Array> {
	const data = await invoke('plugin:minecraft-skins|get_dragged_skin_data', { path })
	return new Uint8Array(data)
}
