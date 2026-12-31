import { resolveLanguage } from '../language'
import type { Lang } from '../types'
import type { Cue } from './captions'

// English first preserves word boundaries in mixed automatic scans. With
// Chinese selected, keep English available for embedded Latin words.
export function ocrCodes(lang: Lang, autoLanguage: boolean) {
  if (autoLanguage) return ['eng', 'chi_tra']
  return lang === 'zh' ? ['chi_tra', 'eng'] : ['eng']
}

export function cleanScan(text: string) {
  return text.replace(/(?<=\p{Script=Han})[ \t]+(?=[\p{Script=Han}。！？、，；：!?.,;:])/gu, '').trim()
}

// Speaker labels can use a different script from their dialogue. Exclude
// them only from detection, leaving the displayed cue and its offsets intact.
function dialogue(text: string) {
  return text.replace(/^[ \t]*(?:[-–—][ \t]*)?[^\n:：]{1,40}[:：]/gm, '')
}

export function captionLanguages(cues: Cue[], lang: Lang, autoLanguage: boolean) {
  if (!autoLanguage) return { track: lang, forCue: () => lang }
  // Sample across the track for numeric cues, music symbols and gaps.
  const sample: string[] = []
  const stride = Math.max(1, Math.ceil(cues.length / 32))
  for (let i = 0; i < cues.length; i += stride) sample.push(dialogue(cues[i].text.slice(0, 256)))
  const track = resolveLanguage(sample.join('\n'), { language: lang, autoLanguage })
  return {
    track,
    forCue: (cue: Cue) => resolveLanguage(dialogue(cue.text), { language: track, autoLanguage }),
  }
}
