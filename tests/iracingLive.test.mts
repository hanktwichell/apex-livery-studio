import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  BACKUP_FOLDER,
  LivePaintWriter,
  findPaintFolder,
  isPaintFileName,
  listsTradingPaints,
  paintFolderCandidates
} from '../src/main/iracingLive.ts'
import { LiveScheduler, liveTarget } from '../src/renderer/src/iracing/livePreview.ts'
import { writeTga, readTga } from '../src/renderer/src/io/tga.ts'
import { iracingFileNames } from '../src/renderer/src/iracing/spec.ts'

const ids = { customer: '123456', team: '7890' }
const car = { kind: 'car' as const, carFolder: 'porsche992cup', size: 2048 as const, spec: true }

test('liveTarget names the files iRacing reads and the car folder', () => {
  const t = liveTarget(car, ids, 'C:\\Users\\me\\Documents\\iRacing\\paint', iracingFileNames)
  assert.deepEqual(t, {
    ok: true,
    folder: 'C:\\Users\\me\\Documents\\iRacing\\paint\\porsche992cup',
    id: '123456',
    paint: 'car_123456.tga',
    spec: 'car_spec_123456.tga',
    where: 'paint\\porsche992cup'
  })
  const num = liveTarget({ ...car, kind: 'car_num', spec: false }, ids, '/Users/me/Documents/iRacing/paint/', iracingFileNames)
  assert.ok(num.ok)
  assert.equal(num.folder, '/Users/me/Documents/iRacing/paint/porsche992cup')
  assert.equal(num.paint, 'car_num_123456.tga')
  assert.equal(num.spec, null)
  const team = liveTarget({ ...car, kind: 'team' }, ids, 'P', iracingFileNames)
  assert.ok(team.ok)
  assert.equal(team.paint, 'car_team_7890.tga')
  assert.equal(team.spec, 'car_spec_team_7890.tga')
  const helmet = liveTarget({ ...car, kind: 'helmet', carFolder: '' }, ids, 'P', iracingFileNames)
  assert.ok(helmet.ok)
  assert.equal(helmet.folder, 'P')
  assert.equal(helmet.paint, 'helmet_123456.tga')
  assert.equal(helmet.spec, null)
})

test('liveTarget says what is missing', () => {
  assert.equal(liveTarget(car, { customer: '', team: '' }, 'P', iracingFileNames).ok, false)
  assert.equal(liveTarget(car, { customer: '12a', team: '' }, 'P', iracingFileNames).ok, false)
  assert.equal(liveTarget(car, ids, null, iracingFileNames).ok, false)
  assert.equal(liveTarget({ ...car, carFolder: ' ' }, ids, 'P', iracingFileNames).ok, false)
  assert.equal(liveTarget({ ...car, carFolder: '..' }, ids, 'P', iracingFileNames).ok, false)
  assert.equal(liveTarget({ ...car, carFolder: 'a\\b' }, ids, 'P', iracingFileNames).ok, false)
})

test('the paint folder is found in Documents, then OneDrive Documents', () => {
  const c = paintFolderCandidates('C:\\Users\\me\\Documents', 'C:\\Users\\me', { OneDrive: 'C:\\Users\\me\\OneDrive' })
  assert.equal(c.length, 3)
  assert.ok(c[0].endsWith(join('iRacing', 'paint')))
  assert.ok(c[1].includes('OneDrive'))
  assert.equal(findPaintFolder(c, (p) => p === c[1]), c[1])
  assert.equal(findPaintFolder(c, () => false), null)
})

test('only iRacing paint file names are written', () => {
  for (const n of ['car_1.tga', 'car_num_12.tga', 'car_spec_3.tga', 'car_team_4.tga', 'car_spec_team_4.tga', 'helmet_5.tga', 'suit_6.tga']) assert.ok(isPaintFileName(n), n)
  for (const n of ['../car_1.tga', 'car_1.png', 'car_x.tga', 'car_1.tga.exe', 'paint.tga']) assert.ok(!isPaintFileName(n), n)
})

