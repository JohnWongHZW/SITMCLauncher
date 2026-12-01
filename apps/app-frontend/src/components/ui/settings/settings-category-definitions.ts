import { defineMessage, type MessageDescriptor } from '@modrinth/ui'

export type SettingsCategoryId =
	| 'interface'
	| 'home-navigation'
	| 'shortcut-settings'
	| 'instance-sync'
	| 'java-performance'
	| 'content-downloads'
	| 'storage-backups'
	| 'updates'
	| 'about'
	| 'logs'
	| 'feature-flags'

export type SettingsGroupId = 'launcher' | 'game' | 'support' | 'developer'

export interface SettingsCategoryDefinition {
	id: SettingsCategoryId
	name: MessageDescriptor
	group: SettingsGroupId
	flushContent?: boolean
	developerOnly?: boolean
}

/**
 * Ordered by daily-use priority within each group:
 * - launcher: how the shell looks and is operated
 * - game: Minecraft, its downloads, and local data
 * - support: update, identity, then diagnostics
 * - developer: hidden unless developer mode
 */
export const settingsCategoryDefinitions: SettingsCategoryDefinition[] = [
	{
		id: 'interface',
		name: defineMessage({
			id: 'app.settings.tabs.interface',
			defaultMessage: 'Appearance & language',
		}),
		group: 'launcher',
	},
	{
		id: 'home-navigation',
		name: defineMessage({
			id: 'app.settings.tabs.home-navigation',
			defaultMessage: 'Home & navigation',
		}),
		group: 'launcher',
	},
	{
		id: 'shortcut-settings',
		name: defineMessage({
			id: 'app.settings.tabs.shortcut-settings',
			defaultMessage: 'Keyboard shortcuts',
		}),
		group: 'launcher',
	},
	{
		id: 'instance-sync',
		name: defineMessage({
			id: 'app.settings.tabs.instance-sync',
			defaultMessage: 'Instance synchronization',
		}),
		group: 'game',
	},
	{
		id: 'java-performance',
		name: defineMessage({
			id: 'app.settings.tabs.java-performance',
			defaultMessage: 'Java & performance',
		}),
		group: 'game',
	},
	{
		id: 'content-downloads',
		name: defineMessage({
			id: 'app.settings.tabs.content-downloads',
			defaultMessage: 'Content & downloads',
		}),
		group: 'game',
	},
	{
		id: 'storage-backups',
		name: defineMessage({
			id: 'app.settings.tabs.storage-backups',
			defaultMessage: 'Storage & backups',
		}),
		group: 'game',
	},
	{
		id: 'updates',
		name: defineMessage({
			id: 'app.settings.tabs.updates',
			defaultMessage: 'Updates',
		}),
		group: 'support',
	},
	{
		id: 'about',
		name: defineMessage({
			id: 'app.settings.tabs.about',
			defaultMessage: 'About',
		}),
		group: 'support',
	},
	{
		id: 'logs',
		name: defineMessage({
			id: 'app.settings.tabs.logs',
			defaultMessage: 'Logs & diagnostics',
		}),
		group: 'support',
	},
	{
		id: 'feature-flags',
		name: defineMessage({
			id: 'settings.feature-flags.title',
			defaultMessage: 'Feature flags',
		}),
		group: 'developer',
		developerOnly: true,
	},
]

export function getVisibleSettingsCategoryDefinitions(developerMode: boolean) {
	return settingsCategoryDefinitions.filter((category) => !category.developerOnly || developerMode)
}
