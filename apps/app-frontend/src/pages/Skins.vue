<script setup lang="ts">
import {
	CheckIcon,
	DropdownIcon,
	EditIcon,
	ExternalIcon,
	EyeIcon,
	LogInIcon,
	PlusIcon,
	RotateCounterClockwiseIcon,
	SpinnerIcon,
	TrashIcon,
	XIcon,
} from '@modrinth/assets'
import {
	Accordion,
	ButtonStyled,
	commonMessages,
	ConfirmModal,
	defineMessages,
	injectNotificationManager,
	SkinLikeTextButton,
	useVIntl,
} from '@modrinth/ui'
import SkinPreviewRenderer from '@modrinth/ui/src/components/skin/SkinPreviewRenderer.vue'
import { arrayBufferToBase64 } from '@modrinth/utils'
import { useQuery } from '@tanstack/vue-query'
import { invoke } from '@tauri-apps/api/core'
import type { DragDropEvent } from '@tauri-apps/api/webview'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { openUrl } from '@tauri-apps/plugin-opener'
import { computedAsync } from '@vueuse/core'
import type { Ref } from 'vue'
import { computed, inject, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import type AccountsCard from '@/components/ui/AccountsCard.vue'
import AddCapeModal from '@/components/ui/skin/AddCapeModal.vue'
import EditSkinModal from '@/components/ui/skin/EditSkinModal.vue'
import VirtualSkinSectionList from '@/components/ui/skin/VirtualSkinSectionList.vue'
import { useNetworkStatus } from '@/composables/useNetworkStatus'
import { SitmcConfig } from '@/config'
import { getSocietySignInMethod } from '@/helpers/accounts'
import { check_reachable, get_default_user, users } from '@/helpers/auth'
import type { RenderResult } from '@/helpers/rendering/batch-skin-renderer.ts'
import { skinBlobUrlMap } from '@/helpers/rendering/batch-skin-renderer.ts'
import type { Cape, PngDimensions, SiteSkinLimits, Skin, SkinTextureUrl } from '@/helpers/skins.ts'
import {
	equip_skin,
	equip_society_appearance,
	filterSavedSkins,
	flush_pending_skin_change,
	flush_pending_skin_change_for_profile,
	get_available_capes,
	get_available_skins,
	get_cape_preview_texture,
	get_normalized_skin_texture,
	get_society_skin_limits,
	normalize_skin_texture,
	readPngDimensions,
	remove_custom_skin,
	remove_society_cape,
	save_custom_skin,
	set_custom_skin_order,
	SOCIETY_CAPE_MAX_WIDTH,
	validateLocalPngDataUrl,
} from '@/helpers/skins.ts'
import { useTheming } from '@/store/state'

async function generateSkinPreviews(skins: Skin[], capes: Cape[]) {
	const { generateSkinPreviews: generate } =
		await import('@/helpers/rendering/skin-preview-renderer')
	await generate(skins, capes)
}

type VirtualSkinSectionListExpose = {
	getAddSkinButtonElement: () => HTMLElement | null | undefined
}

const PENDING_SKIN_REFRESH_DELAY_MS = 11_000
const messages = defineMessages({
	skinSelectorTitle: {
		id: 'app.skins.title',
		defaultMessage: 'Skins',
	},
	rateLimitTitle: {
		id: 'app.skins.rate-limit.title',
		defaultMessage: 'Slow down!',
	},
	rateLimitText: {
		id: 'app.skins.rate-limit.text',
		defaultMessage:
			"You're changing your skin too frequently. Mojang's servers have temporarily blocked further requests. Please wait a moment before trying again.",
	},
	droppedFileErrorTitle: {
		id: 'app.skins.dropped-file-error.title',
		defaultMessage: 'Error processing file',
	},
	droppedFileErrorText: {
		id: 'app.skins.dropped-file-error.text',
		defaultMessage: 'Failed to read the dropped file.',
	},
	reorderSkinErrorTitle: {
		id: 'app.skins.reorder-error.title',
		defaultMessage: 'Failed to reorder skins',
	},
	reorderSkinErrorText: {
		id: 'app.skins.reorder-error.text',
		defaultMessage: 'Your skin order could not be saved.',
	},
	deleteSkinTitle: {
		id: 'app.skins.delete-modal.title',
		defaultMessage: 'Are you sure you want to delete this skin?',
	},
	deleteSkinDescription: {
		id: 'app.skins.delete-modal.description',
		defaultMessage: 'This will permanently delete the selected skin. This action cannot be undone.',
	},
	previewingBadge: {
		id: 'app.skins.previewing-badge',
		defaultMessage: 'Previewing',
	},
	applyButton: {
		id: 'app.skins.apply-button',
		defaultMessage: 'Apply',
	},
	editSkinButton: {
		id: 'app.skins.preview.edit-button',
		defaultMessage: 'Edit skin',
	},
	axolotlAlt: {
		id: 'app.skins.sign-in.axolotl-alt',
		defaultMessage: 'SITMC Launcher',
	},
	signInTitle: {
		id: 'app.skins.sign-in.title',
		defaultMessage: 'Please sign in',
	},
	signInDescription: {
		id: 'app.skins.sign-in.description',
		defaultMessage:
			'Please sign into your Minecraft account to use the skin management features of SITMC Launcher.',
	},
	signInButton: {
		id: 'app.skins.sign-in.button',
		defaultMessage: 'Sign In',
	},
	offlineCompatibility: {
		id: 'app.skins.offline-account.compatibility',
		defaultMessage:
			'Offline skins are applied locally with a resource pack. Compatibility is best on Minecraft 1.6–1.19.2; newer versions are supported on a best-effort basis. The skin is not uploaded to Mojang, may also replace other default-skinned players on your client, and some skin mods or server plugins may override it.',
	},
	offlineCompatibilityTitle: {
		id: 'app.skins.offline-account.compatibility-title',
		defaultMessage: 'Offline skin compatibility',
	},
	thirdPartyManagementTitle: {
		id: 'app.skins.third-party-account.title',
		defaultMessage: 'Third-party skin management',
	},
	thirdPartyManagementDescription: {
		id: 'app.skins.third-party-account.description',
		defaultMessage:
			'Skins for this account are managed by its Yggdrasil provider. Open the provider website to change them.',
	},
	noSkinsTitle: {
		id: 'app.skins.no-skins.title',
		defaultMessage: 'No skins on the skin site yet',
	},
	noSkinsDescription: {
		id: 'app.skins.no-skins.description',
		defaultMessage: 'Add a PNG below and it is uploaded to the skin site for this character.',
	},
	siteUnreachableTitle: {
		id: 'app.skins.site-error.unreachable.title',
		defaultMessage: 'Unable to reach skin site',
	},
	siteUnreachableText: {
		id: 'app.skins.site-error.unreachable.text',
		defaultMessage: 'No response from the skin site. Check your network and try again.',
	},
	siteTimeoutTitle: {
		id: 'app.skins.site-error.timeout.title',
		defaultMessage: 'Request timed out',
	},
	siteTimeoutText: {
		id: 'app.skins.site-error.timeout.text',
		defaultMessage: 'The skin site took too long to respond. Please try again later.',
	},
	siteTooManyChangesTitle: {
		id: 'app.skins.site-error.too-many-changes.title',
		defaultMessage: 'Too many requests',
	},
	siteTooManyChangesText: {
		id: 'app.skins.site-error.too-many-changes.text',
		defaultMessage: 'Too many skin changes in a short time. Please wait a moment and try again.',
	},
	siteAuthTitle: {
		id: 'app.skins.site-error.auth.title',
		defaultMessage: 'Session expired',
	},
	siteAuthText: {
		id: 'app.skins.site-error.auth.text',
		defaultMessage: 'Please sign in again from the account menu in the top bar.',
	},
	siteRejectedTitle: {
		id: 'app.skins.site-error.rejected.title',
		defaultMessage: 'Invalid texture',
	},
	siteRejectedText: {
		id: 'app.skins.site-error.rejected.text',
		defaultMessage: 'Make sure the file is a valid PNG that meets the skin site size rules.',
	},
	siteClassicSquareTitle: {
		id: 'app.skins.site-error.classic-square.title',
		defaultMessage: '64×64 wide-arm skins are not supported here yet',
	},
	siteClassicSquareText: {
		id: 'app.skins.site-error.classic-square.text',
		defaultMessage:
			'The current skin site API only accepts 64×32 for wide-arm skins. Please upload it on the web site instead.',
	},
	siteMissingTitle: {
		id: 'app.skins.site-error.missing.title',
		defaultMessage: 'Texture not found',
	},
	siteMissingText: {
		id: 'app.skins.site-error.missing.text',
		defaultMessage: 'This texture was removed from the skin site. Refresh the page and try again.',
	},
	siteServerTitle: {
		id: 'app.skins.site-error.server.title',
		defaultMessage: 'Skin site error',
	},
	siteServerText: {
		id: 'app.skins.site-error.server.text',
		defaultMessage: 'The skin site returned an error. Please try again later.',
	},
	siteGenericTitle: {
		id: 'app.skins.site-error.generic.title',
		defaultMessage: 'Operation failed',
	},
	siteGenericText: {
		id: 'app.skins.site-error.generic.text',
		defaultMessage: 'Skin site response: {detail}',
	},
	skinAppliedTitle: {
		id: 'app.skins.applied.title',
		defaultMessage: 'Skin applied',
	},
	skinAppliedText: {
		id: 'app.skins.applied.text',
		defaultMessage: '{name} is now what your character wears.',
	},
	appearanceAppliedTitle: {
		id: 'app.skins.appearance-applied.title',
		defaultMessage: 'Skin and cape updated',
	},
	appearanceAppliedText: {
		id: 'app.skins.appearance-applied.text',
		defaultMessage: 'Selected skin and cape have been applied.',
	},
	cooldown: {
		id: 'app.skins.cooldown',
		defaultMessage: 'Wait {seconds}s before changing again',
	},
	openSkinLibrary: {
		id: 'app.skins.open-library',
		defaultMessage: 'Open the skin library',
	},
	classicSignInTitle: {
		id: 'app.skins.classic-sign-in.title',
		defaultMessage: 'Manage skins on the skin site',
	},
	classicSignInDescription: {
		id: 'app.skins.classic-sign-in.description',
		defaultMessage:
			'You signed in with your account password. Manage your skins and capes on the SIT-Minecraft skin site, or sign in through your browser to manage them in the launcher.',
	},
	openSkinSite: {
		id: 'app.skins.classic-sign-in.open-site',
		defaultMessage: 'Open the SIT-Minecraft skin site',
	},
})

const editSkinModal = useTemplateRef('editSkinModal')
const addCapeModal = useTemplateRef('addCapeModal')
const addSkinFileInput = useTemplateRef<HTMLInputElement>('addSkinFileInput')
const addCapeFileInput = useTemplateRef<HTMLInputElement>('addCapeFileInput')
const addCapeButton = useTemplateRef<{ getRootElement: () => HTMLElement | null | undefined }>(
	'addCapeButton',
)
const deleteCapeModal = useTemplateRef('deleteCapeModal')
const skinSectionList = useTemplateRef<VirtualSkinSectionListExpose>('skinSectionList')
const skinPreviewArea = useTemplateRef<HTMLElement>('skinPreviewArea')
const skinPreviewRenderer = useTemplateRef<InstanceType<typeof SkinPreviewRenderer>>(
	'skinPreviewRenderer',
)

const SKIN_FRONT_ROTATION = Math.PI / 8
const SKIN_BACK_ROTATION = Math.PI + Math.PI / 8
const SKIN_PREVIEW_FIT_PADDING = { top: 0.25, right: 0.14, bottom: 0.3, left: 0.14 } as const

const { formatMessage } = useVIntl()
const router = useRouter()
const notifications = injectNotificationManager()
const { addNotification, handleError } = notifications

const themeStore = useTheming()
const skins = ref<Skin[]>([])
const capes = ref<Cape[]>([])
const societySkinLimits = ref<SiteSkinLimits | null>(null)
const maxSocietyCapeWidth = computed(() => {
	const advertised = societySkinLimits.value?.max_texture_width
	return typeof advertised === 'number' && advertised >= 64 ? advertised : SOCIETY_CAPE_MAX_WIDTH
})
const { browserOffline, offline, setNetworkReachable } = useNetworkStatus()

const accountsCard = inject('accountsCard') as Ref<typeof AccountsCard>
const accountChangeRevision = computed(() => accountsCard.value?.accountChangeRevision)
const currentUser = ref(undefined)
const currentUserId = ref<string | undefined>(undefined)
const currentAccountType = ref<'microsoft' | 'offline' | 'yggdrasil' | undefined>(undefined)

const societySignInMethod = computed(() =>
	getSocietySignInMethod(currentUser.value, SitmcConfig.apiRoot),
)
const isSocietySkinSite = computed(() => societySignInMethod.value === 'browser')
const isClassicSocietySession = computed(() => societySignInMethod.value === 'password')

const username = computed(() => currentUser.value?.profile?.name ?? undefined)
const selectedSkin = ref<Skin | null>(null)
const isApplyingSkin = ref(false)
const capePreview = ref<string | null | undefined>(undefined)
const savedCapesSection = ref<HTMLElement>()
const savedCapesOpen = ref(true)
const showCapeSide = ref(false)
const isAddCapeButtonDragActive = ref(false)
const capeToDelete = ref<Cape | null>(null)

const originalSelectedSkin = ref<Skin | null>(null)

const savedSkins = computed(() => {
	try {
		return filterSavedSkins(skins.value)
	} catch (error) {
		handleError(error as Error)
		return []
	}
})
const authServerQuery = useQuery({
	queryKey: ['authServerReachability'],
	enabled: computed(() => !browserOffline.value),
	queryFn: async () => {
		try {
			await check_reachable()
			setNetworkReachable(true)
			return true
		} catch (error) {
			setNetworkReachable(false)
			throw error
		}
	},
	refetchInterval: 5 * 60 * 1000,
	retry: false,
	refetchOnWindowFocus: false,
})
const currentCape = computed(() => {
	const id =
		capePreview.value === undefined
			? isSocietySkinSite.value
				? equippedCapeId.value
				: selectedSkin.value?.cape_id
			: capePreview.value
	if (id) {
		const overrideCape = capes.value.find((c) => c.id === id)
		if (overrideCape) {
			return overrideCape
		}
	}
	return undefined
})

/**
 * WebGL cannot use a texture the browser loaded as a cross-origin image, and the
 * site that hosts the capes sends no CORS header. The cape is therefore handed to
 * the preview as a same-origin data URL, exactly like the skin texture.
 */
const capeTexture = computedAsync(async () => {
	const cape = currentCape.value
	if (!cape?.texture) {
		return undefined
	}

	try {
		return await get_cape_preview_texture(cape.texture)
	} catch (error) {
		console.warn('Failed to prepare the cape texture for the preview:', error)
		return undefined
	}
})

const skinTexture = computedAsync(async () => {
	const skin = selectedSkin.value
	if (skin?.texture) {
		try {
			return await get_normalized_skin_texture(skin)
		} catch (error) {
			if (skin.texture.startsWith('data:image/')) {
				return skin.texture
			}

			handleError(error as Error)
			return ''
		}
	} else {
		return ''
	}
})
const skinVariant = computed(() => selectedSkin.value?.variant)
const skinNametag = computed(() => (themeStore.hideNametagSkinsPage ? undefined : username.value))
const isSkinManagementReadOnly = computed(
	() =>
		!isSocietySkinSite.value &&
		(currentAccountType.value === 'yggdrasil' ||
			(currentAccountType.value !== 'offline' &&
				(offline.value || (authServerQuery.isError.value && !authServerQuery.isLoading.value)))),
)
const hasPendingSkinChange = computed(
	() => !skinsMatchForSelection(selectedSkin.value, originalSelectedSkin.value),
)
const equippedCapeId = computed(() => capes.value.find((cape) => cape.is_equipped)?.id ?? null)
const hasPendingCapeChange = computed(
	() => capePreview.value !== undefined && capePreview.value !== equippedCapeId.value,
)

const capeMessages = defineMessages({
	edit: { id: 'app.skins.capes.edit', defaultMessage: 'Edit cape' },
	saved: { id: 'app.skins.capes.saved', defaultMessage: 'Saved capes' },
	add: { id: 'app.skins.capes.add-button', defaultMessage: 'Add cape' },
	dragAndDrop: { id: 'app.skins.add-button.drag-and-drop', defaultMessage: 'Drag and drop' },
	none: { id: 'app.skins.capes.none', defaultMessage: 'No cape' },
	empty: { id: 'app.skins.capes.empty', defaultMessage: 'You have no saved capes.' },
	applied: { id: 'app.skins.capes.applied', defaultMessage: 'Cape updated' },
	added: { id: 'app.skins.capes.added', defaultMessage: 'Cape added to your closet' },
	addedResized: {
		id: 'app.skins.capes.added-resized',
		defaultMessage: 'Resized from {width}×{height} to {maxWidth}×{maxHeight} and uploaded.',
	},
	deleteButton: { id: 'app.skins.capes.delete-button', defaultMessage: 'Delete cape' },
	deleteTitle: {
		id: 'app.skins.capes.delete-modal.title',
		defaultMessage: 'Are you sure you want to delete this cape?',
	},
	deleteDescription: {
		id: 'app.skins.capes.delete-modal.description',
		defaultMessage:
			'This will remove the selected cape from your closet on the skin site. You can re-upload it later.',
	},
	deleted: { id: 'app.skins.capes.deleted', defaultMessage: 'Cape removed' },
	invalidSizeText: {
		id: 'app.skins.capes.error.invalid-size',
		defaultMessage:
			'Texture size exceeds the API limit (2:1 up to {maxWidth}×{maxHeight}). Enable auto-resize or upload the original on the web site.',
	},
})

async function focusSavedCapes() {
	showCapeSide.value = true
	skinPreviewRenderer.value?.setRotation(SKIN_BACK_ROTATION)
	savedCapesOpen.value = true
	await nextTick()
	savedCapesSection.value?.scrollIntoView({ block: 'nearest' })
	savedCapesSection.value?.focus({ preventScroll: true })
}

function previewCape(capeId: string | null) {
	if (!isSocietySkinSite.value || isApplyingSkin.value) return
	showCapeSide.value = true
	skinPreviewRenderer.value?.setRotation(SKIN_BACK_ROTATION)
	capePreview.value = capeId === equippedCapeId.value ? undefined : capeId
}

async function applyPendingAppearance() {
	if (isApplyingSkin.value || isSkinManagementCoolingDown.value || isSkinManagementReadOnly.value) {
		return
	}

	if (!isSocietySkinSite.value) {
		await applySelectedSkin()
		return
	}

	const changeSkinPending = hasPendingSkinChange.value && selectedSkin.value !== null
	const changeCapePending = hasPendingCapeChange.value && capePreview.value !== undefined
	if (!changeSkinPending && !changeCapePending) {
		return
	}

	const skinToApply = changeSkinPending ? selectedSkin.value : null
	const nextCapeId = changeCapePending ? capePreview.value! : equippedCapeId.value

	isApplyingSkin.value = true
	try {
		await equip_society_appearance(skinToApply, changeCapePending, changeCapePending ? nextCapeId : null)

		if (changeCapePending) {
			capes.value = capes.value.map((cape) => ({ ...cape, is_equipped: cape.id === nextCapeId }))
		}

		const targetSkin = skinToApply ?? originalSelectedSkin.value
		if (targetSkin) {
			skins.value = skins.value.map((skin) => {
				const isEquipped = skinsMatchForSelection(skin, targetSkin)
				return {
					...skin,
					is_equipped: isEquipped,
					cape_id: isEquipped ? (nextCapeId ?? undefined) : undefined,
				}
			})
			const updatedEquippedSkin =
				skins.value.find((skin) => skin.is_equipped) ?? {
					...targetSkin,
					is_equipped: true,
					cape_id: nextCapeId ?? undefined,
				}
			originalSelectedSkin.value = updatedEquippedSkin
			selectedSkin.value = updatedEquippedSkin
			void generateSkinPreviews(skins.value, capes.value)
			void accountsCard.value?.setEquippedSkin(updatedEquippedSkin)
		}

		capePreview.value = undefined
		startSkinWriteCooldown()

		if (changeSkinPending && changeCapePending) {
			notifications.addNotification({
				type: 'success',
				title: formatMessage(messages.appearanceAppliedTitle),
				text: formatMessage(messages.appearanceAppliedText),
			})
		} else if (changeSkinPending && skinToApply) {
			notifications.addNotification({
				type: 'success',
				title: formatMessage(messages.skinAppliedTitle),
				text: formatMessage(messages.skinAppliedText, {
					name: skinToApply.name ?? '',
				}),
			})
		} else {
			notifications.addNotification({
				type: 'success',
				title: formatMessage(capeMessages.applied),
			})
		}

		schedulePendingSkinRefresh()
	} catch (error) {
		const described = describeSiteError(error)
		notifications.addNotification({ type: 'error', title: described.title, text: described.text })
	} finally {
		isApplyingSkin.value = false
	}
}

function openAddCapeFileBrowser() {
	if (!isSocietySkinSite.value || isSkinManagementReadOnly.value || isApplyingSkin.value) return
	addCapeFileInput.value?.click()
}

async function onAddCapeFileInputChange(e: Event) {
	if (!isSocietySkinSite.value || isSkinManagementReadOnly.value) return

	const files = (e.target as HTMLInputElement).files
	const file = files?.[0]
	if (!file) return

	try {
		await processCapeFileBuffer(await file.arrayBuffer(), file.name)
	} catch (error) {
		handleError(error as Error)
	} finally {
		if (addCapeFileInput.value) {
			addCapeFileInput.value.value = ''
		}
	}
}

function onAddCapeDragOver(event: DragEvent) {
	if (!isSocietySkinSite.value || isSkinManagementReadOnly.value) return
	if (!isSkinFileDrag(event)) return

	event.preventDefault()
	isAddCapeButtonDragActive.value = true
}

function onAddCapeDragLeave() {
	if (isSkinManagementReadOnly.value) return
	isAddCapeButtonDragActive.value = false
}

async function onAddCapeDrop(event: DragEvent) {
	if (!isSocietySkinSite.value || isSkinManagementReadOnly.value) return
	isAddCapeButtonDragActive.value = false

	const file = Array.from(event.dataTransfer?.files ?? []).find(
		(candidate) => candidate.type === 'image/png' || isSkinImagePath(candidate.name),
	)
	if (!file) return

	try {
		await processCapeFileBuffer(await file.arrayBuffer(), file.name)
	} catch (error) {
		handleError(error as Error)
	}
}

async function processCapeFileBuffer(buffer: Uint8Array | ArrayBuffer, suggestedName?: string) {
	if (!isSocietySkinSite.value || isSkinManagementReadOnly.value) return

	try {
		const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
		readPngDimensions(bytes)
		const dataUrl = `data:image/png;base64,${arrayBufferToBase64(bytes)}`
		const dimensions = await validateLocalPngDataUrl(dataUrl)
		const fakeEvent = new MouseEvent('click')
		await addCapeModal.value?.showNew(fakeEvent, bytes, dataUrl, suggestedName, dimensions)
	} catch (error) {
		handleError(error as Error)
	}
}

function onCapeSaved(payload: {
	cape: Cape
	resizedFrom?: PngDimensions
	resizedTo?: PngDimensions
}) {
	const uploadedCape = payload.cape
	const existingIndex = capes.value.findIndex((cape) => cape.id === uploadedCape.id)
	if (existingIndex === -1) {
		capes.value = [uploadedCape, ...capes.value]
	} else {
		capes.value = capes.value.map((cape, index) =>
			index === existingIndex ? { ...uploadedCape, is_equipped: cape.is_equipped } : cape,
		)
	}
	showCapeSide.value = true
	skinPreviewRenderer.value?.setRotation(SKIN_BACK_ROTATION)
	savedCapesOpen.value = true
	capePreview.value = uploadedCape.id === equippedCapeId.value ? undefined : uploadedCape.id
	notifications.addNotification({
		type: 'success',
		title: formatMessage(capeMessages.added),
		text: payload.resizedFrom
			? formatMessage(capeMessages.addedResized, {
					width: payload.resizedFrom.width,
					height: payload.resizedFrom.height,
					maxWidth: payload.resizedTo?.width ?? maxSocietyCapeWidth.value,
					maxHeight: payload.resizedTo?.height ?? Math.floor(maxSocietyCapeWidth.value / 2),
				})
			: undefined,
	})
	void loadCapes()
}

function confirmDeleteCape(cape: Cape) {
	if (!isSocietySkinSite.value || isSkinManagementReadOnly.value || cape.is_equipped) return
	capeToDelete.value = cape
	deleteCapeModal.value?.show()
}

async function deleteCape() {
	const target = capeToDelete.value
	if (!target || !isSocietySkinSite.value) return

	try {
		await remove_society_cape(target.id)
		capes.value = capes.value.filter((cape) => cape.id !== target.id)
		if (capePreview.value === target.id) {
			capePreview.value = undefined
		}
		startSkinWriteCooldown()
		notifications.addNotification({
			type: 'success',
			title: formatMessage(capeMessages.deleted),
		})
		void loadCapes()
	} catch (error) {
		const described = describeSiteError(error)
		notifications.addNotification({ type: 'error', title: described.title, text: described.text })
	} finally {
		capeToDelete.value = null
	}
}

let userCheckInterval: number | null = null
let pendingSkinRefreshTimeout: number | null = null
let isUnmounted = false
let unlistenNativeDrop: (() => void) | null = null
let skinNavigationRevision = 0
const skinNavigationRevisions = new WeakMap<object, number>()

const isDraggingSkinFile = ref(false)
const isAddSkinButtonDragActive = ref(false)

const deleteSkinModal = ref()
const skinToDelete = ref<Skin | null>(null)

/**
 * The skin site rate-limits writes per account (`throttle:30,1`), and a player who
 * clicks several skins in a row spends that budget in seconds and then gets
 * nothing but 429s for a minute. Every successful change therefore locks the
 * write actions for a short while and says how long is left.
 */
const WRITE_COOLDOWN_SECONDS = 5
const cooldownSeconds = ref(0)
let cooldownTimer: number | null = null

const isSkinManagementCoolingDown = computed(() => cooldownSeconds.value > 0)
const cooldownHint = computed(() =>
	formatMessage(messages.cooldown, { seconds: cooldownSeconds.value }),
)

function startSkinWriteCooldown() {
	cooldownSeconds.value = WRITE_COOLDOWN_SECONDS
	if (cooldownTimer !== null) window.clearInterval(cooldownTimer)
	cooldownTimer = window.setInterval(() => {
		cooldownSeconds.value = Math.max(0, cooldownSeconds.value - 1)
		if (cooldownSeconds.value === 0 && cooldownTimer !== null) {
			window.clearInterval(cooldownTimer)
			cooldownTimer = null
		}
	}, 1000)
}

const emptyLibraryTitle = computed(() => formatMessage(messages.noSkinsTitle))

const emptyLibraryDescription = computed(() => formatMessage(messages.noSkinsDescription))

/** A society account's closet is its whole library, so an empty one is worth explaining. */
const showEmptyLibraryHint = computed(
	() => isSocietySkinSite.value && savedSkins.value.length === 0,
)

function confirmDeleteSkin(skin: Skin) {
	if (isSkinManagementReadOnly.value) return

	skinToDelete.value = skin
	deleteSkinModal.value?.show()
}

async function deleteSkin() {
	if (isSkinManagementReadOnly.value) return

	const deletedSkin = skinToDelete.value
	if (!deletedSkin) return

	try {
		await remove_custom_skin(deletedSkin)
		removeLocalSkin(deletedSkin)
	} catch (error) {
		if (isSocietySkinSite.value) {
			const described = describeSiteError(error)
			notifications.addNotification({
				type: 'error',
				title: described.title,
				text: described.text,
			})
		} else {
			handleError(error as Error)
		}
	} finally {
		skinToDelete.value = null
	}
}

async function loadCapes() {
	if (isClassicSocietySession.value) {
		capes.value = []
		societySkinLimits.value = null
		return
	}
	const accountId = currentUserId.value
	try {
		const loadedCapes = (await get_available_capes()) ?? []
		if (accountId !== currentUserId.value || isClassicSocietySession.value) return
		capes.value = loadedCapes
		if (isSocietySkinSite.value) {
			societySkinLimits.value = await get_society_skin_limits().catch(() => null)
		} else {
			societySkinLimits.value = null
		}
		console.info(`[skins] loaded ${capes.value.length} capes`)
	} catch (error) {
		if (accountId !== currentUserId.value || isClassicSocietySession.value) return
		console.warn('[skins] failed to load capes', error)
		if (currentUser.value && error instanceof Error) {
			handleError(error)
		}
	}
}

async function loadSkins() {
	if (isClassicSocietySession.value) {
		skins.value = []
		selectedSkin.value = null
		originalSelectedSkin.value = null
		return
	}
	const accountId = currentUserId.value
	const startedAt = performance.now()
	console.info('[skins] requesting the available skins')
	try {
		const loadedSkins = (await get_available_skins()) ?? []
		if (accountId !== currentUserId.value || isClassicSocietySession.value) return
		console.info(
			`[skins] backend returned ${loadedSkins.length} skins in ${Math.round(performance.now() - startedAt)}ms`,
		)
		const loadedEquippedSkin = loadedSkins.find((s) => s.is_equipped)
		const locallyKnownEquippedSkin =
			originalSelectedSkin.value &&
			(loadedSkins.find((skin) => skinsMatch(skin, originalSelectedSkin.value)) ??
				(originalSelectedSkin.value.texture.startsWith('data:image/')
					? originalSelectedSkin.value
					: undefined))
		const shouldPreserveKnownEquippedSkin =
			isSkinManagementReadOnly.value &&
			locallyKnownEquippedSkin &&
			!skinsMatch(loadedEquippedSkin, locallyKnownEquippedSkin)

		skins.value =
			shouldPreserveKnownEquippedSkin && locallyKnownEquippedSkin
				? mergeEquippedSkin(loadedSkins, locallyKnownEquippedSkin)
				: loadedSkins
		generateSkinPreviews(skins.value, capes.value)
		const equippedSkin = skins.value.find((s) => s.is_equipped) ?? null
		const preservedPreview =
			hasPendingSkinChange.value && selectedSkin.value
				? skins.value.find((s) => skinsMatchForSelection(s, selectedSkin.value))
				: undefined
		originalSelectedSkin.value = equippedSkin
		selectedSkin.value = preservedPreview ?? equippedSkin
	} catch (error) {
		if (accountId !== currentUserId.value || isClassicSocietySession.value) return
		console.warn('[skins] failed to load the available skins', error)
		if (currentUser.value && error instanceof Error) {
			handleError(error)
		}
	}
}

function mergeEquippedSkin(list: Skin[], equippedSkin: Skin) {
	let foundEquippedSkin = false
	const mergedSkins = list.map((skin) => {
		const isEquipped = skinsMatch(skin, equippedSkin)
		foundEquippedSkin ||= isEquipped

		return {
			...skin,
			is_equipped: isEquipped,
		}
	})

	if (!foundEquippedSkin) {
		mergedSkins.unshift({
			...equippedSkin,
			is_equipped: true,
		})
	}

	return mergedSkins
}

function skinsMatch(a?: Skin | null, b?: Skin | null) {
	return (
		a?.source === b?.source &&
		a?.texture_key === b?.texture_key &&
		a?.variant === b?.variant &&
		(a?.cape_id ?? null) === (b?.cape_id ?? null)
	)
}

function skinsMatchForSelection(a?: Skin | null, b?: Skin | null) {
	if (isSocietySkinSite.value) {
		return (
			a?.source === b?.source &&
			a?.texture_key === b?.texture_key &&
			a?.variant === b?.variant
		)
	}
	return skinsMatch(a, b)
}

function skinsMatchIgnoringSource(a?: Skin | null, b?: Skin | null) {
	return (
		a?.texture_key === b?.texture_key &&
		a?.variant === b?.variant &&
		(a?.cape_id ?? null) === (b?.cape_id ?? null)
	)
}

function isSkinSelected(skin: Skin) {
	return skinsMatchForSelection(selectedSkin.value, skin)
}

function isSkinActive(skin: Skin) {
	return hasPendingSkinChange.value && skinsMatchForSelection(originalSelectedSkin.value, skin)
}

function getErrorMessage(error: unknown) {
	if (error instanceof Error) return error.message
	if (typeof error === 'string') return error
	if (error && typeof error === 'object') {
		const record = error as Record<string, unknown>
		for (const key of ['message', 'error', 'detail']) {
			if (typeof record[key] === 'string') return record[key]
		}
		try {
			return JSON.stringify(error)
		} catch {
			// fall through to the generic message below
		}
	}
	return String(error)
}

type SiteErrorMessage = { title: string; text: string }

/**
 * The skin site answers with HTTP wording that means nothing to a player, so the
 * usual failures are recognised here and said in the player's own language. The
 * raw text is kept only as the last resort.
 */
function describeSiteError(error: unknown): SiteErrorMessage {
	const raw = getErrorMessage(error)

	if (/\b429\b|Too Many Requests/i.test(raw)) {
		return {
			title: formatMessage(messages.siteTooManyChangesTitle),
			text: formatMessage(messages.siteTooManyChangesText),
		}
	}
	if (/\b401\b|\b403\b|invalid_token|missing_token|no longer valid/i.test(raw)) {
		return {
			title: formatMessage(messages.siteAuthTitle),
			text: formatMessage(messages.siteAuthText),
		}
	}
	if (/\b404\b|\b405\b|not_in_closet|unknown_texture|unknown_player/i.test(raw)) {
		return {
			title: formatMessage(messages.siteMissingTitle),
			text: formatMessage(messages.siteMissingText),
		}
	}
	if (/classic model needs a 2:1 texture/i.test(raw)) {
		return {
			title: formatMessage(messages.siteClassicSquareTitle),
			text: formatMessage(messages.siteClassicSquareText),
		}
	}
	if (/invalid_size|cannot be \d+x\d+|multiple of 64x32|needs a [12]:1 texture/i.test(raw)) {
		return {
			title: formatMessage(messages.siteRejectedTitle),
			text: formatMessage(capeMessages.invalidSizeText, {
				maxWidth: maxSocietyCapeWidth.value,
				maxHeight: Math.floor(maxSocietyCapeWidth.value / 2),
			}),
		}
	}
	if (
		/\b(400|409|413|415|422)\b|validate_failed|file_too_large|too large|invalid_(image|type|name)|wrong_texture_type|missing_(player|file|name|texture)|not a valid png/i.test(
			raw,
		)
	) {
		return {
			title: formatMessage(messages.siteRejectedTitle),
			text: formatMessage(messages.siteRejectedText),
		}
	}
	if (/\b5\d\d\b/.test(raw)) {
		return {
			title: formatMessage(messages.siteServerTitle),
			text: formatMessage(messages.siteServerText),
		}
	}
	if (/timed? ?out|timeout/i.test(raw)) {
		return {
			title: formatMessage(messages.siteTimeoutTitle),
			text: formatMessage(messages.siteTimeoutText),
		}
	}
	if (/request|connect|network|dns|tcp|unreachable|error sending/i.test(raw)) {
		return {
			title: formatMessage(messages.siteUnreachableTitle),
			text: formatMessage(messages.siteUnreachableText),
		}
	}

	return {
		title: formatMessage(messages.siteGenericTitle),
		text: formatMessage(messages.siteGenericText, { detail: raw }),
	}
}
function isMinecraftSkinRateLimitError(error: unknown) {
	const message = getErrorMessage(error)
	return message.includes('429 Too Many Requests') || message.includes('client error (429')
}

function changeSkin(newSkin: Skin) {
	if (isSkinManagementReadOnly.value) return

	showCapeSide.value = false
	skinPreviewRenderer.value?.setRotation(SKIN_FRONT_ROTATION)
	selectedSkin.value = newSkin
}

function resetSelectedSkin() {
	capePreview.value = undefined
	selectedSkin.value =
		skins.value.find((skin) => skinsMatchForSelection(skin, originalSelectedSkin.value)) ??
		originalSelectedSkin.value
}

function removeLocalSkin(deletedSkin: Skin) {
	const nextSkins = skins.value.filter((skin) => !skinsMatch(skin, deletedSkin))
	skins.value = nextSkins

	if (selectedSkin.value && skinsMatch(selectedSkin.value, deletedSkin)) {
		selectedSkin.value =
			nextSkins.find((skin) => skinsMatch(skin, originalSelectedSkin.value)) ??
			nextSkins.find((skin) => skin.is_equipped) ??
			null
	}

	if (originalSelectedSkin.value && skinsMatch(originalSelectedSkin.value, deletedSkin)) {
		originalSelectedSkin.value = nextSkins.find((skin) => skin.is_equipped) ?? null
	}

	generateSkinPreviews(skins.value, capes.value)
}

function setLocallyEquippedSkin(skinToApply: Skin) {
	skins.value = skins.value.map((skin) => ({
		...skin,
		is_equipped: skinsMatch(skin, skinToApply),
	}))
	originalSelectedSkin.value =
		skins.value.find((skin) => skinsMatch(skin, skinToApply)) ?? skinToApply
	selectedSkin.value = originalSelectedSkin.value
	void accountsCard.value?.setEquippedSkin(originalSelectedSkin.value)
}

function insertLocalSkin(savedSkin: Skin) {
	const firstNonCustomSkinIndex = skins.value.findIndex((skin) => skin.source !== 'custom')

	if (firstNonCustomSkinIndex === -1) {
		skins.value = [...skins.value, savedSkin]
		return
	}

	const nextSkins = [...skins.value]
	nextSkins.splice(firstNonCustomSkinIndex, 0, savedSkin)
	skins.value = nextSkins
}

function updateLocalSkin(savedSkin: Skin, applied: boolean, previousSkin?: Skin) {
	let foundSkin = false
	const replacesSelectedSkin =
		selectedSkin.value?.texture_key === savedSkin.texture_key ||
		(previousSkin ? skinsMatch(selectedSkin.value, previousSkin) : false)
	const replacesOriginalSkin =
		originalSelectedSkin.value?.texture_key === savedSkin.texture_key ||
		(previousSkin ? skinsMatch(originalSelectedSkin.value, previousSkin) : false)

	skins.value = skins.value.map((skin) => {
		const isUpdatedSkin = skin.texture_key === savedSkin.texture_key
		const isPreviousSkin = previousSkin && skinsMatch(skin, previousSkin)

		if (isUpdatedSkin || isPreviousSkin) {
			foundSkin = true
			return {
				...savedSkin,
				is_equipped: applied || savedSkin.is_equipped,
			}
		}

		return {
			...skin,
			is_equipped: applied ? false : skin.is_equipped,
		}
	})

	if (!foundSkin) {
		insertLocalSkin({
			...savedSkin,
			is_equipped: applied || savedSkin.is_equipped,
		})
	}

	if (applied) {
		const locallyEquippedSkin =
			skins.value.find((skin) => skin.texture_key === savedSkin.texture_key) ?? savedSkin

		originalSelectedSkin.value = locallyEquippedSkin
		selectedSkin.value = locallyEquippedSkin
		void accountsCard.value?.setEquippedSkin(locallyEquippedSkin)
	} else {
		const locallySavedSkin =
			skins.value.find((skin) => skin.texture_key === savedSkin.texture_key) ?? savedSkin

		if (replacesSelectedSkin) {
			selectedSkin.value = locallySavedSkin
		}

		if (replacesOriginalSkin) {
			originalSelectedSkin.value = locallySavedSkin
		}
	}

	generateSkinPreviews(skins.value, capes.value)
}

async function reorderSavedSkins(orderedSkins: Skin[]) {
	// Site textures are ordered by the site's own closet, so there is no launcher
	// side order to persist for them.
	if (isSocietySkinSite.value) return

	const previousSkins = skins.value
	const previousSelectedSkin = selectedSkin.value
	const previousOriginalSelectedSkin = originalSelectedSkin.value
	const orderedTextureKeys = orderedSkins.map((skin) => skin.texture_key)
	const orderedTextureKeySet = new Set(orderedTextureKeys)
	const remainingSavedSkins = previousSkins.filter(
		(skin) => skin.source !== 'default' && !orderedTextureKeySet.has(skin.texture_key),
	)
	const defaultSkins = previousSkins.filter((skin) => skin.source === 'default')
	const nextSavedSkins = [...orderedSkins, ...remainingSavedSkins]

	skins.value = [...nextSavedSkins, ...defaultSkins]
	generateSkinPreviews(skins.value, capes.value)

	try {
		const persistedSavedSkins = await preserveExternalSkins(nextSavedSkins)

		if (persistedSavedSkins.some((skin, index) => skin !== nextSavedSkins[index])) {
			skins.value = [...persistedSavedSkins, ...defaultSkins]
			generateSkinPreviews(skins.value, capes.value)
		}

		await set_custom_skin_order(
			persistedSavedSkins
				.filter((skin) => skin.source === 'custom')
				.map((skin) => skin.texture_key),
		)
	} catch (error) {
		skins.value = previousSkins
		selectedSkin.value = previousSelectedSkin
		originalSelectedSkin.value = previousOriginalSelectedSkin
		generateSkinPreviews(skins.value, capes.value)
		addNotification({
			type: 'error',
			title: formatMessage(messages.reorderSkinErrorTitle),
			text: error instanceof Error ? error.message : formatMessage(messages.reorderSkinErrorText),
		})
		await loadSkins()
	}
}

async function preserveExternalSkins(skinsToPersist: Skin[]) {
	const preservedSkins: Skin[] = []

	for (const skin of skinsToPersist) {
		if (skin.source !== 'custom_external') {
			preservedSkins.push(skin)
			continue
		}

		const textureBlob = await normalize_skin_texture(skin.texture)
		const capeId = skin.cape_id ? capes.value.find((cape) => cape.id === skin.cape_id) : undefined
		const savedSkin = await save_custom_skin(skin, textureBlob, skin.variant, capeId, false)
		const preservedSkin: Skin = {
			...savedSkin,
			source: 'custom',
			is_equipped: skin.is_equipped,
		}

		if (skinsMatchIgnoringSource(selectedSkin.value, skin)) {
			selectedSkin.value = preservedSkin
		}

		if (skinsMatchIgnoringSource(originalSelectedSkin.value, skin)) {
			originalSelectedSkin.value = preservedSkin
			void accountsCard.value?.setEquippedSkin(preservedSkin)
		}

		preservedSkins.push(preservedSkin)
	}

	return preservedSkins
}

function schedulePendingSkinRefresh() {
	if (pendingSkinRefreshTimeout !== null) {
		window.clearTimeout(pendingSkinRefreshTimeout)
	}

	const pendingProfileId = currentUser.value?.profile?.id

	pendingSkinRefreshTimeout = window.setTimeout(async () => {
		pendingSkinRefreshTimeout = null

		if (isUnmounted) {
			return
		}

		try {
			if (pendingProfileId) {
				await flush_pending_skin_change_for_profile(pendingProfileId)
			} else {
				await flush_pending_skin_change()
			}
		} catch (error) {
			handleError(error as Error)
			schedulePendingSkinRefresh()
			return
		}

		if (accountsCard.value) {
			await accountsCard.value.refreshValues()
		}

		await loadCapes()
		await loadSkins()
	}, PENDING_SKIN_REFRESH_DELAY_MS)
}

async function applySelectedSkin() {
	const skinToApply = selectedSkin.value
	if (
		!skinToApply ||
		!hasPendingSkinChange.value ||
		isApplyingSkin.value ||
		isSkinManagementCoolingDown.value ||
		isSkinManagementReadOnly.value
	)
		return

	isApplyingSkin.value = true
	try {
		await equip_skin(skinToApply)
		setLocallyEquippedSkin(skinToApply)
		startSkinWriteCooldown()
		notifications.addNotification({
			type: 'success',
			title: formatMessage(messages.skinAppliedTitle),
			text: formatMessage(messages.skinAppliedText, {
				name: skinToApply.name ?? '',
			}),
		})
		schedulePendingSkinRefresh()
	} catch (error) {
		if (isSocietySkinSite.value) {
			// The site's own wording says nothing useful to a player, and its
			// "slow down" answer is not Mojang's rate limit.
			const described = describeSiteError(error)
			notifications.addNotification({
				type: 'error',
				title: described.title,
				text: described.text,
			})
		} else if (isMinecraftSkinRateLimitError(error)) {
			notifications.addNotification({
				type: 'error',
				title: formatMessage(messages.rateLimitTitle),
				text: formatMessage(messages.rateLimitText),
			})
		} else {
			handleError(error as Error)
		}
	} finally {
		isApplyingSkin.value = false
	}
}

async function onSkinSaved(options: { applied: boolean; skin?: Skin; previousSkin?: Skin }) {
	if (options.skin) {
		updateLocalSkin(options.skin, options.applied, options.previousSkin)
	}

	if (!options.skin) {
		await loadCapes()
		await loadSkins()
	}

	if (options.applied) {
		schedulePendingSkinRefresh()
	}
}

async function loadCurrentUser() {
	try {
		const defaultId = await get_default_user(offline.value)
		currentUserId.value = defaultId

		const allAccounts = await users(offline.value)
		const selectedAccount = allAccounts.find((acc) => acc.account_id === defaultId)
		currentAccountType.value = selectedAccount?.account_type
		currentUser.value = selectedAccount
	} catch (e) {
		handleError(e as Error)
		currentUser.value = undefined
		currentUserId.value = undefined
		currentAccountType.value = undefined
	}
}

async function refreshSelectedAccount() {
	capePreview.value = undefined
	showCapeSide.value = false
	await loadCurrentUser()
	await loadCapes()
	await loadSkins()
}

watch(accountChangeRevision, (revision, previousRevision) => {
	if (revision === undefined || previousRevision === undefined) return
	void refreshSelectedAccount()
})

function getBakedSkinTextures(skin: Skin): RenderResult | undefined {
	const key = `${skin.texture_key}+${skin.variant}+${skin.cape_id ?? 'no-cape'}`
	return skinBlobUrlMap.get(key)
}

async function login() {
	if (offline.value) return
	accountsCard.value?.login()
}

function openAddSkinFileBrowser() {
	if (isSkinManagementReadOnly.value) return

	addSkinFileInput.value?.click()
}

/** The site's own skin library, for browsing skins other players published. */
async function openSkinLibrary() {
	await openUrl(SitmcConfig.skinLibraryUrl).catch((error) => handleError(error as Error))
}

async function openSkinSite() {
	await openUrl(SitmcConfig.site).catch((error) => handleError(error as Error))
}

async function onAddSkinFileInputChange(e: Event) {
	if (isSkinManagementReadOnly.value) return

	const files = (e.target as HTMLInputElement).files
	const file = files?.[0]

	if (!file) {
		return
	}

	try {
		await processSkinFileBuffer(await file.arrayBuffer())
	} catch (error) {
		handleError(error as Error)
	} finally {
		if (addSkinFileInput.value) {
			addSkinFileInput.value.value = ''
		}
	}
}

function isSkinImagePath(path: string) {
	return path.toLowerCase().endsWith('.png')
}

function isSkinFileDrag(event: DragEvent) {
	const items = Array.from(event.dataTransfer?.items ?? [])
	const files = Array.from(event.dataTransfer?.files ?? [])

	return (
		items.some((item) => item.kind === 'file' && item.type === 'image/png') ||
		files.some((file) => file.type === 'image/png' || isSkinImagePath(file.name))
	)
}

function onAddSkinDragOver(event: DragEvent) {
	if (isSkinManagementReadOnly.value) return

	if (!isSkinFileDrag(event)) {
		return
	}

	event.preventDefault()
	isAddSkinButtonDragActive.value = true
}

function onAddSkinDragLeave() {
	if (isSkinManagementReadOnly.value) return

	isAddSkinButtonDragActive.value = false
}

async function onAddSkinDrop(event: DragEvent) {
	if (isSkinManagementReadOnly.value) return

	isAddSkinButtonDragActive.value = false

	const file = Array.from(event.dataTransfer?.files ?? []).find(
		(file) => file.type === 'image/png' || isSkinImagePath(file.name),
	)

	if (!file) {
		return
	}

	try {
		await processSkinFileBuffer(await file.arrayBuffer())
	} catch (error) {
		handleError(error as Error)
	}
}

async function processSkinFileBuffer(buffer: Uint8Array | ArrayBuffer) {
	if (isSkinManagementReadOnly.value) return

	const fakeEvent = new MouseEvent('click')
	try {
		const originalSkinTexUrl = `data:image/png;base64,` + arrayBufferToBase64(buffer)
		const skinTextureNormalized = await normalize_skin_texture(originalSkinTexUrl, true)
		const skinTexUrl: SkinTextureUrl = {
			original: originalSkinTexUrl,
			normalized: `data:image/png;base64,` + arrayBufferToBase64(skinTextureNormalized),
		}
		editSkinModal.value?.showNew(fakeEvent, skinTexUrl)
	} catch (error) {
		handleError(error as Error)
	}
}

function isPointInElement(
	position: { x: number; y: number } | undefined,
	element: HTMLElement | null | undefined,
): boolean {
	if (!position || !element) return false
	const rect = element.getBoundingClientRect()
	const scale = window.devicePixelRatio || 1
	const candidates = [
		{ x: position.x / scale, y: position.y / scale },
		{ x: position.x, y: position.y },
	]
	return candidates.some(
		({ x, y }) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
	)
}

function isCapeDropTarget(position: { x: number; y: number } | undefined): boolean {
	if (!isSocietySkinSite.value || !savedCapesOpen.value) return false
	if (isAddCapeButtonDragActive.value) return true
	return (
		isPointInElement(position, addCapeButton.value?.getRootElement()) ||
		isPointInElement(position, savedCapesSection.value)
	)
}

/** Native drop handler: Tauri blocks HTML5 `drop` for OS-level file drags,
 *  so we need onDragDropEvent to receive the file. HTML5 dragenter/dragover
 *  still fire and provide visual feedback — this only handles the drop. */
async function setupNativeDropHandler() {
	try {
		unlistenNativeDrop = await getCurrentWebview().onDragDropEvent(
			(event: { payload: DragDropEvent }) => {
				const payload = event.payload
				if (payload.type === 'over') {
					if (!isSkinManagementReadOnly.value && isSocietySkinSite.value) {
						isAddCapeButtonDragActive.value = isPointInElement(
							payload.position,
							addCapeButton.value?.getRootElement(),
						)
					}
					return
				}
				if (payload.type === 'leave') {
					isAddCapeButtonDragActive.value = false
					return
				}
				if (payload.type !== 'drop') return
				const dropToCape = isCapeDropTarget(payload.position)
				isAddCapeButtonDragActive.value = false
				if (isSkinManagementReadOnly.value) return

				const pngPath = (payload.paths as string[]).find((p: string) =>
					p.toLowerCase().endsWith('.png'),
				)
				if (!pngPath) return

				if (dropToCape) {
					void readDroppedCapeFile(pngPath)
				} else {
					void readDroppedSkinFile(pngPath)
				}
			},
		)
	} catch (error) {
		console.warn('Failed to set up native drop handler on skin page', error)
	}
}

async function readDroppedSkinFile(path: string) {
	try {
		const data = await invoke<ArrayBuffer>('plugin:files|file_read_dragged_file', { path })
		await processSkinFileBuffer(new Uint8Array(data))
	} catch (error) {
		handleError(error as Error)
	}
}

async function readDroppedCapeFile(path: string) {
	try {
		const data = await invoke<ArrayBuffer>('plugin:files|file_read_dragged_file', { path })
		await processCapeFileBuffer(new Uint8Array(data), path)
	} catch (error) {
		handleError(error as Error)
	}
}

watch(isSkinManagementReadOnly, (readOnly) => {
	if (readOnly) {
		isDraggingSkinFile.value = false
		isAddSkinButtonDragActive.value = false
		isAddCapeButtonDragActive.value = false
	}
})

const removeNavigationFailureHandler = router.afterEach((to, _from, failure) => {
	if (
		failure &&
		skinNavigationRevisions.get(to) === skinNavigationRevision &&
		skinPreviewArea.value
	) {
		skinPreviewArea.value.style.visibility = ''
	}
})

onBeforeRouteLeave(async (to) => {
	const previewArea = skinPreviewArea.value
	if (!previewArea) return true

	skinNavigationRevision += 1
	skinNavigationRevisions.set(to, skinNavigationRevision)
	previewArea.style.visibility = 'hidden'

	await new Promise<void>((resolve) => {
		window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
	})
	return true
})

onMounted(() => {
	userCheckInterval = window.setInterval(checkUserChanges, 250)
	void setupNativeDropHandler()
})

onUnmounted(() => {
	isUnmounted = true
	removeNavigationFailureHandler()
	if (userCheckInterval !== null) {
		window.clearInterval(userCheckInterval)
	}

	if (unlistenNativeDrop) {
		unlistenNativeDrop()
		unlistenNativeDrop = null
	}

	if (pendingSkinRefreshTimeout !== null) {
		window.clearTimeout(pendingSkinRefreshTimeout)
		pendingSkinRefreshTimeout = null
	}

	if (cooldownTimer !== null) {
		window.clearInterval(cooldownTimer)
		cooldownTimer = null
	}
})

async function checkUserChanges() {
	try {
		const defaultId = await get_default_user(offline.value)
		if (defaultId !== currentUserId.value) {
			await refreshSelectedAccount()
		}
	} catch (error) {
		if (currentUser.value && error instanceof Error) {
			handleError(error)
		}
	}
}

await refreshSelectedAccount()
</script>

<template>
	<EditSkinModal
		ref="editSkinModal"
		:describe-error="isSocietySkinSite ? describeSiteError : undefined"
		@saved="onSkinSaved"
		@deleted="() => loadSkins()"
	/>
	<AddCapeModal
		ref="addCapeModal"
		:skin-src="skinTexture || ''"
		:variant="skinVariant"
		:max-cape-width="maxSocietyCapeWidth"
		:describe-error="describeSiteError"
		@saved="onCapeSaved"
	/>
	<input
		ref="addSkinFileInput"
		type="file"
		accept="image/png"
		class="hidden"
		@change="onAddSkinFileInputChange"
	/>
	<input
		ref="addCapeFileInput"
		type="file"
		accept="image/png"
		class="hidden"
		@change="onAddCapeFileInputChange"
	/>
	<ConfirmModal
		ref="deleteSkinModal"
		:title="formatMessage(messages.deleteSkinTitle)"
		:description="formatMessage(messages.deleteSkinDescription)"
		:proceed-label="formatMessage(commonMessages.deleteLabel)"
		@proceed="deleteSkin"
	/>
	<ConfirmModal
		ref="deleteCapeModal"
		:title="formatMessage(capeMessages.deleteTitle)"
		:description="formatMessage(capeMessages.deleteDescription)"
		:proceed-label="formatMessage(commonMessages.deleteLabel)"
		@proceed="deleteCape"
	/>

	<div
		v-if="isClassicSocietySession"
		data-onboarding-id="skins-page"
		class="box-border flex min-h-full items-center justify-center p-4"
	>
		<div class="flex w-full max-w-xl flex-col items-start gap-4 rounded-lg bg-bg-raised p-7">
			<h1 class="m-0 text-2xl font-bold">
				{{ formatMessage(messages.classicSignInTitle) }}
			</h1>
			<p class="m-0">
				{{ formatMessage(messages.classicSignInDescription) }}
			</p>
			<ButtonStyled color="brand">
				<button type="button" @click="openSkinSite">
					<ExternalIcon />
					{{ formatMessage(messages.openSkinSite) }}
				</button>
			</ButtonStyled>
		</div>
	</div>
	<div
		v-else-if="currentUser"
		data-onboarding-id="skins-page"
		class="skin-layout box-border min-h-full p-4"
	>
		<div class="sticky top-6 self-start p-2 pt-0">
			<h1 class="m-0 text-2xl font-bold flex items-center gap-2">
				{{ formatMessage(messages.skinSelectorTitle) }}
			</h1>
			<div
				ref="skinPreviewArea"
				class="ml-5 mt-4 flex h-[calc(80vh-1rem)] items-center justify-center max-[700px]:h-[calc(50vh-1rem)]"
			>
				<SkinPreviewRenderer
					ref="skinPreviewRenderer"
					:cape-src="capeTexture"
					:texture-src="skinTexture || ''"
					:variant="skinVariant"
					:nametag="skinNametag"
					:fit-padding="SKIN_PREVIEW_FIT_PADDING"
					:initial-rotation="showCapeSide ? SKIN_BACK_ROTATION : SKIN_FRONT_ROTATION"
				>
					<template v-if="hasPendingSkinChange || hasPendingCapeChange" #nametag-badge>
						<div
							class="flex w-max shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-bg-blue px-3 py-1 text-sm font-semibold leading-5 text-brand-blue"
						>
							<EyeIcon class="size-5 shrink-0" />
							{{ formatMessage(messages.previewingBadge) }}
						</div>
					</template>
					<template #subtitle>
						<div
							v-if="hasPendingSkinChange || hasPendingCapeChange"
							class="flex max-w-[calc(100vw-2rem)] flex-wrap items-center justify-center gap-2 px-2"
						>
							<button
								class="flex h-10 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-[14px] border-0 bg-surface-4 px-4 py-2.5 text-base font-semibold leading-5 text-contrast shadow-md transition-[filter,transform] duration-200 enabled:hover:brightness-[--hover-brightness] enabled:focus-visible:brightness-[--hover-brightness] enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:size-5 [&>svg]:shrink-0"
								:disabled="isApplyingSkin || isSkinManagementReadOnly"
								@click="resetSelectedSkin"
							>
								<RotateCounterClockwiseIcon />
								{{ formatMessage(commonMessages.resetButton) }}
							</button>
							<button
								class="flex h-10 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-[14px] border-0 bg-brand px-4 py-2.5 text-base font-semibold leading-5 text-[rgba(0,0,0,0.9)] shadow-md transition-[filter,transform] duration-200 enabled:hover:brightness-[--hover-brightness] enabled:focus-visible:brightness-[--hover-brightness] enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:size-5 [&>svg]:shrink-0"
								:disabled="
									isApplyingSkin || isSkinManagementReadOnly || isSkinManagementCoolingDown
								"
								:title="isSkinManagementCoolingDown ? cooldownHint : undefined"
								@click="applyPendingAppearance()"
							>
								<SpinnerIcon v-if="isApplyingSkin" class="animate-spin" />
								<CheckIcon v-else />
								{{ formatMessage(messages.applyButton) }}
							</button>
						</div>
						<div v-else class="flex flex-col items-stretch gap-2">
							<button
								class="flex h-10 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-[14px] border-0 bg-surface-4 px-4 py-2.5 text-base font-semibold leading-5 shadow-md transition-[filter,transform] duration-200 enabled:hover:brightness-[--hover-brightness] enabled:focus-visible:brightness-[--hover-brightness] enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:size-5 [&>svg]:shrink-0"
								:disabled="!selectedSkin || isSkinManagementReadOnly"
								@click="(e: MouseEvent) => selectedSkin && editSkinModal?.show(e, selectedSkin)"
							>
								<EditIcon />
								{{ formatMessage(messages.editSkinButton) }}
							</button>
							<button
								v-if="isSocietySkinSite"
								type="button"
								class="flex h-10 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-[14px] border-0 bg-surface-4 px-4 py-2.5 text-base font-semibold leading-5 shadow-md transition-[filter,transform] duration-200 enabled:hover:brightness-[--hover-brightness] enabled:focus-visible:brightness-[--hover-brightness] enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:size-5 [&>svg]:shrink-0"
								:disabled="isSkinManagementReadOnly"
								@click="focusSavedCapes"
							>
								<EditIcon />
								{{ formatMessage(capeMessages.edit) }}
							</button>
						</div>
					</template>
				</SkinPreviewRenderer>
			</div>
		</div>

		<div class="pt-2">
			<div class="mb-4 flex flex-wrap items-center justify-end gap-3">
				<ButtonStyled>
					<button @click="openSkinLibrary">
						<ExternalIcon />
						{{ formatMessage(messages.openSkinLibrary) }}
					</button>
				</ButtonStyled>
			</div>
			<!--
				One list only: the skin site's closet. The launcher does not offer the
				game's bundled skins.
			-->
			<div class="flex flex-col gap-4">
				<div v-if="showEmptyLibraryHint" class="rounded-lg bg-bg-raised p-6 text-center shadow-lg">
					<h2 class="m-0 text-lg font-semibold text-contrast">
						{{ emptyLibraryTitle }}
					</h2>
					<p class="mb-0 mt-2 text-sm text-secondary">
						{{ emptyLibraryDescription }}
					</p>
				</div>
				<VirtualSkinSectionList
					ref="skinSectionList"
					active-tab="saved"
					:saved-skins="savedSkins"
					:default-skin-sections="[]"
					:get-baked-skin-textures="getBakedSkinTextures"
					:is-skin-selected="isSkinSelected"
					:is-skin-active="isSkinActive"
					:is-add-skin-button-drag-active="isAddSkinButtonDragActive"
					:read-only="isSkinManagementReadOnly"
					@select="changeSkin"
					@edit="(skin, event) => editSkinModal?.show(event, skin)"
					@delete="confirmDeleteSkin"
					@reorder-saved-skins="reorderSavedSkins"
					@add-skin="openAddSkinFileBrowser"
					@add-skin-dragenter="onAddSkinDragOver"
					@add-skin-dragover="onAddSkinDragOver"
					@add-skin-dragleave="onAddSkinDragLeave"
					@add-skin-drop="onAddSkinDrop"
				/>
				<section
					v-if="isSocietySkinSite"
					ref="savedCapesSection"
					tabindex="-1"
					class="w-full outline-none"
				>
					<Accordion
						:open-by-default="savedCapesOpen"
						button-class="group m-0 flex w-full cursor-pointer items-center gap-[6px] border-none bg-transparent p-0 text-left"
						content-class="pt-2"
						@on-open="savedCapesOpen = true"
						@on-close="savedCapesOpen = false"
					>
						<template #button="{ open }">
							<DropdownIcon
								class="size-6 shrink-0 text-primary transition-transform duration-300"
								:class="{ 'rotate-180': open }"
							/>
							<span class="min-w-0 text-xl font-semibold leading-7 text-primary">{{
								formatMessage(capeMessages.saved)
							}}</span>
						</template>
						<div
							class="grid w-full grid-cols-3 gap-3 min-[1300px]:grid-cols-4 min-[1750px]:grid-cols-5 min-[2050px]:grid-cols-6"
						>
							<SkinLikeTextButton
								ref="addCapeButton"
								class="aspect-[31/40] w-full min-w-0 box-border rounded-[20px]"
								dropzone
								:disabled="isApplyingSkin || isSkinManagementReadOnly"
								:drag-active="!isSkinManagementReadOnly && isAddCapeButtonDragActive"
								@click="openAddCapeFileBrowser"
								@dragenter="onAddCapeDragOver"
								@dragover="onAddCapeDragOver"
								@dragleave="onAddCapeDragLeave"
								@drop="onAddCapeDrop"
							>
								<template #icon>
									<PlusIcon class="size-8" />
								</template>
								{{ formatMessage(capeMessages.add) }}
								<template #subtitle>{{ formatMessage(capeMessages.dragAndDrop) }}</template>
							</SkinLikeTextButton>
							<button
								type="button"
								class="cape-card"
								:aria-pressed="!currentCape"
								:disabled="isApplyingSkin"
								@click="previewCape(null)"
							>
								<XIcon class="size-8" aria-hidden="true" />
								<span>{{ formatMessage(capeMessages.none) }}</span>
							</button>
							<div
								v-for="cape in capes"
								:key="cape.id"
								class="group relative aspect-[31/40] w-full min-w-0 box-border rounded-[20px]"
							>
								<button
									type="button"
									class="cape-card h-full"
									:aria-pressed="currentCape?.id === cape.id"
									:disabled="isApplyingSkin"
									@click="previewCape(cape.id)"
								>
									<span
										class="relative aspect-[10/16] h-3/5 max-w-[70%] overflow-hidden"
										aria-hidden="true"
									>
										<img :src="cape.texture" alt="" loading="lazy" class="cape-atlas" />
									</span>
									<span class="w-full truncate" :title="cape.name">{{ cape.name }}</span>
								</button>
								<div
									v-if="!isSkinManagementReadOnly && !cape.is_equipped"
									class="pointer-events-none absolute right-2 top-2 z-10 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
								>
									<ButtonStyled circular color="red" size="small">
										<button
											v-tooltip="formatMessage(capeMessages.deleteButton)"
											type="button"
											:aria-label="formatMessage(capeMessages.deleteButton)"
											class="pointer-events-auto !rounded-[100%]"
											:disabled="isApplyingSkin"
											@click.stop="confirmDeleteCape(cape)"
										>
											<TrashIcon />
										</button>
									</ButtonStyled>
								</div>
							</div>
						</div>
					</Accordion>
				</section>
			</div>
		</div>
	</div>

	<div
		v-else
		data-onboarding-id="skins-page"
		class="box-border flex min-h-full items-center justify-center pt-[25%]"
	>
		<div
			class="relative mx-auto flex w-full max-w-xl flex-col gap-5 rounded-lg bg-bg-raised p-7 shadow-lg"
		>
			<img
				src="@/assets/axolotl.png"
				:alt="formatMessage(messages.axolotlAlt)"
				class="absolute -top-32 right-8 h-36 w-36 object-contain md:right-20"
			/>
			<div
				class="absolute top-0 left-0 w-full h-[1px] opacity-40 bg-gradient-to-r from-transparent via-green-500 to-transparent"
				style="
					background: linear-gradient(
						to right,
						transparent 2rem,
						var(--color-green) calc(100% - 13rem),
						var(--color-green) calc(100% - 5rem),
						transparent calc(100% - 2rem)
					);
				"
			></div>

			<div class="flex flex-col gap-5">
				<h1 class="text-3xl font-extrabold m-0">
					{{ formatMessage(messages.signInTitle) }}
				</h1>
				<p class="text-lg m-0">
					{{ formatMessage(messages.signInDescription) }}
				</p>
				<ButtonStyled
					v-if="!offline"
					v-show="accountsCard"
					color="brand"
					:disabled="accountsCard.loginDisabled"
				>
					<button :disabled="accountsCard.loginDisabled" @click="login">
						<LogInIcon v-if="!accountsCard.loginDisabled" />
						<SpinnerIcon v-else class="animate-spin" />
						{{ formatMessage(messages.signInButton) }}
					</button>
				</ButtonStyled>
			</div>
		</div>
	</div>
</template>

<style lang="scss" scoped>
.skin-layout {
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(0, 2.5fr);
	gap: 2.5rem;

	@media (max-width: 700px) {
		grid-template-columns: 1fr;
	}
}

.cape-card {
	@apply flex w-full min-w-0 flex-col items-center justify-center gap-3 overflow-hidden rounded-[20px] border border-surface-4 bg-surface-3 px-3 text-center font-semibold text-contrast transition-colors enabled:hover:bg-surface-4 disabled:opacity-60;
	aspect-ratio: 31 / 40;
}

.cape-card[aria-pressed='true'] {
	@apply border-brand bg-brand-highlight;
}

.cape-atlas {
	position: absolute;
	left: -10%;
	top: -6.25%;
	width: 640%;
	height: 200%;
	max-width: none;
	image-rendering: pixelated;
}
</style>
