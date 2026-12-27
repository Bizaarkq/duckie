// The voices Duckie can use, as sherpa-onnx packages them.
//   catalog.mjs list [language]   names, one per line
//   catalog.mjs installed         names on this machine
//   catalog.mjs resolve <name>    folder, download URL and SHA-256
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { folderOf, packed, packedFor, voicesIn } from './voices.mjs'

const RELEASE =
  'https://api.github.com/repos/k2-fsa/sherpa-onnx/releases/tags/tts-models'
const FILE = /^vits-piper-([a-z]{2,3}_[A-Z]{2}-.+)\.tar\.bz2$/
const HOME = process.env.DUCKIE_HOME ?? join(homedir(), '.local/share/duckie')

const assets = async () => {
  const answer = await fetch(RELEASE)

  if (!answer.ok) throw new Error(`The voice catalog answered ${answer.status}`)

  return (await answer.json()).assets
}

// One without a checksum cannot be verified, so it is not offered.
const download = asset => ({
  url: asset.browser_download_url,
  sha: asset.digest.replace('sha256:', ''),
})

const voices = async () =>
  (await assets()).flatMap(asset => {
    const name = FILE.exec(asset.name)?.[1]
    const isWhole = name && !/-(int8|fp16)$/.test(name) && asset.digest

    return isWhole
      ? [{ name, ...download(asset) }]
      : []
  })

const find = async name => {
  const pack = packed(name)

  if (!pack) return (await voices()).find(one => one.name === name)
  const asset = (await assets()).find(one => one.name === pack.file && one.digest)

  return asset && download(asset)
}

const [action, wanted = ''] = process.argv.slice(2)

try {
  if (action === 'installed') {
    const folder = join(HOME, 'models/voices')
    const names = existsSync(folder) ? readdirSync(folder) : []
    console.log(names.sort().flatMap(voicesIn).join('\n'))
  } else if (action === 'list') {
    const names = (await voices()).map(voice => voice.name).sort()
    const mine = names.filter(name => name.startsWith(wanted))
    console.log([...packedFor(wanted), ...mine].join('\n'))
  } else if (action === 'resolve') {
    const voice = await find(wanted)
    if (!voice) throw new Error(`No voice called ${wanted}`)
    console.log(`${folderOf(wanted)} ${voice.url} ${voice.sha}`)
  } else {
    throw new Error('Use: list [language] | installed | resolve <name>')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
