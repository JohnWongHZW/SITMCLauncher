import { getVersion } from '@tauri-apps/api/app'
import { computed, ref } from 'vue'

import { SitmcConfig } from '@/config'
import { instance_listener } from '@/helpers/events'
import type {
	ManagedInstanceAction,
	ManagedInstanceRecord,
	ManagedInstanceSpec,
	ManagedLauncherPolicy,
	ManagedSyncReport,
} from '@/helpers/managed'
import {
	applyManagedInstanceAction,
	managed_list,
	managed_sync,
	managedOptionalActions,
	managedRequiredActions,
	updateRequiredManagedInstanceIds,
} from '@/helpers/managed'
import { compareSemanticVersions } from '@/helpers/version-compatibility'

export type ManagedSyncState = 'unconfigured' | 'idle' | 'syncing' | 'updating' | 'ready' | 'error'

const manifestUrl = SitmcConfig.manifestUrl

const state = ref<ManagedSyncState>(manifestUrl ? 'idle' : 'unconfigured')
const error = ref<string | null>(null)
const report = ref<ManagedSyncReport | null>(null)
const launcherPolicy = ref<ManagedLauncherPolicy | null>(null)
const records = ref<ManagedInstanceRecord[]>([])
const totalUpdates = ref(0)
const completedUpdates = ref(0)
const updatingName = ref<string | null>(null)
const installingServerIds = ref(new Set<string>())
const optionalInstalls = new Map<string, Promise<string | null>>()
/** Minimum launcher version the server demands, while this build is below it. */
const launcherUpdateRequired = ref<string | null>(null)

/**
 * Whether the player has signed in yet.
 *
 * The launcher cannot start the game without a society account, so the sync does
 * not download anything on its own before the sign-in gate has been passed. The
 * manifest is still read — the blocking launcher-update notice must not wait for
 * a sign-in — but the required instances, and the game files their install pulls
 * in, wait for the first sync after the player signs in.
 */
const downloadsAllowed = ref(false)

/**
 * Instances whose install failed, and when.
 *
 * The background sync is triggered by several events (mount, window focus,
 * visibility, a timer, sign-in), so without this an instance that cannot be
 * installed is retried by every one of them, reporting the same failure over
 * and over. A failed instance is left alone for a while; pressing the button
 * still retries it immediately.
 */
const failedAt = new Map<string, number>()
const RETRY_COOLDOWN_MS = 15 * 60 * 1000
const FOCUS_SYNC_COOLDOWN_MS = 30 * 1000

let inFlight: Promise<void | string | null> | null = null
let inFlightForced = false
let syncedThisSession = false
let lastSyncedAt = 0
let recordsRequest = 0

const isBusy = computed(() => state.value === 'syncing' || state.value === 'updating')

const isConfigured = computed(() => state.value !== 'unconfigured')

const updateProgress = computed(() => ({
	done: completedUpdates.value,
	total: totalUpdates.value,
}))

/** Instances that may still be launched, in the order the server asked for. */
const activeRecords = computed(() =>
	records.value
		.filter((record) => !record.retired)
		.sort((left, right) => left.sort - right.sort || left.name.localeCompare(right.name)),
)

/** Instances the server took out of service. Kept on disk, but not launchable. */
const retiredRecords = computed(() => records.value.filter((record) => record.retired))

/**
 * Instances the player can still download.
 *
 * The server publishes them, but they are not required, so nothing is fetched
 * until the player asks for them. They are keyed by the server's instance id so
 * the panel can look one up while rendering a record.
 */
const optionalActions = computed(() => {
	if (!report.value) return []
	const listed = new Map(records.value.map((record) => [record.server_instance_id, record]))
	return managedOptionalActions({
		...report.value,
		instances: report.value.instances.map((entry) => {
			const record = listed.get(entry.spec.id)
			if (record?.instance_id !== '') return entry
			return { ...entry, action: 'create', instance_id: null, applied_revision: null }
		}),
	})
})

const optionalActionsByServerId = computed(
	() => new Map(optionalActions.value.map((action) => [action.spec.id, action])),
)

/** Manifest details by server instance id, for display alongside a record. */
const specsById = computed(() => {
	const specs = new Map<string, ManagedInstanceSpec>()
	for (const action of report.value?.instances ?? []) {
		specs.set(action.spec.id, action.spec)
	}
	return specs
})

