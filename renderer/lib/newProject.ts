import { scenarioById, type CaseModel, type ScenarioId } from './caseModel'

/** Bundled examples that mesh, solve and show results on every engine today. */
export const EXAMPLES: readonly { id: ScenarioId; title: string; summary: string }[] = (['teaching-cavity', 'dam-break'] as const)
  .map((id) => ({ id, title: scenarioById(id)!.title, summary: scenarioById(id)!.summary }))

export type StartChoice = 'describe' | ScenarioId

const NAME_LIMIT = 48

/** The typed name, else the description's first sentence cut at a word, else a placeholder. */
export function projectName(name: string, description: string): string {
  const typed = name.trim()
  if (typed) return typed
  const sentence = description.trim().split(/(?<=[.!?])\s|\n/)[0]?.replace(/[.!?]+$/, '').trim() ?? ''
  if (!sentence) return 'Untitled simulation'
  if (sentence.length <= NAME_LIMIT) return sentence
  const cut = sentence.slice(0, NAME_LIMIT + 1)
  const space = cut.lastIndexOf(' ')
  return (space > 12 ? cut.slice(0, space) : cut.slice(0, NAME_LIMIT)).replace(/[,;:\s]+$/, '')
}

export interface CreateArgs { name: string; prompt: string; scenario?: ScenarioId }

/** What the new-project dialog sends to POST /api/projects. */
export function createArgs(choice: StartChoice, name: string, description: string): CreateArgs {
  if (choice === 'describe') return { name: projectName(name, description), prompt: description.trim() }
  return { name: name.trim() || scenarioById(choice)!.title, prompt: '', scenario: choice }
}

/** Only wind-tunnel and pipe cases are built from parts; box cases come from their files. */
export function usesShapeBuilder(model: CaseModel | null): boolean {
  return !!model && model.geometry.domain !== 'box'
}
