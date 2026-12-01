import assert from 'node:assert/strict'
import test from 'node:test'

import { isAppLocale, resolveAppLocale } from './app-locale.ts'

test('desktop locale selection accepts only English and Simplified Chinese', () => {
	assert.equal(isAppLocale('en-US'), true)
	assert.equal(isAppLocale('zh-CN'), true)
	assert.equal(isAppLocale('zh-TW'), false)
	assert.equal(isAppLocale('ja-JP'), false)
})

test('older saved and system locale preferences resolve to a supported desktop language', () => {
	assert.equal(resolveAppLocale(['zh-TW']), 'zh-CN')
	assert.equal(resolveAppLocale(['ZH_hant_HK']), 'zh-CN')
	assert.equal(resolveAppLocale(['fr-FR', 'zh-CN', 'en-US']), 'zh-CN')
	assert.equal(resolveAppLocale(['en-GB', 'zh-CN']), 'en-US')
	assert.equal(resolveAppLocale(['ru-RU']), 'en-US')
	assert.equal(resolveAppLocale([]), 'en-US')
})
