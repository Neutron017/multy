import { realpathSync } from 'node:fs'
export default { root: realpathSync(process.cwd()), build: { outDir: 'dist/client' }, server: { proxy: { '/api': 'http://127.0.0.1:3000' } } }
