// Credit lines for the open picture sets the shared words may use (api/scripts/import_images.py). Both licences require
// the author to be credited wherever the pictures are shown, so the page shows a line for each set it finds in use.
export type PictureSet = 'arasaac' | 'openmoji'

const HOSTS: Record<PictureSet, string> = {
  arasaac: 'https://static.arasaac.org/',
  openmoji: 'https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@',
}

/** Which sets the given picture links come from, in a fixed order. */
export function picturesSetsIn(images: readonly (string | null | undefined)[]): PictureSet[] {
  return (Object.keys(HOSTS) as PictureSet[]).filter((set) => images.some((src) => !!src && src.startsWith(HOSTS[set])))
}
