import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fake = vi.hoisted(() => ({ binary: '' }))
vi.mock('../../../core/agent/claude-runner.js', () => ({
  findClaudeBin: () => fake.binary,
  restrictedCliArgs: () => [],
  restrictedCliEnv: () => ({ PATH: process.env['PATH'] }),
}))
vi.mock('../../../core/setup/appConfig.js', () => ({ getActiveModel: () => 'sonnet', readConfig: () => ({}) }))
import { runClaudeAgent } from '../../../core/agent/ClaudeAgentRunner.js'

let root: string
/** A stand-in for the claude CLI: a shell script that prints the given stream lines, optionally after a pause. */
function fakeCli(body: string) {
  fake.binary = path.join(root, 'claude')
  fs.writeFileSync(fake.binary, `#!/bin/sh\ncat > /dev/null\n${body}\n`, { mode: 0o755 })
}
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-claude-agent-test-')) })
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('Claude CLI agent runner', () => {
  it('fails loudly when the CLI does not finish in time, instead of reporting an empty success', async () => {
    fakeCli('sleep 5')
    await expect(runClaudeAgent({ caseDir: root, prompt: 'Cylinder', onEvent: () => {}, timeoutMs: 300 }))
      .rejects.toThrow(/did not finish within/)
  })

  it('turns partial stream events into progress the panel can show while a long turn is still open', async () => {
    const line = (value: unknown) => `echo '${JSON.stringify(value)}'`
    const partial = (event: unknown) => line({ type: 'stream_event', event })
    fakeCli([
      partial({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }),
      partial({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'Write', input: {} } }),
      partial({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: `{"file_path": "${root}/system/blockMeshDict", "content": "FoamFile` } }),
      partial({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't2', name: 'Read', input: {} } }),
      partial({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: `{"file_path": "${root}/system/controlDict"}` } }),
      line({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' }),
    ].join('\n'))
    const statuses: string[] = []
    await runClaudeAgent({ caseDir: root, prompt: 'Cylinder', onEvent: (event) => { if (event.type === 'status') statuses.push(event.message) }, timeoutMs: 10_000 })
    expect(statuses).toEqual(['Thinking through the setup…', 'Writing system/blockMeshDict…', 'Reading system/controlDict…'])
  })

  it('counts thinking tokens so a long silent turn visibly moves', async () => {
    const line = (value: unknown) => `echo '${JSON.stringify(value)}'`
    const tokens = (estimated_tokens: number) => line({ type: 'system', subtype: 'thinking_tokens', estimated_tokens })
    fakeCli([
      line({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } } }),
      tokens(50), tokens(400), tokens(450), tokens(2600), tokens(2650), tokens(12400),
      line({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' }),
    ].join('\n'))
    const statuses: string[] = []
    await runClaudeAgent({ caseDir: root, prompt: 'Cylinder', onEvent: (event) => { if (event.type === 'status') statuses.push(event.message) }, timeoutMs: 10_000 })
    // Whole-hundreds below 1k, one decimal in thousands; repeats are dropped.
    expect(statuses).toEqual([
      'Thinking through the setup…',
      'Thinking through the setup · 400 tokens',
      'Thinking through the setup · 2.6k tokens',
      'Thinking through the setup · 12.4k tokens',
    ])
  })

  it('still reports a caller cancellation as aborted', async () => {
    fakeCli('sleep 5')
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 200)
    expect(await runClaudeAgent({ caseDir: root, prompt: 'Cylinder', onEvent: () => {}, signal: controller.signal, timeoutMs: 10_000 }))
      .toMatchObject({ finishReason: 'aborted' })
  })
})
