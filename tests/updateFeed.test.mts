import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelFile, compareVersions, feedTag, feedUrl, isNewer, parseFeed, updateMode } from '../src/main/updateFeed.ts'

test('each release stage reads its own feed', () => {
  assert.equal(feedTag('alpha'), 'update-feed-alpha')
  assert.equal(feedTag('beta'), 'update-feed-beta')
  assert.equal(feedTag(''), 'update-feed-stable')
  assert.equal(feedUrl('alpha'), 'https://github.com/hanktwichell/apex-livery-studio/releases/download/update-feed-alpha/')
})

test('only the Windows installer build installs updates itself', () => {
  assert.equal(updateMode({ platform: 'win32', packaged: true }), 'install')
  assert.equal(updateMode({ platform: 'win32', packaged: true, portableDir: 'C:\\Downloads' }), 'prompt')
  assert.equal(updateMode({ platform: 'darwin', packaged: true }), 'prompt')
  assert.equal(updateMode({ platform: 'linux', packaged: true }), 'prompt')
  assert.equal(updateMode({ platform: 'win32', packaged: false }), 'off')
})

test('each platform reads the feed file electron-builder writes for it', () => {
  assert.equal(channelFile('win32'), 'latest.yml')
  assert.equal(channelFile('darwin'), 'latest-mac.yml')
  assert.equal(channelFile('linux'), 'latest-linux.yml')
})

test('reads version and release page from a latest.yml', () => {
  const yml = [
    'version: 0.1.130',
    'files:',
    '  - url: Apex-Livery-Studio-0.1.130-win-x64.exe',
    '    sha512: abc==',
    '    size: 1234',
    'path: Apex-Livery-Studio-0.1.130-win-x64.exe',
    "releaseDate: '2026-12-18T09:00:00.000Z'",
    'releaseName: alpha 130',
    'releasePage: https://github.com/hanktwichell/apex-livery-studio/releases/tag/alpha-130'
  ].join('\n')
  assert.deepEqual(parseFeed(yml), {
    version: '0.1.130',
    releaseName: 'alpha 130',
    releasePage: 'https://github.com/hanktwichell/apex-livery-studio/releases/tag/alpha-130'
  })
  assert.equal(parseFeed("version: '0.2.0'\r\n")?.version, '0.2.0')
  assert.equal(parseFeed('version: 0.2.0\nreleasePage: https://example.com/x')?.releasePage, null)
  assert.equal(parseFeed('nothing here'), null)
  assert.equal(parseFeed('<html>Not Found</html>'), null)
})

test('version order', () => {
  assert.ok(isNewer('0.1.130', '0.1.0'))
  assert.ok(isNewer('0.1.130', '0.1.99'))
  assert.ok(!isNewer('0.1.99', '0.1.130'))
  assert.ok(!isNewer('0.1.130', '0.1.130'))
  assert.ok(isNewer('1.0.0', '0.9.999'))
  assert.equal(compareVersions('1.0.0-rc', '1.0.0'), -1)
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0)
})
