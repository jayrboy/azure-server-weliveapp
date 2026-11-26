import 'dotenv/config'
import { createHmac, timingSafeEqual } from 'node:crypto'
import express from 'express'
import axios from 'axios'
import Order from '../Models/Order.js'
import Customer from '../Models/Customer.js'
import { auth } from '../middleware/auth.js'
import { requireAdmin } from '../middleware/admin.js'
import { FACEBOOK_GRAPH_API } from './fb.js'
import { getFacebookRuntimeSettings } from './facebook-settings.js'

const router = express.Router()
const orderBaseUrl = 'https://weliveapp.netlify.app/order'

router.get('/', (_req, res) => {
  res.status(200).send('Messenger webhook')
})

router.get('/chatbot', async (req, res) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query
  if (mode !== 'subscribe' || typeof token !== 'string' || typeof challenge !== 'string') {
    return res.sendStatus(403)
  }
  try {
    const { webhookVerifyToken } = await getFacebookRuntimeSettings()
    if (!webhookVerifyToken || token !== webhookVerifyToken) return res.sendStatus(403)
    return res.type('text').send(challenge)
  } catch {
    return res.sendStatus(503)
  }
})

function isSignedByFacebook(req) {
  const appSecret = process.env.APP_SECRET
  const signature = req.get('X-Hub-Signature-256')
  if (!appSecret || !req.facebookWebhookBody || !/^sha256=[a-f0-9]{64}$/i.test(signature ?? '')) {
    return false
  }
  const expected = createHmac('sha256', appSecret).update(req.facebookWebhookBody).digest()
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))
}

router.post('/chatbot', async (req, res) => {
  if (!isSignedByFacebook(req)) return res.sendStatus(403)
  if (req.body.object !== 'page' || !Array.isArray(req.body.entry)) return res.sendStatus(404)

  let settings
  try {
    settings = await getFacebookRuntimeSettings()
  } catch {
    return res.sendStatus(503)
  }

  res.status(200).send('EVENT_RECEIVED')
  if (!settings.botEnabled || !settings.pageAccessToken) return

  for (const entry of req.body.entry) {
    const pageId = entry?.id
    if (typeof pageId !== 'string' || !/^\d+$/.test(pageId) || (settings.pageId && pageId !== settings.pageId)) continue
    if (!Array.isArray(entry.messaging)) continue
    for (const event of entry.messaging) {
      const psid = event?.sender?.id
      if (event?.message?.is_echo || typeof psid !== 'string' || !/^\d+$/.test(psid) || psid === pageId) continue
      if (event.recipient?.id !== pageId) continue

      const task = event.message
        ? handleMessage(settings, pageId, psid, event.message)
        : handlePostBack(settings, pageId, psid, event.postback)
      void task.catch(() => console.warn('Unable to process a Messenger event.'))
    }
  }
})

router.post('/chatbot/live', auth, requireAdmin, async (req, res) => {
  const { orderID } = req.body
  if (typeof orderID !== 'string' || !/^[a-f0-9]{24}$/i.test(orderID)) return res.sendStatus(400)
  const order = await Order.findById(orderID).select('-picture_payment').exec()
  if (!order) return res.sendStatus(404)
  const sent = await sendMessageInFacebookLive(order)
  return res.json({ sent })
})

export function facebookPageScope(field, pageId, includeLegacy) {
  return { [field]: { $in: [...(pageId ? [pageId] : []), ...(includeLegacy ? [null, ''] : [])] } }
}

export function usesLegacyFacebookPage(settings, pageId) {
  return Boolean(settings && (!settings.pageId || settings.legacyPageId === pageId))
}

function formatTemplate(template, name, orderUrl = '') {
  return template.replace(/\{\{(name|orderUrl)\}\}/g, (_placeholder, field) => field === 'name' ? name : orderUrl)
}

