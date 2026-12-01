import assert from 'node:assert/strict'
import test from 'node:test'

import { describeOsVersion } from './os-version.ts'

test('labels Windows client versions using the NT build', () => {
	assert.equal(describeOsVersion('windows', '10.0.19045', true).platformName, 'Windows 10')
	assert.equal(describeOsVersion('windows', '10.0.22000', true).platformName, 'Windows 11')
	assert.equal(describeOsVersion('windows', '10.0.26300.100', true).build, '26300')
})

test('does not infer a Windows client edition for servers or unknown platforms', () => {
	assert.deepEqual(describeOsVersion('windows', '10.0.26100', false), {
		platformName: 'Windows',
		version: '10.0.26100',
		build: '26100',
	})
	assert.equal(describeOsVersion('windows', 'unknown', true).build, null)
	assert.equal(describeOsVersion('macos', '15.0.0', false).platformName, 'macOS')
	assert.equal(describeOsVersion('linux', '6.12.1', false).build, null)
})
