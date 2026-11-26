import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import FacebookSettings from '../Models/FacebookSettings.js'
import { FACEBOOK_GRAPH_API } from './fb.js'

const settingsId = 'facebook'
const templates = {
  welcomeMessage: {
    label: 'The welcome message',
    maxLength: 2000,
    defaultValue: 'สวัสดีคุณ {{name}} คุณมีคำสั่งซื้อ. หากต้องการรายละเอียดเพิ่มเติมกรุณาเข้าลิงก์: {{orderUrl}}',
  },
  noOrderMessage: {
    label: 'The no-order message',
    maxLength: 2000,
    defaultValue: 'ไม่พบคำสั่งซื้อสำหรับคุณ {{name}} รอติดตามการถ่ายทอดสดขายสินค้าและสั่งสินค้าอีกครั้ง',
  },
  shippingMessage: {
    label: 'The shipping message',
    maxLength: 80,
    defaultValue: 'คลิกลิงก์เพื่อตรวจสอบและติดตามเลขพัสดุ',
  },
  liveOrderMessage: {
    label: 'The live order message',
    maxLength: 320,
    defaultValue: 'ยืนยันการสั่งซื้อของคุณด้านล่าง!',
  },
  cancelledOrderMessage: {
    label: 'The cancelled order message',
    maxLength: 80,
    defaultValue: 'คุณสามารถคอมเมนต์สั่งซื้อสินค้าใหม่อีกครั้งในไลฟ์สดได้',
  },
  confirmedReply: {
    label: 'The order confirmation reply',
    maxLength: 2000,
    defaultValue: 'คำสั่งซื้อของคุณได้รับการยืนยันแล้ว เราจะดำเนินการโดยเร็วที่สุด',
  },
  cancelledReply: {
    label: 'The order cancellation reply',
    maxLength: 2000,
    defaultValue: 'คำสั่งซื้อของคุณถูกยกเลิกแล้ว แจ้งให้เราทราบหากคุณต้องการความช่วยเหลือใด ๆ',
  },
  attachmentOrderMessage: {
    label: 'The attachment order message',
    maxLength: 80,
    defaultValue: 'คลิกลิงก์เพื่อตรวจสอบคำสั่งซื้อเพิ่มเติม',
  },
}

export class FacebookSettingsError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function isPageId(value) {
  return typeof value === 'string' && /^\d{1,30}$/.test(value)
}

function getEnvironmentConnection() {
  const configuredPageId = process.env.FACEBOOK_PAGE_ID?.trim()
  const pageId = isPageId(configuredPageId) ? configuredPageId : ''
  const pageAccessToken = process.env.PAGE_ACCESS_TOKEN?.trim() || ''
  const webhookVerifyToken = process.env.WEBHOOKS_VERIFY_TOKEN?.trim() || ''

  return {
    source: pageId || pageAccessToken || webhookVerifyToken ? 'environment' : 'default',
    pageId,
    pageName: pageId ? process.env.FACEBOOK_PAGE_NAME?.trim() || '' : '',
    pageAccessToken,
    webhookVerifyToken,
    legacyPageId: pageId,
  }
}

function getSavedSettings() {
  return FacebookSettings.findById(settingsId).lean().exec()
}

function getEncryptionKey() {
  const encodedKey = process.env.FACEBOOK_SETTINGS_ENCRYPTION_KEY?.trim() || ''
  const key = Buffer.from(encodedKey, 'base64')
  if (key.length !== 32 || key.toString('base64') !== encodedKey) {
    throw new FacebookSettingsError(503, 'Facebook settings encryption is not configured.')
  }
  return key
}

function encrypt(token, field, key) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(field))
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64')).join('.')
}

function decrypt(value, field, key) {
  if (!value) return ''

  try {
    const [iv, tag, ciphertext] = value.split('.').map((part) => Buffer.from(part, 'base64'))
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
    decipher.setAAD(Buffer.from(field))
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    throw new FacebookSettingsError(503, 'Saved Facebook credentials are unavailable.')
  }
}

function managedPages(pages) {
  const byId = new Map()
  for (const page of Array.isArray(pages) ? pages : []) {
    if (isPageId(page?.id) && typeof page.name === 'string' && page.name.trim()) {
      byId.set(page.id, page)
    }
  }
  return byId
}

