import { ref } from 'vue'

import { process_listener } from '@/helpers/events'
import { get_all } from '@/helpers/process'

const preparing = ref(new Set<string>())
const running = ref(new Set<string>())
let started = false
let refreshRequest = 0

async function refreshRunningInstances() {
	const request = ++refreshRequest
	const processes: Array<{ instance_id: string }> = await get_all()
	if (request === refreshRequest) {
		running.value = new Set(processes.map((process) => process.instance_id))
	}
}

export function useInstanceLaunchState() {
	if (!started) {
		started = true
		void process_listener(() => void refreshRunningInstances().catch(console.warn))
			.then(refreshRunningInstances)
			.catch((error) => {
				started = false
				console.warn('Could not load the shared game launch state', error)
			})
	}

	return {
		isStarting: (id: string) => preparing.value.has(id),
		isRunning: (id: string) => running.value.has(id),
	}
}

export function trackInstanceLaunch<T>(instanceId: string, launch: () => Promise<T>): Promise<T> {
	preparing.value.add(instanceId)
	return launch().finally(async () => {
		await refreshRunningInstances().catch(console.warn)
		preparing.value.delete(instanceId)
	})
}
