import { infer } from './models'
import { hyPrompt, plamoPrompt } from './context'
import type { OverlayRunner } from './overlay'

// This entry point accepts only on-device model identifiers. It has no
// dependency on the session's selected chat service or its credentials.
export const runOverlay: OverlayRunner = async (model, ctx, signal) => {
  signal.throwIfAborted()
  let result: string
  if (model === 'plamo' || model === 'plamo2') result = await infer(model, plamoPrompt(ctx), signal, 36)
  else if (model === 'hymt3')
    result = await infer(model, [{ role: 'user', content: hyPrompt(ctx) }], signal, 36)
  else if (model === 'qwen') {
    const style = ctx.register === 'neutral' ? '' : ctx.register + ' '
    result = await infer(
      'qwen',
      [
        {
          role: 'system',
          content:
            ctx.target.kind === 'word'
              ? 'You are a Japanese translator. Give only one Japanese word, without any extra text.'
              : 'Translate only the marked phrase into Japanese. Keep its tense and polarity. Return only the translation.',
        },
        {
          role: 'user',
          content: 'Context: ' + ctx.sentence + '\nTranslate into ' + style + 'Japanese: ' + ctx.source,
        },
      ],
      signal,
      36,
    )
  } else throw new Error('Unknown on-device model.')
  signal.throwIfAborted()
  return result
}
