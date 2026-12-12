export const GITHUB_REPO_URL = 'https://github.com/GlebFedotov/clash-verge-plus'

export const formatDisplayVersion = (version: string): string =>
  version.replace(/^v/i, '').replace('-plus.', '+')

export const getReleaseTagUrl = (version: string): string =>
  `${GITHUB_REPO_URL}/releases/tag/v${version.replace(/^v/i, '')}`