function getChatbotPreferences(settings) {
  return {
    botEnabled: settings?.botEnabled ?? true,
    ...Object.fromEntries(Object.entries(templates).map(([field, { defaultValue }]) => [
      field,
      settings?.[field] ?? defaultValue,
    ])),
  }
}

function publicSettings(settings, pages) {
  const connection = settings?.encryptedPageAccessToken ? settings : getEnvironmentConnection()
  return {
    revision: settings?.revision ?? null,
    source: connection.source ?? 'database',
    pageId: connection.pageId,
    pageName: connection.pageName || pages.get(connection.pageId)?.name || '',
    hasPageAccessToken: Boolean(connection.encryptedPageAccessToken ?? connection.pageAccessToken),
    hasWebhookVerifyToken: Boolean(connection.encryptedWebhookVerifyToken ?? connection.webhookVerifyToken),
    ...getChatbotPreferences(settings),
    availablePages: Array.from(pages.values(), ({ id, name }) => ({ id, name })),
  }
}

export async function getAdminFacebookSettings(pages) {
  return publicSettings(await getSavedSettings(), managedPages(pages))
}

export async function getFacebookRuntimeSettings() {
  const saved = await getSavedSettings()
  const chatbot = getChatbotPreferences(saved)

  if (!saved?.encryptedPageAccessToken) {
    const { pageId, pageAccessToken, webhookVerifyToken, legacyPageId } = getEnvironmentConnection()
    return { pageId, pageAccessToken, webhookVerifyToken, legacyPageId, ...chatbot }
  }

  const key = getEncryptionKey()
  return {
    pageId: saved.pageId,
    pageAccessToken: decrypt(saved.encryptedPageAccessToken, 'pageAccessToken', key),
    webhookVerifyToken: decrypt(saved.encryptedWebhookVerifyToken, 'webhookVerifyToken', key),
    legacyPageId: saved.legacyPageId || '',
    ...chatbot,
  }
}

function readTemplate(value, { label, maxLength }) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw new FacebookSettingsError(400, `${label} must contain 1 to ${maxLength} characters.`)
  }
  return value.trim()
}

function readOptionalToken(value, label) {
  if (value === undefined) return ''
  if (typeof value !== 'string' || value.length > 4096 || /[\x00-\x1f\x7f]/.test(value.trim())) {
    throw new FacebookSettingsError(400, `${label} is invalid.`)
  }
  return value.trim()
}

function readRevision(body) {
  const revision = body?.revision
  if (revision !== null && (!Number.isSafeInteger(revision) || revision < 1)) {
    throw new FacebookSettingsError(400, 'A valid settings revision is required.')
  }
  return revision
}

function readConnectionInput(body) {
  const pageId = body?.pageId
  if (!isPageId(pageId)) throw new FacebookSettingsError(400, 'A valid Facebook Page ID is required.')
  return {
    pageId,
    pageAccessToken: readOptionalToken(body.pageAccessToken, 'The Page access token'),
    webhookVerifyToken: readOptionalToken(body.webhookVerifyToken, 'The webhook verify token'),
  }
}

function readChatbotPreferences(body) {
  const fields = {}
  if (Object.hasOwn(body, 'botEnabled')) {
    if (typeof body.botEnabled !== 'boolean') {
      throw new FacebookSettingsError(400, 'The chatbot enabled setting must be true or false.')
    }
    fields.botEnabled = body.botEnabled
  }
  for (const [name, template] of Object.entries(templates)) {
    if (Object.hasOwn(body, name)) fields[name] = readTemplate(body[name], template)
  }
  return fields
}

async function verifyPageToken(token) {
  let response
  let page
  try {
    response = await fetch(`${FACEBOOK_GRAPH_API}/me?fields=id,name,category`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    })
    page = await response.json()
  } catch {
    throw new FacebookSettingsError(502, 'Facebook could not verify the Page access token.')
  }

  if ([400, 401, 403].includes(response.status) || [100, 102, 190].includes(page?.error?.code)) {
    throw new FacebookSettingsError(400, 'The Facebook Page access token is invalid or expired.')
  }
  if (!response.ok || page?.error) {
    throw new FacebookSettingsError(502, 'Facebook could not verify the Page access token.')
  }
  if (!isPageId(page?.id) || typeof page.name !== 'string' || !page.name.trim() ||
      typeof page.category !== 'string' || !page.category.trim()) {
    throw new FacebookSettingsError(400, 'A Facebook Page access token is required.')
  }
  return { id: page.id, name: page.name.trim() }
}