test('the writer keeps the original once, notices outside changes, and restores', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'irlive-'))
  const folder = join(dir, 'porsche992cup')
  const w = new LivePaintWriter()
  // First write into a car folder that doesn't exist yet: nothing to back up.
  let r = await w.write(folder, [{ name: 'car_1.tga', data: new Uint8Array([1, 2, 3]) }])
  assert.deepEqual(r, { written: ['car_1.tga'], backups: [] })
  assert.deepEqual([...readFileSync(join(folder, 'car_1.tga'))], [1, 2, 3])

  // A Trading Paints spec map that was already there is kept before it is replaced.
  writeFileSync(join(folder, 'car_spec_1.tga'), 'tp')
  r = await w.write(folder, [
    { name: 'car_1.tga', data: new Uint8Array([4]) },
    { name: 'car_spec_1.tga', data: new Uint8Array([5]) }
  ])
  assert.deepEqual(r, { written: ['car_1.tga', 'car_spec_1.tga'], backups: ['car_spec_1.tga'] })
  assert.equal(readFileSync(join(folder, BACKUP_FOLDER, 'car_spec_1.tga'), 'utf8'), 'tp')
  assert.deepEqual([...readFileSync(join(folder, 'car_spec_1.tga'))], [5])
  assert.deepEqual(readdirSync(folder).sort(), [BACKUP_FOLDER, 'car_1.tga', 'car_spec_1.tga'].sort())

  // Nothing changed since the app wrote them.
  assert.deepEqual(await w.changedSince(folder, ['car_1.tga', 'car_spec_1.tga', 'car_num_1.tga']), [])
  // Trading Paints puts its paint back: noticed, and the original backup is not overwritten.
  writeFileSync(join(folder, 'car_spec_1.tga'), 'tp again')
  assert.deepEqual(await w.changedSince(folder, ['car_1.tga', 'car_spec_1.tga']), ['car_spec_1.tga'])
  r = await w.write(folder, [{ name: 'car_spec_1.tga', data: new Uint8Array([6]) }])
  assert.deepEqual(r.backups, [])
  assert.equal(readFileSync(join(folder, BACKUP_FOLDER, 'car_spec_1.tga'), 'utf8'), 'tp')
  assert.deepEqual(await w.changedSince(folder, ['car_spec_1.tga']), [])

  // A new writer (the next run of the app) still keeps the first original.
  writeFileSync(join(folder, 'car_spec_1.tga'), 'export')
  await new LivePaintWriter().write(folder, [{ name: 'car_spec_1.tga', data: new Uint8Array([7]) }])
  assert.equal(readFileSync(join(folder, BACKUP_FOLDER, 'car_spec_1.tga'), 'utf8'), 'tp')

  // Restore puts the original back, removes the backup, and a file with no backup is left alone.
  r = await w.restore(folder, ['car_1.tga', 'car_spec_1.tga'])
  assert.deepEqual(r.written, ['car_spec_1.tga'])
  assert.equal(readFileSync(join(folder, 'car_spec_1.tga'), 'utf8'), 'tp')
  assert.deepEqual([...readFileSync(join(folder, 'car_1.tga'))], [4])
  assert.ok(!existsSync(join(folder, BACKUP_FOLDER, 'car_spec_1.tga')))
  assert.deepEqual(await w.changedSince(folder, ['car_spec_1.tga']), [])

  // A removed file counts as changed.
  rmSync(join(folder, 'car_1.tga'))
  assert.deepEqual(await w.changedSince(folder, ['car_1.tga']), ['car_1.tga'])

  // Bad names are refused before anything is written.
  r = await w.write(folder, [{ name: '../evil.tga', data: new Uint8Array([0]) }])
  assert.ok(r.error)
  assert.ok(!existsSync(join(dir, 'evil.tga')))
  assert.ok((await w.restore(folder, ['../evil.tga'])).error)
})

test('Trading Paints is spotted in a tasklist listing', () => {
  const list = '"explorer.exe","1","Console","1","90,000 K"\r\n"Trading Paints.exe","4242","Console","1","50,000 K"\r\n'
  assert.ok(listsTradingPaints(list))
  assert.ok(listsTradingPaints('"TradingPaints.exe","1","Console","1","1 K"'))
  assert.ok(!listsTradingPaints('"iRacingSim64DX11.exe","1","Console","1","1 K"'))
})

test('the paint is a 24-bit uncompressed TGA iRacing can read', () => {
  const w = 4
  const data = new Uint8ClampedArray(w * w * 4)
  for (let i = 0; i < w * w; i++) data.set([i * 10, 255 - i, 7, 255], i * 4)
  const bytes = writeTga({ width: w, height: w, data }, { bits: 24 })
  assert.equal(bytes[2], 2) // uncompressed true color
  assert.equal(bytes[16], 24)
  assert.equal(bytes.length, 18 + w * w * 3 + 26)
  const back = readTga(bytes)
  assert.deepEqual([...back.data], [...data])
})

function fakeTimers() {
  let next: { fn: () => void } | null = null
  return {
    timers: { set: (fn: () => void) => (next = { fn }), clear: () => (next = null) },
    fire: () => {
      const n = next
      next = null
      n?.fn()
    },
    get pending() {
      return next !== null
    }
  }
}

test('the scheduler writes once after changes settle, and not twice for the same state', async () => {
  const t = fakeTimers()
  let state = 1
  const writes: number[] = []
  const s = new LiveScheduler(async () => void writes.push(state), () => String(state), 1000, t.timers)
  s.poke()
  s.poke()
  s.poke()
  t.fire()
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(writes, [1])
  s.poke()
  t.fire()
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(writes, [1])
  state = 2
  await s.flush()
  assert.deepEqual(writes, [1, 2])
  await s.flush(true)
  assert.deepEqual(writes, [1, 2, 2])
})

test('a change during a write is written after it, never at the same time', async () => {
  let state = 1
  let running = 0
  let most = 0
  const writes: number[] = []
  let release: () => void = () => {}
  const s = new LiveScheduler(
    async () => {
      running++
      most = Math.max(most, running)
      writes.push(state)
      if (writes.length === 1) await new Promise<void>((r) => (release = r))
      running--
    },
    () => String(state),
    0,
    fakeTimers().timers
  )
  const first = s.flush()
  state = 2
  await s.flush()
  assert.equal(s.busy, true)
  release()
  await first
  assert.deepEqual(writes, [1, 2])
  assert.equal(most, 1)
})

test('restore still finds a backup kept under the app\'s old name', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'live-legacy-'))
  const { mkdirSync } = await import('node:fs')
  mkdirSync(join(folder, 'Apex Livery Studio backup'))
  writeFileSync(join(folder, 'Apex Livery Studio backup', 'car_1.tga'), 'tp')
  writeFileSync(join(folder, 'car_1.tga'), 'tp')
  const w = new LivePaintWriter()
  let r = await w.write(folder, [{ name: 'car_1.tga', data: Buffer.from('mine') }])
  assert.deepEqual(r.backups, [])
  assert.ok(!existsSync(join(folder, BACKUP_FOLDER)))
  r = await w.restore(folder, ['car_1.tga'])
  assert.deepEqual(r.written, ['car_1.tga'])
  assert.equal(readFileSync(join(folder, 'car_1.tga'), 'utf8'), 'tp')
  rmSync(folder, { recursive: true, force: true })
})
