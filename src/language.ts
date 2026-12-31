import type { Lang, State } from './types'

export type SourceChoice = Lang | 'auto'

// Count words, not bytes. A Chinese word typically spans one or two Han
// characters. Ignore links and addresses, which often appear in either script.
export function detectLanguage(text: string, fallback: Lang = 'en'): Lang {
  let han = 0
  let latin = 0
  const tokens =
    /(?:https?:\/\/|www\.)[\w./?%#&=+~:@-]+|\b[\w.+-]{1,64}@[\w.-]{1,253}\.[a-z]+|(\p{Script=Han})|(\p{Script=Latin}+(?:['’]\p{Script=Latin}+)*)/giu
  for (const [, character, word] of text.matchAll(tokens)) {
    if (character) han++
    if (word) latin++
  }
  if (!han && !latin) return fallback
  return han >= latin * 2 ? 'zh' : 'en'
}

export function resolveLanguage(text: string, state: Pick<State, 'language' | 'autoLanguage'>): Lang {
  return state.autoLanguage ? detectLanguage(text, state.language) : state.language
}
