import type { CrowdinMessages } from './composables/i18n'

export const uiLocaleModules = import.meta.glob<{ default: CrowdinMessages }>(
	['./locales/en-US/index.json', './locales/zh-CN/index.json'],
	{ eager: false },
)

export const metaLocaleModules = import.meta.glob<{ default: CrowdinMessages }>(
	['./locales/en-US/meta.json', './locales/zh-CN/meta.json'],
	{ eager: true },
)
