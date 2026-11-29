import { createMessageCompiler, transformCrowdinMessages } from '@modrinth/ui'
import sharedEnglish from '@modrinth/ui/src/locales/en-US/index.json'
import sharedChinese from '@modrinth/ui/src/locales/zh-CN/index.json'
import { createI18n } from 'vue-i18n'

import { resolveAppLocale } from '@/helpers/app-locale'

import appEnglish from './locales/en-US/index.json'
import appChinese from './locales/zh-CN/index.json'

const i18n = createI18n({
	legacy: false,
	locale: 'en-US',
	fallbackLocale: 'en-US',
	messageCompiler: createMessageCompiler(),
	missingWarn: false,
	fallbackWarn: false,
	messages: {
		'en-US': {
			...transformCrowdinMessages(appEnglish),
			...transformCrowdinMessages(sharedEnglish),
		},
		'zh-CN': {
			...transformCrowdinMessages(appChinese),
			...transformCrowdinMessages(sharedChinese),
		},
	},
})

export const SYSTEM_LOCALE_VALUE = 'system'
const FOLLOW_SYSTEM_LOCALE_KEY = 'axolotl.follow-system-locale'

function preferredNavigatorLocales(): readonly string[] {
	return navigator.languages?.length ? navigator.languages : [navigator.language ?? 'en-US']
}

export function getSystemResolvedLocale() {
	return resolveAppLocale(preferredNavigatorLocales())
}

export function isFollowingSystemLocale(storedLocale: string | null | undefined): boolean {
	if (!storedLocale || storedLocale === SYSTEM_LOCALE_VALUE) return true
	try {
		return localStorage.getItem(FOLLOW_SYSTEM_LOCALE_KEY) === '1'
	} catch {
		return false
	}
}

export function setFollowSystemLocale(follow: boolean) {
	try {
		if (follow) localStorage.setItem(FOLLOW_SYSTEM_LOCALE_KEY, '1')
		else localStorage.removeItem(FOLLOW_SYSTEM_LOCALE_KEY)
	} catch {
		// localStorage may be unavailable; system-follow then relies on empty/'system' locale only.
	}
}

/** Applies the stored locale preference and returns the concrete locale used. */
export function applyLocalePreference(storedLocale: string | null | undefined): string {
	if (isFollowingSystemLocale(storedLocale)) {
		const resolved = getSystemResolvedLocale()
		i18n.global.locale.value = resolved
		return resolved
	}

	const locale = resolveAppLocale(storedLocale ? [storedLocale] : [])
	i18n.global.locale.value = locale
	return locale
}

// The locale the user picked lives in the app database, which is exactly what is
// unreadable when startup fails - and a startup failure is when the remaining
// dialogs matter most. Starting from the system language keeps them in a
// language the user reads; `setupApp` still applies the saved locale once the
// database is available.
i18n.global.locale.value = getSystemResolvedLocale()

export default i18n
