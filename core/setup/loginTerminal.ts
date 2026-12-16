import { spawn } from 'child_process'
import { resolveClaudeBin } from '../agent/claude-runner.js'
import { resolveCodexBin } from '../agent/codex-runner.js'

/**
 * Opens a terminal window running the CLI's own sign-in command, so a user who
 * picked Claude Code or Codex in Settings can log in without hunting for a
 * terminal. The command is fixed per provider (never user or model text), and
 * the sign-in itself happens in the CLI and its browser flow, not in this app.
 */
export type LoginProvider = 'claude-cli' | 'codex-cli'

export interface TerminalCommand { file: string; args: string[]; verbatim?: boolean }

const LOGIN_ARGS: Record<LoginProvider, string[]> = {
  'claude-cli': ['auth', 'login'],
  'codex-cli': ['login'],
}

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`
const appleScriptString = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

export function loginTerminalCommand(provider: LoginProvider, binary: string, platform: NodeJS.Platform = process.platform): TerminalCommand {
  const args = LOGIN_ARGS[provider]
  if (!args) throw new Error('Sign-in is only available for the Claude Code and Codex CLIs')
  if (platform === 'darwin') {
    const line = [shellQuote(binary), ...args].join(' ')
    return { file: 'osascript', args: ['-e', 'tell application "Terminal"', '-e', 'activate', '-e', `do script "${appleScriptString(line)}"`, '-e', 'end tell'] }
  }
  if (platform === 'win32') {
    return { file: 'cmd.exe', args: ['/d', '/c', 'start', '"Sign in"', 'cmd.exe', '/k', [`"${binary.replace(/"/g, '')}"`, ...args].join(' ')], verbatim: true }
  }
  return { file: 'x-terminal-emulator', args: ['-e', binary, ...args] }
}

/** Resolves the CLI and opens the terminal; rejects when the CLI is not installed or no terminal starts. */
export function openLoginTerminal(provider: LoginProvider): Promise<void> {
  const binary = provider === 'claude-cli' ? resolveClaudeBin() : resolveCodexBin()
  if (!binary) return Promise.reject(new Error(`${provider === 'claude-cli' ? 'Claude Code' : 'Codex'} CLI was not found. Install it first.`))
  const command = loginTerminalCommand(provider, binary)
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', shell: false, windowsVerbatimArguments: command.verbatim })
    child.once('error', () => reject(new Error('No terminal could be opened. Run the sign-in command yourself.')))
    child.once('spawn', () => { child.unref(); resolve() })
  })
}
