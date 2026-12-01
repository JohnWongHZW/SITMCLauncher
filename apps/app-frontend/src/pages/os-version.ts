export function describeOsVersion(platform: string, version: string, windowsWorkstation: boolean) {
	const platformName =
		platform === 'macos' ? 'macOS' : platform.charAt(0).toUpperCase() + platform.slice(1)
	const match = platform === 'windows' && /^(\d+)\.(\d+)\.(\d+)(?:\.\d+)?$/.exec(version)
	if (!match) return { platformName, version, build: null }

	const [, major, minor, build] = match
	// Windows 10 and Windows 11 both report NT 10.0. The build identifies
	// the client release only after confirming the workstation product type.
	if (major === '10' && minor === '0' && windowsWorkstation) {
		return { platformName: Number(build) >= 22000 ? 'Windows 11' : 'Windows 10', version, build }
	}
	return { platformName, version, build }
}
