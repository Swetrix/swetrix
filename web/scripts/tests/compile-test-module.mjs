import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import { transformSync } from 'esbuild'

export function compileTestModule(url) {
  const { code } = transformSync(readFileSync(url, 'utf8'), {
    loader: 'ts',
    format: 'cjs',
    target: 'es2022',
  })
  const script = new Script(code, { filename: fileURLToPath(url) })

  return (context) => {
    const module = { exports: {} }
    script.runInNewContext({ ...context, module, exports: module.exports })
    return module.exports
  }
}
