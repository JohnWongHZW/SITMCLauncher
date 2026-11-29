<script setup lang="ts">
import { FolderOpenIcon } from '@modrinth/assets'
import {
	Avatar,
	Button,
	commonMessages,
	defineMessages,
	injectNotificationManager,
	useVIntl,
} from '@modrinth/ui'
import { useQuery } from '@tanstack/vue-query'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import {
	get_instance_worlds,
	getWorldIdentifier,
	showWorldInFolder,
	sortWorlds,
} from '@/helpers/worlds'
import { instanceListQueryOptions } from '@/pages/instance/query-options'

const { formatMessage } = useVIntl()
const { handleError } = injectNotificationManager()
const route = useRoute()
const router = useRouter()
const messages = defineMessages({
	worlds: { id: 'app.worlds.title', defaultMessage: 'Worlds' },
	instance: { id: 'app.worlds.instance', defaultMessage: 'Game instance' },
	noInstances: {
		id: 'app.lab.recipe-generator.instance-export.no-instances',
		defaultMessage: 'No installed instances are available.',
	},
	noWorlds: {
		id: 'app.worlds.empty',
		defaultMessage: 'No visible worlds or servers in this instance.',
	},
	loadFailed: { id: 'app.worlds.load-failed', defaultMessage: 'Could not load worlds.' },
	openFolder: { id: 'app.worlds.open-folder', defaultMessage: 'Open world folder' },
})

const instanceQuery = useQuery(instanceListQueryOptions())
const instances = computed(() =>
	(instanceQuery.data.value ?? []).filter((instance) => instance.install_stage === 'installed'),
)
const instanceId = computed(() => {
	const selected = route.query.instance
	return instances.value.find((instance) => instance.id === selected)?.id ?? instances.value[0]?.id
})
const worldsQuery = useQuery({
	queryKey: computed(() => ['worlds', instanceId.value] as const),
	enabled: computed(() => Boolean(instanceId.value)),
	queryFn: ({ queryKey: [, id] }) => (id ? get_instance_worlds(id) : []),
})
const worlds = computed(() => {
	const available = (worldsQuery.data.value ?? []).filter(
		(world) => world.display_status !== 'hidden',
	)
	sortWorlds(available)
	const selected = available.findIndex(
		(world) => getWorldIdentifier(world) === route.query.highlight,
	)
	if (selected > 0) available.unshift(...available.splice(selected, 1))
	return available
})

function selectInstance(event: Event) {
	const { value } = event.target as HTMLSelectElement
	void router.replace({ name: 'Worlds', query: { instance: value } })
}
</script>
<template>
	<main class="flex flex-col gap-4 p-6">
		<h1 class="m-0 text-2xl font-semibold">{{ formatMessage(messages.worlds) }}</h1>
		<label v-if="instances.length" class="flex w-fit flex-col gap-1">
			<span>{{ formatMessage(messages.instance) }}</span>
			<select
				:value="instanceId"
				class="rounded-lg border border-divider bg-surface-2 p-2"
				@change="selectInstance"
			>
				<option v-for="instance in instances" :key="instance.id" :value="instance.id">
					{{ instance.name }}
				</option>
			</select>
		</label>
		<p v-if="instanceQuery.isPending.value || worldsQuery.isLoading.value" role="status">
			{{ formatMessage(commonMessages.loadingLabel) }}
		</p>
		<p v-else-if="instanceQuery.isError.value || worldsQuery.isError.value" role="alert">
			{{ formatMessage(messages.loadFailed) }}
		</p>
		<p v-else-if="!instances.length">{{ formatMessage(messages.noInstances) }}</p>
		<p v-else-if="!worlds.length">{{ formatMessage(messages.noWorlds) }}</p>
		<ul v-else class="m-0 flex list-none flex-col gap-2 p-0">
			<li
				v-for="world in worlds"
				:key="world.type === 'server' ? `server:${world.index}` : `world:${world.path}`"
				class="flex min-w-0 items-center gap-3 rounded-lg border border-divider bg-surface-2 p-3"
				:class="{ 'border-brand': getWorldIdentifier(world) === route.query.highlight }"
			>
				<Avatar :src="world.icon" alt="" size="40px" />
				<span class="min-w-0 flex-1">
					<strong class="block truncate text-contrast">{{ world.name }}</strong>
					<span class="block truncate text-sm text-secondary">{{
						world.type === 'server'
							? world.address
							: formatMessage(commonMessages.singleplayerLabel)
					}}</span>
				</span>
				<Button
					v-if="world.type === 'singleplayer' && instanceId"
					type="outlined"
					@click="showWorldInFolder(instanceId, world.path).catch(handleError)"
				>
					<FolderOpenIcon aria-hidden="true" />
					{{ formatMessage(messages.openFolder) }}
				</Button>
			</li>
		</ul>
	</main>
</template>