async function refreshRecords(): Promise<void> {
	const request = ++recordsRequest
	const updated = await managed_list()
	if (request !== recordsRequest) return
	records.value = updated
	updateRequiredManagedInstanceIds(records.value)
}

/**
 * Decides whether this build is too old to be used at all.
 *
 * The comparison fails open: a version string that cannot be parsed is reported
 * and ignored rather than locking the player out of the launcher.
 */
async function applyLauncherPolicy(policy: ManagedLauncherPolicy | null): Promise<void> {
	launcherPolicy.value = policy

	const minimum = policy?.min_version?.trim()
	if (!minimum) {
		launcherUpdateRequired.value = null
		return
	}

	const current = await getVersion().catch(() => null)
	if (!current) return

	const comparison = compareSemanticVersions(current, minimum)
	if (comparison === null) {
		console.warn(
			`Cannot compare launcher version ${current} with the minimum ${minimum}; ignoring it`,
		)
		return
	}

	launcherUpdateRequired.value = comparison < 0 ? minimum : null
}

/**
 * How often the launcher re-reads the manifest while it stays open.
 *
 * The launch gate can only compare against what has been synced, so without a
 * periodic refresh a player who leaves the launcher running could start a
 * revision the server has already replaced.
 */
const SYNC_INTERVAL_MS = 5 * 60 * 1000

let syncTimer: ReturnType<typeof setInterval> | null = null
let focusSyncAttached = false

function syncOnForeground() {
	if (Date.now() - lastSyncedAt < FOCUS_SYNC_COOLDOWN_MS) return
	void syncNow()
}

function attachFocusSync() {
	if (focusSyncAttached || typeof window === 'undefined') return
	focusSyncAttached = true
	// Coming back to the window is the moment a player is most likely to press
	// launch, and the cheapest moment to make sure the revisions are current.
	// Throttle rapid Alt-Tab focus/visibility bursts so the header does not flicker.
	window.addEventListener('focus', syncOnForeground)
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') syncOnForeground()
	})
	void instance_listener(({ event, instance_id }) => {
		if (event !== 'removed') return
		if (!records.value.some((record) => record.instance_id === instance_id)) return
		++recordsRequest
		records.value = records.value.map((record) =>
			record.instance_id === instance_id ? { ...record, instance_id: '', revision: 0 } : record,
		)
		updateRequiredManagedInstanceIds(records.value)
		void refresh()
	}).catch(console.warn)
}

function startPeriodicSync() {
	if (!manifestUrl) return
	attachFocusSync()
	if (syncTimer === null) {
		syncTimer = setInterval(() => void syncNow(), SYNC_INTERVAL_MS)
	}
}

function stopPeriodicSync() {
	if (syncTimer === null) return
	clearInterval(syncTimer)
	syncTimer = null
}

async function runSync(force = false): Promise<void> {
	state.value = 'syncing'
	error.value = null

	const result = await managed_sync(manifestUrl)
	report.value = result
	await applyLauncherPolicy(result.launcher ?? null)

	const pendingActions = downloadsAllowed.value
		? managedRequiredActions(result).filter((action) => shouldAttempt(action, force))
		: []
	totalUpdates.value = pendingActions.length
	completedUpdates.value = 0

	const failures: string[] = []

	if (pendingActions.length > 0) {
		state.value = 'updating'
		for (const action of pendingActions) {
			updatingName.value = action.spec.name
			try {
				await applyManagedInstanceAction(action)
				completedUpdates.value += 1
				failedAt.delete(action.spec.id)
			} catch (installError) {
				// One instance that cannot be installed must not stop the others,
				// and must not be attempted again by the next background sync.
				failedAt.set(action.spec.id, Date.now())
				failures.push(`${action.spec.name}: ${describeFailure(installError)}`)
			}
		}
	}

	await refreshRecords()
	updatingName.value = null
	state.value = 'ready'

	if (failures.length > 0) {
		error.value =
			failures.length === 1 ? failures[0] : `${failures[0]} (+${failures.length - 1} more)`
	}

	syncedThisSession = true
	lastSyncedAt = Date.now()
}

/** Whether a failed instance may be attempted again yet. */
function shouldAttempt(action: ManagedInstanceAction, force: boolean): boolean {
	if (force) return true
	const at = failedAt.get(action.spec.id)
	return at === undefined || Date.now() - at > RETRY_COOLDOWN_MS
}

function describeFailure(error: unknown): string {
	if (error instanceof Error) return error.message
	if (typeof error === 'string') return error
	if (error && typeof error === 'object') {
		const message = (error as { message?: unknown }).message
		if (typeof message === 'string' && message.length > 0) return message
	}
	return String(error)
}

