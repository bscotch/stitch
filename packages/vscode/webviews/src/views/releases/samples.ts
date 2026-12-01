import type { ReleasesMessage } from '@local-vscode/shared';

const release = (version: string, channels: string[], usedBy: string[] = []) => ({
	version,
	runtimeVersion: version.replace(/\d+$/, (build) => `${+build + 20}`),
	publishedAt: '2026-11-03T12:00:00Z',
	channels,
	usedBy,
	canUse: !usedBy.length
});

export const sample: ReleasesMessage = {
	kind: 'releases',
	channels: ['lts2026', 'lts2022', 'monthly', 'beta', 'unstable'],
	releases: [
		release('2026.1100.0.1300', ['unstable']),
		release('2026.1100.0.1290', ['beta', 'unstable']),
		release('2026.1000.0.1250', ['monthly', 'beta'], ['My Project']),
		release('2026.0.0.16', ['lts2026']),
		release('2022.0.3.85', ['lts2022'])
	]
};
