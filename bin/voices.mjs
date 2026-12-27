// The voices that come many to a download. Every other name is a Piper voice,
// with a download of its own.
const SUPERTONIC_LANGUAGES = new Set(
  ('ar bg cs da de el en es et fi fr hi hr hu id it ja ko lt lv nl pl pt ro ru ' +
    'sk sl sv tr uk vi').split(' '),
)

const PACKS = {
  supertonic: {
    file: 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2',
    speakers: Object.fromEntries(
      ['f1', 'f2', 'f3', 'f4', 'f5', 'm1', 'm2', 'm3', 'm4', 'm5'].map((name, i) => [name, i]),
    ),
    speaks: language => SUPERTONIC_LANGUAGES.has(language),
  },
  kokoro: {
    file: 'kokoro-multi-lang-v1_0.tar.bz2',
    speakers: { dora: 28, alex: 29 },
    speaks: language => language === 'es',
  },
}

/** `{ pack, file, sid }` for one of these voices. */
export const packed = name => {
  const [pack, speaker] = String(name).split('-')
  const sid = Object.hasOwn(PACKS, pack) ? PACKS[pack].speakers[speaker] : undefined

  return typeof sid !== 'number' || name !== `${pack}-${speaker}`
    ? undefined
    : { pack, file: PACKS[pack].file, sid }
}

/** Where a voice lives under `models/voices`. */
export const folderOf = name => packed(name)?.pack ?? name

const namesIn = pack => Object.keys(PACKS[pack].speakers).map(one => `${pack}-${one}`)

export const packedFor = language =>
  Object.keys(PACKS)
    .filter(pack => language === '' || PACKS[pack].speaks(language.slice(0, 2)))
    .flatMap(namesIn)

/** Every voice a folder holds. */
export const voicesIn = folder => (Object.hasOwn(PACKS, folder) ? namesIn(folder) : [folder])

const speaks = (folder, language) =>
  Object.hasOwn(PACKS, folder)
    ? PACKS[folder].speaks(language)
    : folder.startsWith(`${language}_`)

/** With none chosen: an installed voice that speaks the language, if any. */
export const installedFor = (folders, language) => {
  const folder = [...folders].sort().find(one => speaks(one, language))

  return folder && voicesIn(folder)[0]
}

/** The lightest download that speaks it, of `{ name, size }` release files. */
export const lightestFor = (files, language) => {
  const packs = Object.keys(PACKS).flatMap(pack => {
    const size = files.find(one => one.name === PACKS[pack].file)?.size

    return size ? [{ name: namesIn(pack)[0], folder: pack, size }] : []
  })

  return [...files.map(one => ({ ...one, folder: one.name })), ...packs]
    .filter(one => speaks(one.folder, language))
    .sort((a, b) => a.size - b.size || (a.name < b.name ? -1 : 1))[0]?.name
}

const LANGUAGES = [
  ...new Set([
    ...SUPERTONIC_LANGUAGES,
    ...'ca cy eu fa is ka kk ku lb ml ne no sq sr sw ur zh'.split(' '),
  ]),
]
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** The code of a language written as people do: "es-AR", "Español", "French". */
export const codeOf = text => {
  const said = plain(text)
  const code = /^([a-z]{2,3})(?:[-_]|$)/.exec(said)?.[1]

  return (
    code ??
    LANGUAGES.find(one =>
      ['en', 'es', one].some(locale => {
        const name = plain(new Intl.DisplayNames([locale], { type: 'language' }).of(one))

        return said === name || said.startsWith(`${name} `)
      }),
    )
  )
}
