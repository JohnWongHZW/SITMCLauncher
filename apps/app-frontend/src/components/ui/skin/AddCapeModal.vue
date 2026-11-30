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
					<ButtonStyled>
						<button type="button" class="!shadow-none" :disabled="isSaving" @click="openFileBrowser">
							<UploadIcon /> {{ formatMessage(messages.replaceTextureButton) }}
						</button>
					</ButtonStyled>
					<input
						ref="capeFileInput"
						type="file"
						accept="image/png"
						class="hidden"
						@change="onFileInputChange"
					/>
					<p class="mb-0 mt-2 text-xs text-secondary">
						{{ formatMessage(messages.formatHint) }}
					</p>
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
import { CheckIcon, SpinnerIcon, UploadIcon, XIcon } from '@modrinth/assets'
import {
	ButtonStyled,
	commonMessages,
	defineMessages,
	injectNotificationManager,
	NewModal,
	useVIntl,
} from '@modrinth/ui'
import SkinPreviewRenderer from '@modrinth/ui/src/components/skin/SkinPreviewRenderer.vue'
import { arrayBufferToBase64 } from '@modrinth/utils'
import { computed, ref, useTemplateRef } from 'vue'

import {
	type Cape,
	type SkinModel,
	upload_society_cape,
	validate_cape_texture,
} from '@/helpers/skins.ts'

const props = defineProps<{
	skinSrc?: string
	variant?: SkinModel
	describeError?: (error: unknown) => { title: string; text: string }
}>()

const emit = defineEmits<{
	(event: 'saved', cape: Cape): void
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
	formatHint: {
		id: 'app.skins.capes.modal.format-hint',
		defaultMessage: 'PNG cape texture in 2:1 multiples of 64x32 (up to 1024x512).',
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
const isSaving = ref(false)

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

async function showNew(
	e: MouseEvent,
	bytes: Uint8Array,
	dataUrl: string,
	suggestedFileName?: string,
) {
	capeBytes.value = bytes
	previewCapeUrl.value = dataUrl
	capeName.value = stripPngExtension(suggestedFileName)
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
		const dataUrl = `data:image/png;base64,${arrayBufferToBase64(bytes)}`
		await validate_cape_texture(dataUrl)
		capeBytes.value = bytes
		previewCapeUrl.value = dataUrl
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
		const uploaded = await upload_society_cape(capeBytes.value, capeName.value)
		emit('saved', uploaded)
		hide()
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
