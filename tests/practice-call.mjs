// A pretend meeting window that asks interview questions out loud.
//   npm run practice          open it, then pick its window in Thinkly
//   npm run test:mac:window   let the Mac app capture it and answer for real
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const dir = mkdtempSync(join(tmpdir(), 'thinkly-practice-'))
const meeting = join(dir, 'practice-call')
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
execFileSync(
  '/usr/bin/swiftc',
  ['-O', '-swift-version', '5', join(import.meta.dirname, 'practice-call.swift'), '-o', meeting],
  { stdio: 'inherit' },
)
const child = process.argv.includes('--test')
  ? spawn(join(root, 'Thinkly.app/Contents/MacOS/Thinkly'), ['--test-window'], {
      stdio: 'inherit',
      env: { ...process.env, THINKLY_PRACTICE: meeting },
    })
  : spawn(meeting, { stdio: 'inherit' })
if (!process.argv.includes('--test'))
  console.log('In Thinkly: Start > Meeting window with audio > pick "Thinkly practice meeting".')
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => process.exit(code ?? 1))
