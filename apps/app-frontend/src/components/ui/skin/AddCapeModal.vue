<template>
	<NewModal ref="modal" :on-hide="handleModalHide">
		<template #title>
			<span class="text-lg font-extrabold text-contrast">
				{{ formatMessage(messages.addCapeTitle) }}
			</span>
		</template>

		<div class="flex flex-col gap-6 md:flex-row">
			<div class="h-[25rem] w-[16rem] min-w-[16rem] flex-shrink-0 md:self-center">
				<SkinPreviewRenderer
					:variant="variant"
					:texture-src="skinSrc || '/src/assets/skins/steve.png'"
					:cape-src="previewCapeUrl || undefined"
					framing="modal"
					:initial-rotation="Math.PI + Math.PI / 8"
					class="h-full w-full"
				/>
			</div>

			<div class="flex min-h-[20rem] w-full flex-col gap-4">
				<section>
					<label for="add-cape-name-input" class="mb-2 block text-base font-semibold">
						{{ formatMessage(messages.nameSection) }}
					</label>
					<input
						id="add-cape-name-input"
						v-model="capeName"
						type="text"
						maxlength="64"
						:disabled="isSaving"
						:placeholder="formatMessage(messages.namePlaceholder)"
						class="w-full rounded-lg border border-surface-4 bg-surface-3 px-3 py-2 text-sm text-contrast outline-none transition-colors placeholder:text-secondary focus:border-brand disabled:opacity-60"
					/>
				</section>

				<section>
					<h2 class="mb-2 text-base font-semibold">
						{{ formatMessage(messages.textureSection) }}
					</h2>
					<div class="flex flex-wrap items-center gap-3">
						<ButtonStyled>
							<button
								type="button"
								class="!shadow-none"
								:disabled="isSaving"
								@click="openFileBrowser"
							>
								<UploadIcon /> {{ formatMessage(messages.replaceTextureButton) }}
							</button>
						</ButtonStyled>
						<span v-if="capeDimensions" class="text-xs font-medium text-secondary">
							{{
								formatMessage(messages.detectedDimensions, {
									width: capeDimensions.width,
									height: capeDimensions.height,
								})
							}}
						</span>
					</div>
					<input
						ref="capeFileInput"
						type="file"
						accept="image/png"
						class="hidden"
						@change="onFileInputChange"
					/>
					<p class="mb-0 mt-2 text-xs text-secondary">
						{{
							formatMessage(messages.formatHint, {
								maxWidth: effectiveMaxWidth,
								maxHeight: effectiveMaxHeight,
							})
						}}
					</p>
					<div
						v-if="isOversizedCape && capeDimensions"
						class="mt-3 flex flex-col gap-2 rounded-lg border border-surface-4 bg-surface-3 p-3 text-xs text-secondary"
					>
						<p class="m-0 leading-relaxed text-contrast">
							{{
								formatMessage(messages.oversizedNotice, {
									width: capeDimensions.width,
									height: capeDimensions.height,
									maxWidth: effectiveMaxWidth,
									maxHeight: effectiveMaxHeight,
								})
							}}
						</p>
						<Checkbox
							v-model="autoResizeOversized"
							:label="
								formatMessage(messages.autoResizeOption, {
									maxWidth: effectiveMaxWidth,
									maxHeight: effectiveMaxHeight,
								})
							"
							label-class="text-xs leading-snug text-contrast"
							:disabled="isSaving"
						/>
						<div>
							<button
								type="button"
								class="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-brand underline"
								@click="openWebSkinLibrary"
							>
								<ExternalIcon class="size-3.5" />
								{{ formatMessage(messages.openWebUpload) }}
							</button>
						</div>
					</div>
				</section>
			</div>
		</div>

		<template #actions>
			<div class="flex justify-end gap-2">
				<ButtonStyled type="outlined">
					<button type="button" :disabled="isSaving" @click="hide">
						<XIcon />{{ formatMessage(commonMessages.cancelButton) }}
					</button>
				</ButtonStyled>
				<ButtonStyled color="brand">
					<button
						v-tooltip="saveTooltip"
						type="button"
						:disabled="disableSave || isSaving"
						@click="save"
					>
						<SpinnerIcon v-if="isSaving" class="animate-spin" />
						<CheckIcon v-else />
						{{ formatMessage(messages.addCapeButton) }}
					</button>
				</ButtonStyled>
			</div>
		</template>
	</NewModal>
