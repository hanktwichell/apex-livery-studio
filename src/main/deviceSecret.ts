/**
 * This computer's signing secret, shared by the signed files in userData (license.json and the
 * test build clock). Random, kept encrypted by the system keychain (safeStorage) in
 * userData/license-secret, so a signed file copied to another computer or edited by hand does
 * not verify.
 */
import { safeStorage } from 'electron'
import { randomBytes, createHash } from 'crypto'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { hostname, userInfo } from 'os'
import { join } from 'path'

const cache = new Map<string, Buffer>()

export function loadDeviceSecret(userData: string): Buffer {
  const hit = cache.get(userData)
  if (hit) return hit
  const s = readOrMake(userData)
  cache.set(userData, s)
  return s
}

function readOrMake(userData: string): Buffer {
  const file = join(userData, 'license-secret')
  const fallback = (): Buffer =>
    // No keychain (some Linux setups): a secret tied to this computer and user account.
    createHash('sha256').update(`liveryhaus|${hostname()}|${userInfo().username}|${userData}`).digest()
  if (!safeStorage.isEncryptionAvailable()) return fallback()
  try {
    if (existsSync(file)) return Buffer.from(safeStorage.decryptString(readFileSync(file)), 'base64')
  } catch {
    // Made on another computer or user account: start over (files signed with it won't verify).
  }
  const s = randomBytes(32)
  writeFileSync(file, safeStorage.encryptString(s.toString('base64')))
  return s
}
