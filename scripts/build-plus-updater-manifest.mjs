import fs from 'node:fs'
import path from 'node:path'

const REPO = process.env.GITHUB_REPOSITORY || 'GlebFedotov/clash-verge-plus'
const ROOT = process.cwd()
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const version = (process.env.RELEASE_VERSION || PKG.version).replace(/^v/i, '')
const tag = process.env.RELEASE_TAG || `v${version}`
const notesFile = process.env.RELEASE_NOTES_FILE || ''
const rawNotes =
  notesFile && fs.existsSync(notesFile)
    ? fs.readFileSync(notesFile, 'utf8').trim()
    : (process.env.RELEASE_NOTES || '').trim()

const nsisDirs = [
  path.join(
    ROOT,
    'src-tauri',
    'target',
    'x86_64-pc-windows-msvc',
    'release',
    'bundle',
    'nsis',
  ),
  path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'nsis'),
  path.join(
    ROOT,
    'target',
    'x86_64-pc-windows-msvc',
    'release',
    'bundle',
    'nsis',
  ),
  path.join(ROOT, 'target', 'release', 'bundle', 'nsis'),
]

const findArtifact = (suffix) => {
  for (const dir of nsisDirs) {
    if (!fs.existsSync(dir)) continue
    const files = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(suffix) && !name.includes('fixed_webview2'))
    const exact = files.find((name) => name.includes(`_${version}_`))
    const match = exact || files[0]
    if (match) return path.join(dir, match)
  }
  return null
}

const exePath = findArtifact('x64-setup.exe')
const sigPath = findArtifact('x64-setup.exe.sig')

if (!exePath) {
  throw new Error(
    `Could not find built NSIS x64-setup.exe in: ${nsisDirs.join(', ')}`,
  )
}
if (!sigPath) {
  throw new Error(
    `Could not find updater signature x64-setup.exe.sig next to ${exePath}. Ensure TAURI_SIGNING_PRIVATE_KEY is set during build.`,
  )
}

const outDir = path.join(ROOT, 'release-assets')
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })

const assetName = `Clash.Verge.Plus_${version}_x64-setup.exe`
const sigAssetName = `${assetName}.sig`

fs.copyFileSync(exePath, path.join(outDir, assetName))
fs.copyFileSync(sigPath, path.join(outDir, sigAssetName))

const signature = fs.readFileSync(sigPath, 'utf8').trim()
const downloadUrl = `https://github.com/${REPO}/releases/download/${tag}/${assetName}`

const manifest = {
  version,
  notes: rawNotes || `Clash Verge+ ${tag}`,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: downloadUrl,
    },
    'windows-x86_64-nsis': {
      signature,
      url: downloadUrl,
    },
  },
}

const manifestPath = path.join(outDir, 'latest.json')
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

console.log(`Prepared release assets in ${outDir}:`)
console.log(` - ${assetName}`)
console.log(` - ${sigAssetName}`)
console.log(` - latest.json (version=${version}, url=${downloadUrl})`)
