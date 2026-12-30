export const models = {
  plamo: {
    name: 'PLaMo 3 Translate 0.8B',
    role: 'Translation with sentence context and Japanese register',
    repo: 'pfnet/plamo-3-translate-0.8b-GGUF',
    revision: '437115d67f543bcf630eac1cdc0735f8cdee4b2e',
    file: 'plamo-3-translate-0.8b-Q4_0.gguf',
    size: 547543232,
    sha: '33deed2822f799de4d15bb03bea1ac40efa7d663d9239ee54cc7f65f5ab92917',
    license:
      'PFN model license. Commercial use requires prior registration and eligibility or a separate license.',
  },
  plamo2: {
    name: 'PLaMo 3 Translate 2B',
    role: 'Larger translator for complex phrasing · allow 6 GB free memory',
    repo: 'pfnet/plamo-3-translate-2b-GGUF',
    revision: '784723518cc5a92bdca184a79b4b9934c9543b2d',
    file: 'plamo-3-translate-2b-Q4_0.gguf',
    size: 1698577120,
    sha: '429b7934c88332262b4cca9fd5de36eb02e00f42dcd08ceb511a23e7ee4abafb',
    license:
      'PFN model license. Commercial use requires prior registration and eligibility or a separate license. Use a high-memory 64-bit desktop browser.',
  },
  hymt3: {
    name: 'Hy-MT3 1.8B',
    role: 'Contextual translation · allow 6 GB free memory',
    repo: 'tencent/Hy-MT3-1.8B-GGUF',
    revision: '02969629feae5b30a9c084179517a5de188f8862',
    file: 'Hy-MT3-1.8B-Q4_K_M.gguf',
    size: 1348432160,
    sha: 'bae6e591103654ff43ef0de7d1492f6e6df1f955505f6bb2cc52e86fc399a942',
    license: 'Apache 2.0 · Tencent Hunyuan. Use a high-memory 64-bit browser.',
  },
  qwen: {
    name: 'Qwen 2.5 0.5B Instruct',
    role: 'Tutor, grammar questions and short translations',
    repo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    revision: '9217f5db79a29953eb74d5343926648285ec7e67',
    file: 'qwen2.5-0.5b-instruct-q4_0.gguf',
    size: 428730208,
    sha: '7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed',
    license: 'Apache 2.0 · Qwen team',
  },
} as const
export type ModelId = keyof typeof models
export const modelIds = Object.keys(models) as ModelId[]
export function isModel(value: unknown): value is ModelId {
  return typeof value === 'string' && Object.hasOwn(models, value)
}
