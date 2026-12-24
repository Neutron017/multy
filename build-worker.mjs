import { build } from 'esbuild'
import { existsSync, readFileSync as read, writeFileSync as write, mkdirSync, copyFileSync, readdirSync } from 'node:fs'
const assets = {}
for (const folder of ['dist/client', 'seed-files']) {
  for (const file of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue
    const name = (file.parentPath + '/' + file.name).replaceAll('\\', '/')
    const type = {
      html: 'text/html; charset=utf-8',
      js: 'application/javascript',
      mjs: 'application/javascript',
      css: 'text/css',
      svg: 'image/svg+xml',
      woff2: 'font/woff2',
      pdf: 'application/pdf',
    }[file.name.split('.').pop()]
    assets['/' + name.replace(/^dist\/client\//, '')] = [type, read(name).toString('base64')]
  }
}
if (existsSync('.openai/hosting.json')) {
  mkdirSync('dist/.openai', { recursive: true })
  copyFileSync('.openai/hosting.json', 'dist/.openai/hosting.json')
}
await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import worker from './worker.mjs'
const files=${JSON.stringify(assets)}
const ASSETS={fetch(req){
 const path=decodeURIComponent(new URL(req.url).pathname)
 const f=files[path==='/'?'/index.html':path]
 if(!Array.isArray(f))return new Response('Not found',{status:404})
 const bytes=Uint8Array.from(atob(f[1]),c=>c.charCodeAt(0))
 return new Response(req.method==='HEAD'?null:bytes,{headers:{'Content-Type':f[0],'X-Content-Type-Options':'nosniff'}})
}}
export default {fetch(request,env){return worker.fetch(request,{BUCKET:env.BUCKET,ASSETS})}}
`,
  },
  minify: true,
  bundle: true,
  format: 'esm',
  outfile: 'dist/server/index.js',
})