</template>

<script setup lang="ts">
import { CheckIcon, ExternalIcon, SpinnerIcon, UploadIcon, XIcon } from '@modrinth/assets'
import {
	ButtonStyled,
	Checkbox,
	commonMessages,
	defineMessages,
	injectNotificationManager,
	NewModal,
	useVIntl,
} from '@modrinth/ui'
import SkinPreviewRenderer from '@modrinth/ui/src/components/skin/SkinPreviewRenderer.vue'
import { arrayBufferToBase64 } from '@modrinth/utils'
import { openUrl } from '@tauri-apps/plugin-opener'
import { computed, ref, useTemplateRef } from 'vue'

import { SitmcConfig } from '@/config'
import {
	canDownscaleCapeForSociety,
	type Cape,
	type PngDimensions,
	readPngDimensions,
	resizeCapePngToMax,
	type SkinModel,
	SOCIETY_CAPE_MAX_WIDTH,
	upload_society_cape,
	validateLocalPngDataUrl,
} from '@/helpers/skins.ts'

const props = defineProps<{
	skinSrc?: string
	variant?: SkinModel
	maxCapeWidth?: number
	describeError?: (error: unknown) => { title: string; text: string }
}>()

const emit = defineEmits<{
	(
		event: 'saved',
		payload: { cape: Cape; resizedFrom?: PngDimensions; resizedTo?: PngDimensions },
	): void
}>()

const messages = defineMessages({
	addCapeTitle: {
		id: 'app.skins.capes.modal.add-title',
		defaultMessage: 'Adding a cape',
	},
	nameSection: {
		id: 'app.skins.capes.modal.name-section',
		defaultMessage: 'Cape name',
	},
	namePlaceholder: {
		id: 'app.skins.capes.modal.name-placeholder',
		defaultMessage: 'Leave blank to generate automatically',
	},
	textureSection: {
		id: 'app.skins.modal.texture-section',
		defaultMessage: 'Texture',
	},
	replaceTextureButton: {
		id: 'app.skins.modal.replace-texture-button',
		defaultMessage: 'Replace texture',
	},
	detectedDimensions: {
		id: 'app.skins.capes.modal.detected-dimensions',
		defaultMessage: 'Current size: {width}×{height}',
	},
	formatHint: {
		id: 'app.skins.capes.modal.format-hint',
		defaultMessage: 'PNG cape texture in 2:1 multiples of 64x32 (up to {maxWidth}×{maxHeight}).',
	},
	oversizedNotice: {
		id: 'app.skins.capes.modal.oversized-notice',
		defaultMessage:
			'This cape is {width}×{height}, which exceeds the skin site launcher API limit of {maxWidth}×{maxHeight}. The original file will be tried first; if rejected, it can be scaled down to {maxWidth}×{maxHeight} automatically, or you can upload the original on the web skin site.',
	},
	autoResizeOption: {
		id: 'app.skins.capes.modal.auto-resize-option',
		defaultMessage: 'Automatically resize to {maxWidth}×{maxHeight} if rejected by the API limit',
	},
	openWebUpload: {
		id: 'app.skins.capes.modal.open-web-upload',
		defaultMessage: 'Upload original on the web skin site',
	},
	savingTooltip: {
		id: 'app.skins.modal.saving-tooltip',
		defaultMessage: 'Saving...',
	},
	uploadCapeFirstTooltip: {
		id: 'app.skins.capes.modal.upload-first-tooltip',
		defaultMessage: 'Select a cape PNG first!',
	},
	addCapeButton: {
		id: 'app.skins.capes.add-button',
		defaultMessage: 'Add cape',
	},
})

const { formatMessage } = useVIntl()
const { addNotification, handleError } = injectNotificationManager()

const modal = useTemplateRef('modal')
const capeFileInput = useTemplateRef<HTMLInputElement>('capeFileInput')
const capeBytes = ref<Uint8Array | null>(null)
const previewCapeUrl = ref<string>('')
const capeName = ref<string>('')
const capeDimensions = ref<PngDimensions | null>(null)
const autoResizeOversized = ref(true)
const isSaving = ref(false)

