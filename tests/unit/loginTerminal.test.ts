import { describe, expect, it } from 'vitest'
import { loginTerminalCommand } from '../../core/setup/loginTerminal.js'

describe('loginTerminalCommand', () => {
  it('opens Terminal on macOS with the Claude Code sign-in command', () => {
    const command = loginTerminalCommand('claude-cli', '/Users/me/.local/bin/claude', 'darwin')
    expect(command.file).toBe('osascript')
    expect(command.args.join('\n')).toContain(`do script "'/Users/me/.local/bin/claude' auth login"`)
    expect(command.args.join('\n')).toContain('activate')
  })

  it('uses codex login for Codex', () => {
    const command = loginTerminalCommand('codex-cli', '/opt/bin/codex', 'darwin')
    expect(command.args.join('\n')).toContain(`do script "'/opt/bin/codex' login"`)
  })

  it('escapes quotes so a binary path cannot break out of the script', () => {
    const command = loginTerminalCommand('claude-cli', `/tmp/it's "odd"/claude`, 'darwin')
    const script = command.args.join('\n')
    expect(script).toContain(String.raw`do script "'/tmp/it'\\''s \"odd\"/claude' auth login"`)
  })

  it('opens a console window on Windows', () => {
    const command = loginTerminalCommand('claude-cli', 'C:\\Users\\me\\claude.exe', 'win32')
    expect(command.file).toBe('cmd.exe')
    expect(command.args).toEqual(['/d', '/c', 'start', '"Sign in"', 'cmd.exe', '/k', '"C:\\Users\\me\\claude.exe" auth login'])
  })

  it('falls back to the desktop terminal on Linux', () => {
    const command = loginTerminalCommand('claude-cli', '/usr/bin/claude', 'linux')
    expect(command).toEqual({ file: 'x-terminal-emulator', args: ['-e', '/usr/bin/claude', 'auth', 'login'] })
  })
})
