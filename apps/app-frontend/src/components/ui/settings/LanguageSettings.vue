<script setup lang="ts">
import {
	Combobox,
	type ComboboxOption,
	commonSettingsMessages,
	defineMessages,
	LOCALES,
	useVIntl,
} from '@modrinth/ui'
import { computed, ref } from 'vue'

import { type AppLocale, isAppLocale, resolveAppLocale } from '@/helpers/app-locale'
import i18n, {
	getSystemResolvedLocale,
	isFollowingSystemLocale,
	setFollowSystemLocale,
} from '@/i18n.config'

import SettingsSaveStatus from './SettingsSaveStatus.vue'

const { formatMessage } = useVIntl()
const props = defineProps<{
	locale: string | null
	saveLanguage: (locale: AppLocale) => Promise<void>
}>()
const selectableLocales = LOCALES.filter((locale) => isAppLocale(locale.code))
const $isChanging = ref(false)
const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const retry = ref<{ follow: boolean; locale: AppLocale } | null>(null)

const messages = defineMessages({
	systemLanguage: {
		id: 'app.settings.language.system',
		defaultMessage: 'System language',
	},
	systemLanguageEnabledTooltip: {
		id: 'app.settings.language.system.enabled-tooltip',
		defaultMessage: 'Following this device. Choose a language from the list to set it manually.',
	},
	systemLanguageDisabledTooltip: {
		id: 'app.settings.language.system.disabled-tooltip',
		defaultMessage: 'Turn on to follow the language of this device automatically.',
	},
})

const followSystem = ref(isFollowingSystemLocale(props.locale))

const systemResolvedLocale = computed(() => getSystemResolvedLocale())

const systemLocaleMeta = computed(() => {
	const code = systemResolvedLocale.value
	const definition = LOCALES.find((locale) => locale.code === code)
	return {
		code,
		name: definition?.name ?? code,
		translatedName: definition ? formatMessage(definition.translatedName) : code,
	}
})

const selectedLocale = computed(() =>
	followSystem.value
		? systemResolvedLocale.value
		: resolveAppLocale([props.locale ?? systemResolvedLocale.value]),
)

const systemToggleTooltip = computed(() =>
	formatMessage(
		followSystem.value
			? messages.systemLanguageEnabledTooltip
			: messages.systemLanguageDisabledTooltip,
	),
)

const localeOptions = computed<ComboboxOption<string>[]>(() =>
	selectableLocales.map((locale) => ({
		value: locale.code,
		label: `${locale.name} — ${formatMessage(locale.translatedName)}`,
		searchTerms: [locale.code, locale.name, formatMessage(locale.translatedName)],
	})),
)

async function persistLocale(follow: boolean, concreteLocale: AppLocale) {
	if ($isChanging.value) return
	$isChanging.value = true
	saveStatus.value = 'saving'
	retry.value = null

	try {
		await props.saveLanguage(concreteLocale)
		setFollowSystemLocale(follow)
		followSystem.value = follow
		i18n.global.locale.value = concreteLocale
		saveStatus.value = 'saved'
	} catch {
		retry.value = { follow, locale: concreteLocale }
		saveStatus.value = 'error'
	} finally {
		$isChanging.value = false
	}
}

async function onLocaleChange(newLocale: string) {
	if (!isAppLocale(newLocale)) return
	// Selecting a concrete language always leaves system-follow mode.
	await persistLocale(false, newLocale)
}

async function toggleFollowSystem() {
	await persistLocale(!followSystem.value, systemResolvedLocale.value)
}

function retrySave() {
	if (retry.value) void persistLocale(retry.value.follow, retry.value.locale)
}
</script>

<template>
	<div class="flex flex-col gap-3">
		<header class="settings-page-header">
			<h2
				id="settings-target-language"
				tabindex="-1"
				class="m-0 text-lg font-semibold text-contrast"
			>
				{{ formatMessage(commonSettingsMessages.language) }}
			</h2>
			<SettingsSaveStatus :status="saveStatus" :retry="retrySave" />
		</header>
		<div class="settings-page-card">
			<div class="flex flex-col gap-1.5">
				<div class="flex items-end gap-2">
					<div class="min-w-0 flex-1">
						<Combobox
							:model-value="followSystem ? undefined : selectedLocale"
							:display-value="followSystem ? formatMessage(messages.systemLanguage) : undefined"
							:options="localeOptions"
							:disabled="$isChanging"
							trigger-class="w-full"
							@update:model-value="onLocaleChange"
						/>
					</div>
					<button
						v-tooltip="systemToggleTooltip"
						type="button"
						role="switch"
						class="language-system-toggle"
						:class="{ 'is-active': followSystem }"
						:aria-checked="followSystem"
						:aria-label="formatMessage(messages.systemLanguage)"
						:disabled="$isChanging"
						@click="toggleFollowSystem"
					>
						<span>{{ formatMessage(messages.systemLanguage) }}</span>
					</button>
				</div>
				<p v-if="followSystem" class="m-0 text-xs text-secondary">
					{{ systemLocaleMeta.name }} — {{ systemLocaleMeta.translatedName }}
				</p>
			</div>
		</div>
	</div>
</template>

<style scoped>
.settings-page-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-md);
}

.settings-page-card {
	display: flex;
	flex-direction: column;
	gap: var(--gap-lg);
	padding: var(--gap-lg);
	border: 1px solid
		var(--settings-card-border, color-mix(in srgb, var(--surface-4) 72%, transparent));
	border-radius: var(--radius-md);
	background: var(--surface-2);
}

.language-system-toggle {
	display: inline-flex;
	min-height: 2.5rem;
	flex-shrink: 0;
	align-items: center;
	gap: 0.4rem;
	padding: 0 0.75rem;
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-sm);
	background: var(--color-button-bg);
	color: var(--color-secondary);
	font-size: 0.8125rem;
	font-weight: 600;
	white-space: nowrap;
	cursor: pointer;
	transition:
		background-color 140ms ease,
		border-color 140ms ease,
		color 140ms ease;
}

.language-system-toggle:hover:not(:disabled) {
	border-color: var(--color-button-bg-hover, var(--surface-5));
	color: var(--color-contrast);
}

.language-system-toggle:focus-visible {
	outline: 2px solid var(--color-brand);
	outline-offset: 1px;
}

.language-system-toggle.is-active {
	border-color: var(--color-brand);
	background: var(--color-brand-highlight, var(--surface-3));
	color: var(--color-brand);
}

.language-system-toggle:disabled {
	opacity: 0.7;
	cursor: default;
}
</style>
