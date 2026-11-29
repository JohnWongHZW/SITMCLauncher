export type MinecraftAccountSortable = {
	account_type?: string
	profile?: {
		id?: string
		name?: string
	}
}

type MinecraftAccountAuth = {
	account_type?: string
	yggdrasil?: { api_root: string; login: string } | null
}

export function getSocietySignInMethod(account: MinecraftAccountAuth | undefined, apiRoot: string) {
	const provider = account?.yggdrasil
	if (
		account?.account_type !== 'yggdrasil' ||
		!provider ||
		provider.api_root.trim().replace(/\/+$/, '') !== apiRoot
	) {
		return undefined
	}

	// The backend stores the submitted login for password sessions and leaves it empty for OIDC.
	return provider.login ? 'password' : 'browser'
}

const ACCOUNT_TYPE_ORDER: Record<string, number> = {
	microsoft: 0,
	yggdrasil: 1,
	offline: 2,
}

export function compareMinecraftAccounts(
	left: MinecraftAccountSortable,
	right: MinecraftAccountSortable,
): number {
	const nameCmp = (left.profile?.name ?? '').localeCompare(right.profile?.name ?? '')
	if (nameCmp !== 0) return nameCmp

	const typeCmp =
		(ACCOUNT_TYPE_ORDER[left.account_type ?? ''] ?? 3) -
		(ACCOUNT_TYPE_ORDER[right.account_type ?? ''] ?? 3)
	if (typeCmp !== 0) return typeCmp

	const leftId = left.profile?.id ?? ''
	const rightId = right.profile?.id ?? ''
	return leftId < rightId ? -1 : leftId > rightId ? 1 : 0
}

export function sortMinecraftAccounts<T extends MinecraftAccountSortable>(
	accounts: readonly T[],
): T[] {
	return [...accounts].sort(compareMinecraftAccounts)
}
