import assert from 'node:assert/strict'
import test from 'node:test'

import { getSocietySignInMethod } from './accounts.ts'

const societyApiRoot = 'https://skin.example.invalid/api/yggdrasil'

test('the society wardrobe distinguishes password sign-in from browser authorization', () => {
	const account = {
		account_type: 'yggdrasil',
		yggdrasil: { api_root: ` ${societyApiRoot}/ `, login: 'player' },
	}
	assert.equal(getSocietySignInMethod(account, societyApiRoot), 'password')
	assert.equal(
		getSocietySignInMethod(
			{ ...account, yggdrasil: { ...account.yggdrasil, login: '' } },
			societyApiRoot,
		),
		'browser',
	)
})

test('other providers and local accounts do not use society wardrobe rules', () => {
	assert.equal(
		getSocietySignInMethod(
			{
				account_type: 'yggdrasil',
				yggdrasil: { api_root: 'https://other.example.invalid/api/yggdrasil', login: 'player' },
			},
			societyApiRoot,
		),
		undefined,
	)
	assert.equal(getSocietySignInMethod({ account_type: 'offline' }, societyApiRoot), undefined)
	assert.equal(getSocietySignInMethod({ account_type: 'microsoft' }, societyApiRoot), undefined)
	assert.equal(getSocietySignInMethod(undefined, societyApiRoot), undefined)
})