async function resolveLegacyPageId(environment, verifiedToken, verifiedPageId) {
  if (environment.pageAccessToken && environment.pageAccessToken === verifiedToken) return verifiedPageId
  if (environment.legacyPageId) return environment.legacyPageId
  if (!environment.pageAccessToken) return ''

  try {
    return (await verifyPageToken(environment.pageAccessToken)).id
  } catch (error) {
    if (error instanceof FacebookSettingsError) return ''
    throw error
  }
}

function staleRevision() {
  return new FacebookSettingsError(409, 'Facebook settings changed. Reload them and try again.')
}

async function getCurrentRevision(revision) {
  const current = await getSavedSettings()
  if (revision !== (current?.revision ?? null)) throw staleRevision()
  return current
}

async function saveSettings(current, fields) {
  if (current) {
    const saved = await FacebookSettings.findOneAndUpdate(
      { _id: settingsId, revision: current.revision },
      { $set: { ...fields, revision: current.revision + 1 } },
      { returnDocument: 'after', runValidators: true }
    ).lean().exec()
    if (!saved) throw staleRevision()
    return saved
  }

  try {
    return await FacebookSettings.create({ _id: settingsId, revision: 1, ...fields })
  } catch (error) {
    if (error.code === 11000) throw staleRevision()
    throw error
  }
}

export async function saveAdminChatbotSettings(body, accountPages) {
  const revision = readRevision(body)
  const preferences = readChatbotPreferences(body)
  if (Object.keys(preferences).length === 0) {
    throw new FacebookSettingsError(400, 'At least one chatbot setting is required.')
  }

  const current = await getCurrentRevision(revision)
  const saved = await saveSettings(current, preferences)
  return publicSettings(saved, managedPages(accountPages))
}

export async function saveAdminFacebookSettings(body, accountPages) {
  const revision = readRevision(body)
  const input = readConnectionInput(body)
  const preferences = readChatbotPreferences(body)
  const current = await getCurrentRevision(revision)

  const key = getEncryptionKey()
  const connection = current?.encryptedPageAccessToken ? current : null
  const environment = connection ? null : getEnvironmentConnection()
  const pages = managedPages(accountPages)
  let pageName = connection?.pageName
  let encryptedPageAccessToken = connection?.encryptedPageAccessToken
  let selectedToken = ''

  if (!connection || input.pageId !== connection.pageId || input.pageAccessToken) {
    const matchingLegacyToken = environment?.pageId === input.pageId ? environment.pageAccessToken : ''
    const unidentifiedLegacyToken = environment?.pageId ? '' : environment?.pageAccessToken
    selectedToken = input.pageAccessToken || matchingLegacyToken || pages.get(input.pageId)?.access_token || unidentifiedLegacyToken
    if (typeof selectedToken !== 'string' || !selectedToken.trim()) {
      throw new FacebookSettingsError(400, 'Enter an access token for the selected Facebook Page.')
    }
    selectedToken = selectedToken.trim()
    const page = await verifyPageToken(selectedToken)
    if (page.id !== input.pageId) {
      throw new FacebookSettingsError(400, 'The access token belongs to a different Facebook Page.')
    }
    pageName = page.name
    encryptedPageAccessToken = encrypt(selectedToken, 'pageAccessToken', key)
  }

  const verifyToken = input.webhookVerifyToken || environment?.webhookVerifyToken
  const saved = await saveSettings(current, {
    ...preferences,
    pageId: input.pageId,
    pageName,
    encryptedPageAccessToken,
    encryptedWebhookVerifyToken: verifyToken
      ? encrypt(verifyToken, 'webhookVerifyToken', key)
      : connection?.encryptedWebhookVerifyToken,
    legacyPageId: connection
      ? connection.legacyPageId
      : await resolveLegacyPageId(environment, selectedToken, input.pageId),
  })

  return publicSettings(saved, pages)
}
