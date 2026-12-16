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

/** Where the app's content comes from, for the credits list in Settings: what it is used for (an i18n key), who made it, its licence and where to find it. */
export type Source = { id: string; use: string; name: string; by?: string; licence: string; licenceUrl?: string; url: string }

const BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/'
export const SOURCES: Source[] = [
  { id: 'vi-meanings', use: 'src.useVi', name: 'MinhQND dictionary, from Wiktionary and other open dictionaries (as cleaned by skypediacode)', licence: 'CC BY-SA 4.0', licenceUrl: BY_SA, url: 'https://github.com/skypediacode/english-vietnamese-dictionary' },
  { id: 'cefr', use: 'src.useLevels', name: 'CEFR-J Vocabulary Profile 1.5 and Octanove Vocabulary Profile (Open Language Profiles)', licence: 'CC BY-SA 4.0', licenceUrl: BY_SA, url: 'https://github.com/openlanguageprofiles/olp-en-cefrj' },
  { id: 'wordnet', use: 'src.useEnglish', name: 'WordNet', by: 'Princeton University', licence: 'WordNet License', licenceUrl: 'https://wordnet.princeton.edu/license-and-commercial-use', url: 'https://wordnet.princeton.edu' },
  { id: 'cmudict', use: 'src.useIpa', name: 'CMU Pronouncing Dictionary', by: 'Carnegie Mellon University', licence: 'BSD-style', url: 'http://www.speech.cs.cmu.edu/cgi-bin/cmudict' },
  { id: 'sets', use: 'src.useSets', name: 'TOEIC Service List, Business Service List and New General Service List', by: 'Browne, Culligan and Phillips', licence: 'CC BY-SA 4.0', licenceUrl: BY_SA, url: 'https://www.newgeneralservicelist.com' },
  { id: 'arasaac', use: 'src.usePictograms', name: 'ARASAAC pictograms', by: 'Sergio Palao, Gobierno de Aragón', licence: 'CC BY-NC-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/', url: 'https://arasaac.org' },
  { id: 'openmoji', use: 'src.useEmoji', name: 'OpenMoji', by: 'HfG Schwäbisch Gmünd and contributors', licence: 'CC BY-SA 4.0', licenceUrl: BY_SA, url: 'https://openmoji.org' },
  { id: 'openverse', use: 'src.usePhotos', name: 'Openverse', licence: 'CC licences', url: 'https://openverse.org' },
  { id: 'pixabay', use: 'src.usePhotos', name: 'Pixabay', licence: 'Pixabay Content Licence', url: 'https://pixabay.com/service/license-summary/' },
  { id: 'pexels', use: 'src.usePhotos', name: 'Pexels', licence: 'Pexels licence', url: 'https://www.pexels.com/license/' },
  { id: 'globalvoices', use: 'src.useNewsFull', name: 'Global Voices', licence: 'CC BY 3.0', licenceUrl: 'https://creativecommons.org/licenses/by/3.0/', url: 'https://globalvoices.org' },
  { id: 'nasa', use: 'src.useNewsFull', name: 'NASA', licence: 'Public domain', url: 'https://www.nasa.gov' },
  { id: 'papers', use: 'src.useNewsBrief', name: 'BBC, The Guardian and NPR', licence: 'their own terms', url: 'https://www.bbc.co.uk/news' },
  { id: 'gemini', use: 'src.useAi', name: 'Google Gemini', by: 'Google', licence: 'Google terms', url: 'https://ai.google.dev' },
  { id: 'claude', use: 'src.useAi', name: 'Claude', by: 'Anthropic', licence: 'Anthropic terms', url: 'https://www.anthropic.com' },
]
