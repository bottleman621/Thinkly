import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test(
  'Mac capture handles synthetic PCM, recognition handoffs and static slides',
  {
    skip: process.platform !== 'darwin',
  },
  (t) => {
    const scratch = mkdtempSync(join(tmpdir(), 'thinkly-capture-'))
    t.after(() => rmSync(scratch, { force: true, recursive: true }))
    const binary = join(scratch, 'native-capture')
    const architecture = process.arch === 'arm64' ? 'arm64' : 'x86_64'
    // No AppKit entry point, app bundle, permissions, audio devices or model.
    execFileSync(
      'swiftc',
      [
        '-swift-version',
        '5',
        '-warnings-as-errors',
        '-target',
        architecture + '-apple-macosx14.4',
        '-module-cache-path',
        join(tmpdir(), 'thinkly-swift-modules'),
        ...['Capture', 'Transcriber', 'Rehearsal'].map((name) =>
          fileURLToPath(new URL('../mac/' + name + '.swift', import.meta.url)),
        ),
        fileURLToPath(new URL('./native-capture.swift', import.meta.url)),
        '-o',
        binary,
      ],
      { timeout: 120_000 },
    )
    execFileSync(binary, { timeout: 15_000, stdio: 'pipe' })
  },
)
