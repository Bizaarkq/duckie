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
