import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.join(__dirname, '../../../classroom')
const LESSONS = readdirSync(path.join(ROOT, 'tutorials')).filter((id) => existsSync(path.join(ROOT, 'tutorials', id, 'tutorial.json')))
const guide = (id: string) => readFileSync(path.join(ROOT, 'tutorials', id, 'guide.md'), 'utf8')
const lesson = (id: string) => JSON.parse(readFileSync(path.join(ROOT, 'tutorials', id, 'tutorial.json'), 'utf8')) as { summary: string }
const landing = () => readFileSync(path.join(ROOT, 'web/public/landing.html'), 'utf8')

describe('lesson text', () => {
  it.each(LESSONS)('%s: the card summary fits its three lines', (id) => {
    expect(lesson(id).summary.length).toBeLessThanOrEqual(130)
  })

  it.each(LESSONS)('%s: the guide names controls by their real labels', (id) => {
    // The control is "Velocity overlay", the plane control has no "Normal" label,
    // and the button reads "Reset 2 changes", so none of these can be found on screen.
    expect(guide(id)).not.toMatch(/Velocity vectors|Reset changes|\*\*Normal\*\*|\*\*Position\*\*/)
  })

  it.each(LESSONS)('%s: the guide does not end by repeating its opening list', (id) => {
    expect(guide(id)).not.toContain('What you have learned')
  })

  it('does not blame vortex shedding for collapsed bridges', () => {
    expect(guide('cylinder')).not.toMatch(/brought down/)
  })
})

describe('setting limits', () => {
  it('keeps the step below the relaxation factor at which OpenFOAM diverges', () => {
    const { params } = JSON.parse(readFileSync(path.join(ROOT, 'tutorials/backward-step/tutorial.json'), 'utf8')) as { params: { id: string; max?: number }[] }
    expect(params.find((param) => param.id === 'relax')!.max).toBeLessThanOrEqual(0.95) // 0.98 diverges
  })
})

describe('landing page', () => {
  it('sends instructors to the instructor page', () => {
    expect(landing()).toMatch(/href="\/admin">Instructor sign-in/)
  })

  it('mentions the engine the classroom offers beside OpenFOAM', () => {
    expect(landing()).toContain('Flow engine')
  })
})
