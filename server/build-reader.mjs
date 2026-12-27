import { spawnSync } from 'node:child_process'
import { mkdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (process.platform === 'darwin') {
  mkdirSync('bin', { recursive: true })
  const tool = 'bin/reader',
    source = 'server/reader.swift'
  if ((statSync(tool, { throwIfNoEntry: false })?.mtimeMs ?? 0) < statSync(source).mtimeMs) {
    const build = spawnSync(
      'swiftc',
      ['-module-cache-path', join(tmpdir(), 'thinkly-swift-modules'), source, '-O', '-o', tool],
      { stdio: 'inherit' },
    )
    if (build.status)
      console.warn(
        'Apple Vision and PDF import unavailable. Install Xcode Command Line Tools to enable them.',
      )
  }
}
