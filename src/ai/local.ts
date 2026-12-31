import { infer } from './models'
import { hyPrompt, escapeChatMarkers, plamoPrompt } from './context'
import type { OverlayRunner } from './overlay'

// This entry point accepts only on-device model identifiers. It has no
// dependency on the session's selected chat service or its credentials.
export const runOverlay: OverlayRunner = async (model, ctx, signal) => {
  signal.throwIfAborted()
  let result: string
  // These forms are used only to stop a failed check as it streams. Never
  // put them in the model's prompt, constraints or sampling parameters.
  // Diagnostic calls without a proposed form need the raw completion.
  const forms = ctx.target.ja ? [ctx.target.ja, ...(ctx.alternativeForms ?? [])] : undefined
  if (model === 'plamo' || model === 'plamo2')
    result = await infer(model, plamoPrompt(ctx), signal, 36, forms)
  else if (model === 'hymt3')
    result = await infer(model, [{ role: 'user', content: hyPrompt(ctx) }], signal, 36, forms)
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
          content:
            'Context: ' +
            escapeChatMarkers(ctx.sentence) +
            '\nTranslate into ' +
            style +
            'Japanese: ' +
            escapeChatMarkers(ctx.source),
        },
      ],
      signal,
      36,
      forms,
    )
  } else throw new Error('Unknown on-device model.')
  signal.throwIfAborted()
  return result
}