const effectiveMaxWidth = computed(() => Math.max(64, props.maxCapeWidth ?? SOCIETY_CAPE_MAX_WIDTH))
const effectiveMaxHeight = computed(() => Math.floor(effectiveMaxWidth.value / 2))
const isOversizedCape = computed(() =>
	canDownscaleCapeForSociety(capeDimensions.value, effectiveMaxWidth.value),
)
const disableSave = computed(() => !capeBytes.value || !previewCapeUrl.value)

const saveTooltip = computed(() => {
	if (isSaving.value) return formatMessage(messages.savingTooltip)
	if (disableSave.value) return formatMessage(messages.uploadCapeFirstTooltip)
	return undefined
})

function resetState() {
	capeBytes.value = null
	previewCapeUrl.value = ''
	capeName.value = ''
	capeDimensions.value = null
	autoResizeOversized.value = true
	isSaving.value = false
}

function handleModalHide() {
	setTimeout(() => resetState(), 250)
}

function stripPngExtension(fileName?: string): string {
	if (!fileName) return ''
	const base = fileName.split(/[\\/]/).pop() ?? ''
	return base.replace(/\.png$/i, '').trim().slice(0, 64)
}

function isOversizedSiteError(error: unknown): boolean {
	const text =
		error instanceof Error
			? error.message
			: typeof error === 'string'
				? error
				: JSON.stringify(error ?? '')
	return /invalid_size|cannot be \d+x\d+|file_too_large|\b413\b/i.test(text)
}

async function openWebSkinLibrary() {
	await openUrl(SitmcConfig.skinLibraryUrl).catch((error) => handleError(error as Error))
}

async function showNew(
	e: MouseEvent,
	bytes: Uint8Array,
	dataUrl: string,
	suggestedFileName?: string,
	dimensions?: PngDimensions,
) {
	capeBytes.value = bytes
	previewCapeUrl.value = dataUrl
	capeDimensions.value = dimensions ?? readPngDimensions(bytes)
	capeName.value = stripPngExtension(suggestedFileName)
	autoResizeOversized.value = true
	isSaving.value = false
	modal.value?.show(e)
}

function hide() {
	modal.value?.hide()
}

function openFileBrowser() {
	capeFileInput.value?.click()
}

async function onFileInputChange(e: Event) {
	const files = (e.target as HTMLInputElement).files
	const file = files?.[0]
	if (!file) return

	try {
		const buffer = await file.arrayBuffer()
		const bytes = new Uint8Array(buffer)
		readPngDimensions(bytes)
		const dataUrl = `data:image/png;base64,${arrayBufferToBase64(bytes)}`
		const decodedDimensions = await validateLocalPngDataUrl(dataUrl)
		capeBytes.value = bytes
		previewCapeUrl.value = dataUrl
		capeDimensions.value = decodedDimensions
		if (!capeName.value.trim()) {
			capeName.value = stripPngExtension(file.name)
		}
	} catch (error) {
		handleError(error as Error)
	} finally {
		if (capeFileInput.value) {
			capeFileInput.value.value = ''
		}
	}
}

async function save() {
	if (!capeBytes.value || isSaving.value) return
	isSaving.value = true
	try {
		try {
			const uploaded = await upload_society_cape(capeBytes.value, capeName.value)
			emit('saved', { cape: uploaded })
			hide()
			return
		} catch (firstError) {
			if (
				!autoResizeOversized.value ||
				!isOversizedCape.value ||
				!capeDimensions.value ||
				!previewCapeUrl.value ||
				!isOversizedSiteError(firstError)
			) {
				throw firstError
			}
			const targetWidth = effectiveMaxWidth.value
			const targetHeight = effectiveMaxHeight.value
			const resizedBytes = await resizeCapePngToMax(previewCapeUrl.value, targetWidth, targetHeight)
			const uploaded = await upload_society_cape(resizedBytes, capeName.value)
			emit('saved', {
				cape: uploaded,
				resizedFrom: { ...capeDimensions.value },
				resizedTo: { width: targetWidth, height: targetHeight },
			})
			hide()
		}
	} catch (error) {
		if (props.describeError) {
			const described = props.describeError(error)
			addNotification({ type: 'error', title: described.title, text: described.text })
		} else {
			handleError(error as Error)
		}
	} finally {
		isSaving.value = false
	}
}

defineExpose({
	showNew,
	hide,
})
</script>
