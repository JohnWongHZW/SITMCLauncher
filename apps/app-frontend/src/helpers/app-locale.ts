export type AppLocale = 'en-US' | 'zh-CN'

export function isAppLocale(locale: string): locale is AppLocale {
	return locale === 'en-US' || locale === 'zh-CN'
}

export function resolveAppLocale(preferredLocales: readonly string[]): AppLocale {
	for (const locale of preferredLocales) {
		const language = locale.split(/[-_]/, 1)[0]?.toLowerCase()
		if (language === 'zh') return 'zh-CN'
		if (language === 'en') return 'en-US'
	}
	return 'en-US'
}
