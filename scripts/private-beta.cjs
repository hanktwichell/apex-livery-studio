// Runs before signing. Remove the afterPack entry for a build without private assets.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { createGunzip } = require('node:zlib')
const exec = require('node:util').promisify(require('node:child_process').execFile)
const source = 'https://raw.githubusercontent.com/hanktwichell/lmu-livery-templates/16e9ef2ea983db5a99a167317a640e6cbdbb3fe5/templates/'

async function download(name, dir) {
  if (!/^[\w. -]+$/.test(name) || name.startsWith('.')) throw Error('Invalid asset filename')
  const file = path.join(dir, name)
  await exec('curl', ['-fsSL', '--retry', '4', '--retry-all-errors', '--max-time', '180', '-o', file, source + encodeURIComponent(name)])
  return file
}

async function digest(stream) {
  const hash = createHash('sha256')
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}

async function stage(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const manifest = await download('templates.json', dir)
  if (await digest(fs.createReadStream(manifest)) !== '5fd48d4a8023aa11d42ae82933cb46a3962b06736ae18b52e002c39d700a8224') throw Error('Unexpected template manifest')
  const { templates } = JSON.parse(fs.readFileSync(manifest))
  const queue = [...templates]
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const t = queue.shift()
      const file = await download(t.url, dir)
      if (fs.statSync(file).size !== t.download || await digest(fs.createReadStream(file).pipe(createGunzip())) !== t.sha256) throw Error('Template mismatch ' + t.file)
      await download(t.thumb, dir)
    }
  }))
  console.log('Verified blank templates', templates.length)
}

// The stock livery list and its pictures (about 15 MB). The 653 stock PSDs (4.9 GB) are too large
// for an installer; the app installs them once from the same commit (src/main/stockLiveries.ts).
const stockCommit = '3280f089cd58c871681ebf95b4ad13da4dbc71ea'
const stockSource = `https://raw.githubusercontent.com/hanktwichell/liveryhaus/${stockCommit}/stock-liveries/`
const stockCatalogSha = '83f612cdcd4df7eee723cd920d2bf0be3b7c2beff960ac5613ef610df5a769cd'

async function stageStock(dir) {
  const previews = path.join(dir, 'previews')
  fs.mkdirSync(previews, { recursive: true })
  const catalog = path.join(dir, 'catalog.json')
  await exec('curl', ['-fsSL', '--retry', '4', '--retry-all-errors', '--max-time', '180', '-o', catalog, stockSource + 'catalog.json'])
  if (await digest(fs.createReadStream(catalog)) !== stockCatalogSha) throw Error('Unexpected stock livery list')
  const sums = new Map(fs.readFileSync(path.join(__dirname, 'stock-previews.sha256'), 'utf8').trim().split(/\r?\n/).map(l => l.trim().split(/\s+/).reverse()))
  const { liveries } = JSON.parse(fs.readFileSync(catalog))
  const wanted = [...new Set(liveries.map(l => l.preview))]
  if (wanted.some(p => !sums.has(p) || !/^previews\/[0-9a-f]{64}\.jpg$/.test(p))) throw Error('Stock livery picture not in stock-previews.sha256')
  const queue = [...wanted]
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const rel = queue.shift()
      const file = path.join(dir, rel)
      await exec('curl', ['-fsSL', '--retry', '4', '--retry-all-errors', '--max-time', '120', '-o', file, stockSource + rel])
      if (await digest(fs.createReadStream(file)) !== sums.get(rel)) throw Error('Stock livery picture mismatch ' + rel)
    }
  }))
  console.log('Verified stock livery list', liveries.length, 'and pictures', wanted.length)
}

module.exports = async context => {
  if (process.env.LMU_NO_PRIVATE_ASSETS === '1') return
  const dir = context.electronPlatformName === 'darwin'
    ? path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app', 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources')
  const models = path.join(dir, 'fleet')
  fs.mkdirSync(models, { recursive: true })
  const catalog = require('../models/catalog.json')
  for (const car of catalog) {
    const file = path.join('models', car.file)
    if (await digest(fs.createReadStream(file)) !== car.glbSha256) throw Error('Model mismatch ' + file)
    fs.copyFileSync(file, path.join(models, car.file))
  }
  fs.copyFileSync('models/catalog.json', path.join(models, 'catalog.json'))
  console.log('Verified car models', catalog.length)
  await stage(path.join(dir, 'blank-templates'))
  await stageStock(path.join(dir, 'stock-liveries'))
}
if (require.main === module) {
  if (process.argv[2] === '--stock') stageStock(process.argv[3])
  else stage(process.argv[2])
}
