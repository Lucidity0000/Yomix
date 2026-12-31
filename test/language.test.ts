import test from 'node:test'
import assert from 'node:assert/strict'
import { detectLanguage, resolveLanguage } from '../src/language'
import { normalizeState, initialState } from '../src/types'
import { samples } from '../src/stories'

test('auto-detect recognizes either source, short selections and full sample texts', () => {
  for (const lang of ['en', 'zh'] as const) {
    const other = lang === 'en' ? 'zh' : 'en'
    for (const story of samples[lang]) assert.equal(detectLanguage(story.text, other), lang)
  }
  assert.equal(detectLanguage('趕上了！'), 'zh')
  assert.equal(detectLanguage('開冷氣'), 'zh')
  assert.equal(detectLanguage('𠮷'), 'zh')
  assert.equal(detectLanguage('café', 'zh'), 'en')
  assert.equal(detectLanguage('Train!', 'zh'), 'en')
})

test('mixed names and links do not override the main language, and neutral text uses the fallback', () => {
  assert.equal(detectLanguage('I made it in time for the train to 東京.', 'zh'), 'en')
  assert.equal(detectLanguage('我今天搭了 Taiwan High Speed Rail 到台北。'), 'zh')
  assert.equal(detectLanguage('趕上了！https://example.org/a/long/path?q=now'), 'zh')
  assert.equal(detectLanguage('請寄到 test@example.com'), 'zh')
  assert.equal(detectLanguage('123 — 🙂  ～', 'zh'), 'zh')
  assert.equal(detectLanguage(''), 'en')
  assert.equal(detectLanguage('https://example.org/hello', 'zh'), 'zh')
})

test('previous profiles start in auto with their old fallback and explicit overrides survive reload', () => {
  const legacy = normalizeState({ language: 'zh' })
  assert.equal(legacy.autoLanguage, true)
  assert.equal(resolveLanguage('2026', legacy), 'zh')
  assert.equal(resolveLanguage('I made it in time!', legacy), 'en')
  assert.equal(resolveLanguage('我趕上了電車。', initialState), 'zh')
  const manual = normalizeState({ language: 'en', autoLanguage: false })
  assert.equal(resolveLanguage('我趕上了電車。', manual), 'en')
  assert.equal(normalizeState(JSON.parse(JSON.stringify(manual))).autoLanguage, false)
})