/**
 * Brings every managed instance up to the revision the server asked for.
 *
 * Concurrent calls share one run, and failures leave the previous local records
 * and packs in place so the launcher stays usable.
 */
async function syncNow(force = false): Promise<void> {
	if (!manifestUrl || state.value === 'unconfigured') return
	startPeriodicSync()
	if (inFlight) {
		const alreadyForced = inFlightForced
		await inFlight
		// If the caller explicitly asked for a forced retry while a passive
		// background sync was running, follow up instead of dropping the retry.
		if (!force || alreadyForced || inFlight) {
			return
		}
	}

	inFlightForced = force
	const run = runSync(force)
		.catch(async (syncError) => {
			error.value = describeFailure(syncError)
			state.value = 'error'
			await refreshRecords().catch(() => {})
		})
		.finally(() => {
			updatingName.value = null
			inFlight = null
			inFlightForced = false
		})
	inFlight = run
	await run
}

/**
 * Reports the sign-in state from the shell.
 *
 * Signing in starts the downloads the earlier syncs held back; signing out only
 * keeps the next ones from starting, so a pack already downloading finishes.
 */
function setDownloadsAllowed(allowed: boolean): void {
	if (downloadsAllowed.value === allowed) return
	downloadsAllowed.value = allowed
	if (allowed) void resyncAfterSignIn()
}

/**
 * Runs the sync the sign-in gate held back.
 *
 * A sync may already be running when the player signs in; it is awaited first
 * because a sync that started without permission never downloads, and only the
 * run after it sees the sign-in state.
 */
async function resyncAfterSignIn(): Promise<void> {
	if (inFlight) await inFlight.catch(() => {})
	await syncNow()
}

/** Syncs once per launcher session, for pages that just need the current list. */
async function ensureSynced(): Promise<void> {
	if (syncedThisSession) {
		if (records.value.length === 0) {
			await refreshRecords().catch(() => {})
		}
		return
	}
	await syncNow()
}

async function refresh(): Promise<void> {
	await refreshRecords().catch(() => {})
}

/**
 * Downloads and installs one instance the player asked for.
 *
 * The panel keeps listing an instance that is not on disk yet, so this is what
 * its button calls. The records are re-read afterwards because installing binds
 * a new local instance to the society instance.
 */
async function installOptional(serverInstanceId: string): Promise<string | null> {
	const existing = optionalInstalls.get(serverInstanceId)
	if (existing) return existing
	installingServerIds.value.add(serverInstanceId)
	const install = installOptionalAfterSync(serverInstanceId).finally(() => {
		installingServerIds.value.delete(serverInstanceId)
		optionalInstalls.delete(serverInstanceId)
	})
	optionalInstalls.set(serverInstanceId, install)
	return install
}

async function installOptionalAfterSync(serverInstanceId: string): Promise<string | null> {
	while (inFlight) await inFlight
	const action = optionalActionsByServerId.value.get(serverInstanceId)
	if (!action) {
		const record = activeRecords.value.find(
			(record) => record.server_instance_id === serverInstanceId,
		)
		return record?.instance_id || null
	}

	return runOptionalInstall(action)
}

async function runOptionalInstall(action: ManagedInstanceAction): Promise<string | null> {
	error.value = null

	try {
		const instanceId = await applyManagedInstanceAction(action)
		if (report.value) {
			report.value = {
				...report.value,
				instances: report.value.instances.map((entry) =>
					entry.spec.id === action.spec.id
						? {
								...entry,
								instance_id: instanceId,
								applied_revision: action.spec.revision,
								action: 'current',
							}
						: entry,
				),
			}
		}
		await refreshRecords()
		return instanceId
	} catch (installError) {
		error.value = describeFailure(installError)
		await refreshRecords().catch(() => {})
		return null
	}
}

export function useManagedInstances() {
	return {
		state,
		error,
		report,
		launcherPolicy,
		launcherUpdateRequired,
		downloadsAllowed,
		setDownloadsAllowed,
		records,
		activeRecords,
		retiredRecords,
		optionalActions,
		optionalActionsByServerId,
		specsById,
		isBusy,
		isConfigured,
		updatingName,
		updateProgress,
		manifestUrl,
		syncNow,
		ensureSynced,
		refresh,
		installOptional,
		installingServerIds,
		stopPeriodicSync,
	}
}
