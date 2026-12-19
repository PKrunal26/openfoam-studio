/**
 * The backend refuses a case the built-in engine cannot run (before the run, or part-way)
 * with a message that starts like this; it never runs OpenFOAM instead. A refusal before the
 * run has no run to open, so the workbench shows it beside the Run button.
 */
const ENGINE_REFUSAL = "The built-in engine can't run this case"

export function sidebarRunError(runStatus: string, errorMessage: string | null | undefined): string | null {
  if (runStatus !== 'failed' || !errorMessage) return null
  return errorMessage.startsWith(ENGINE_REFUSAL) ? errorMessage : null
}

/** Run warnings shown beside the Run button: the note about skipped function objects. */
const SKIPPED_NOTE = 'Function objects in controlDict were not run'

export function sidebarRunNotes(warnings: string[] | null | undefined): string[] {
  return (warnings ?? []).filter(w => w.startsWith(SKIPPED_NOTE))
}
