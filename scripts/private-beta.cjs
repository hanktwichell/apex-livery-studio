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
  await exec('curl', ['-fsSL', '--retry', '4', '--max-time', '180', '-o', file, source + encodeURIComponent(name)])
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
}
if (require.main === module) stage(process.argv[2])