async function handleMessage(settings, pageId, sender_psid, received_message) {
  let response

  try {
    // ดึงชื่อผู้ใช้จาก PSID
    const userProfile = await getUserProfileName(settings.pageAccessToken, sender_psid)
    if (!userProfile?.name || userProfile.id !== sender_psid) return
    const legacy = usesLegacyFacebookPage(settings, pageId)
    const psidScope = { psidFb: { $in: [sender_psid, null, ''] } }

    let userData = {
      psidFb: userProfile.id || '',
      picture_profile: userProfile.picture || [],
      messengerPageId: pageId,
    }

    // ค้นหาลูกค้าที่มีอยู่แล้ว
    let existingCustomer = await Customer.findOne({
      nameFb: userProfile.name,
      ...facebookPageScope('messengerPageId', pageId, legacy),
      ...psidScope,
    }).exec()

    if (!existingCustomer) {
      let customer = {
        idFb: '', // คุณอาจจะต้องการเพิ่มการจัดการ ID ของลูกค้า
        nameFb: userProfile.name || '',
        name: '',
        email: '',
        picture_profile: userProfile.picture || '',
        psidFb: userProfile.id || '',
        messengerPageId: pageId,
      }
      await Customer.create(customer)
    } else {
      existingCustomer = await Customer.findByIdAndUpdate(
        existingCustomer._id,
        userData
      )
    }

    // ค้นหาออเดอร์ของผู้ใช้ใน MongoDB
    const order = await Order.findOneAndUpdate(
      {
        nameFb: userProfile.name,
        isPayment: false,
        isDelete: { $ne: true },
        ...facebookPageScope('facebookPageId', pageId, legacy),
        ...facebookPageScope('messengerPageId', pageId, true),
        ...psidScope,
      },
      { ...userData, facebookPageId: pageId },
      { sort: { createdAt: -1 }, returnDocument: 'after' } // เรียงลำดับตาม createdAt และคืนค่าเอกสารใหม่
    )
      .select('-picture_payment')
      .exec()

    // กรณีที่ผู้ใช้ส่งข้อความปกติ
    if (received_message.text) {
      if (order) {
        response = {
          text: formatTemplate(settings.welcomeMessage, userProfile.name, `${orderBaseUrl}/${order._id}`),
        }
      } else {
        response = {
          text: formatTemplate(settings.noOrderMessage, userProfile.name),
        }
      }
    }
    // กรณีที่ผู้ใช้ส่งรูปภาพ
    else if (received_message.attachments) {
      // Get the URL of the message attachment
      const attachment_url = received_message.attachments[0]?.payload?.url

      if (order) {
        // Respond with a generic template showing the order URL and asking for confirmation
        response = {
          attachment: {
            type: 'template',
            payload: {
              template_type: 'generic',
              elements: [
                {
                  title: `คุณ ${userProfile.name} มีคำสั่งซื้อ`,
                  subtitle: settings.attachmentOrderMessage,
                  ...(attachment_url ? { image_url: attachment_url } : {}),
                  buttons: [
                    {
                      type: 'web_url',
                      url: `${orderBaseUrl}/${order._id}`,
                      title: 'ยืนยันออเดอร์',
                    },
                    {
                      type: 'postback',
                      title: 'ใช่! นี่คือสินค้าที่ต้องการ',
                      payload: 'yes',
                    },
                    {
                      type: 'postback',
                      title: 'ไม่! สินค้านี้ไม่ถูกต้อง',
                      payload: 'no',
                    },
                  ],
                },
              ],
            },
          },
        }
      } else {
        response = {
          text: formatTemplate(settings.noOrderMessage, userProfile.name),
        }
      }
    }
  } catch {
    console.warn('Unable to look up the Messenger customer or order.')
    response = {
      text: 'ขออภัย เกิดข้อผิดพลาดในการดึงข้อมูลคำสั่งซื้อของคุณ กรุณาลองใหม่อีกครั้ง',
    }
  }

  // ส่งข้อความ response กลับไปยังผู้ใช้
  if (response) await sendMessengerMessage(settings, pageId, sender_psid, response)
}

// Handle "messaging_postback" Events
async function handlePostBack(settings, pageId, sender_psid, received_postback) {
  const payload = received_postback?.payload
  if (payload !== 'yes' && payload !== 'no') return

  const text = payload === 'yes' ? settings.confirmedReply : settings.cancelledReply
  await sendMessengerMessage(settings, pageId, sender_psid, { text })
}

