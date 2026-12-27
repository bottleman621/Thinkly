// AppKit owns the other end of this pipe. Also exit after a forced app quit.
process.stdin.on('end', () => process.exit(0))
process.stdin.resume()
await import('./server/index.mjs')