function sendMessengerMessage(settings, pageId, psid, message) {
  return axios.post(
    `${FACEBOOK_GRAPH_API}/${pageId || 'me'}/messages`,
    { recipient: { id: psid }, message },
    { headers: { Authorization: `Bearer ${settings.pageAccessToken}` }, timeout: 6000 }
  )
}

async function getUserProfileName(accessToken, psid) {
  const { data } = await axios.get(
    `${FACEBOOK_GRAPH_API}/${psid}`,
    { params: { fields: 'id,name,picture' }, headers: { Authorization: `Bearer ${accessToken}` }, timeout: 6000 }
  )
  return data
}

async function sendOrderMessage(order, buildMessage) {
  if (!order || typeof order.psidFb !== 'string' || !/^\d+$/.test(order.psidFb)) return false
  try {
    const settings = await getFacebookRuntimeSettings()
    if (!settings.botEnabled || !settings.pageAccessToken) return false

    if (settings.pageId) {
      const legacy = usesLegacyFacebookPage(settings, settings.pageId)
      if ((order.facebookPageId || !legacy) && order.facebookPageId !== settings.pageId) return false
      if ((order.messengerPageId || !legacy) && order.messengerPageId !== settings.pageId) return false
    }

    const message = buildMessage(settings)
    if (!message) return false
    await sendMessengerMessage(settings, settings.pageId, order.psidFb, message)
    return true
  } catch {
    console.warn('Unable to deliver the order notification through Messenger.')
    return false
  }
}

const messengerImage = 'https://weliveapp.netlify.app/assets/logo-lw_6-qUb.png'

function orderLinkMessage(order, title, subtitle) {
  return {
    attachment: {
      type: 'template',
      payload: {
        template_type: 'generic',
        elements: [{
          title,
          subtitle,
          image_url: messengerImage,
          buttons: [{
            type: 'web_url',
            url: `${orderBaseUrl}/${order._id}`,
            title: 'ดูรายละเอียดคำสั่งซื้อ',
          }],
        }],
      },
    },
  }
}

export function sendExpressMessage(order) {
  return sendOrderMessage(order, ({ shippingMessage }) =>
    orderLinkMessage(order, 'สินค้าได้ถูกจัดส่งแล้ว', shippingMessage)
  )
}

export function sendMessageInFacebookLive(order) {
  return sendOrderMessage(order, ({ liveOrderMessage }) => {
    const { orders } = order
    if (!orders?.length) return null

    const shippingCost = 50
    const totalPrice = orders.reduce(
      (total, item) => total + item.price * item.quantity,
      0
    )
    const lastItem = orders.at(-1)
    const formattedPrice = (lastItem.price * lastItem.quantity).toLocaleString()
    const formattedShippingCost = shippingCost.toLocaleString()
    const formattedTotalPrice = (totalPrice + shippingCost).toLocaleString()
    const header = `ออเดอร์จาก Live สด\n${liveOrderMessage}\n[`
    const summary = ` x${lastItem.quantity}] = ${formattedPrice} บาท\nค่าจัดส่ง: ${formattedShippingCost} บาท\nยอดรวม: ${formattedTotalPrice} บาท`
    // The Messenger button template allows up to 640 characters.
    const nameLimit = Math.max(0, 640 - header.length - summary.length)
    const name = String(lastItem.name ?? '').slice(0, nameLimit).replace(/[\uD800-\uDBFF]$/, '')

    return {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: `${header}${name}${summary}`,
          buttons: [{
            type: 'web_url',
            url: `${orderBaseUrl}/${order._id}`,
            title: 'ยืนยันออเดอร์',
          }],
        },
      },
    }
  })
}

export function ccOrderByComment(order) {
  return sendOrderMessage(order, ({ cancelledOrderMessage }) =>
    orderLinkMessage(order, 'คุณได้ยกเลิกออเดอร์แล้ว', cancelledOrderMessage)
  )
}

export default router
