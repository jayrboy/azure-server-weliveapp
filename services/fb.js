import 'dotenv/config'

const APP_ID = process.env.APP_ID
const APP_SECRET = process.env.APP_SECRET

export const FACEBOOK_GRAPH_API = 'https://graph.facebook.com/v27.0'

export class FacebookLoginError extends Error {
  constructor(status, message, metaCode) {
    super(message)
    this.status = status
    this.metaCode = Number.isInteger(metaCode) ? metaCode : undefined
  }
}

const invalidTokenMessage = 'Facebook access token is invalid or expired. Sign in again.'
const unavailableMessage = 'Facebook sign-in is temporarily unavailable. Try again.'

async function requestFacebookLogin(path, { params, accessToken } = {}) {
  const url = new URL(`${FACEBOOK_GRAPH_API}/${path}`)
  url.search = new URLSearchParams(params)

  let response
  let data
  try {
    response = await fetch(url, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    })
    data = await response.json()
  } catch {
    throw new FacebookLoginError(502, unavailableMessage)
  }

  if (!response.ok || !data || data.error) {
    const code = data?.error?.code
    if ([100, 102, 190].includes(code)) {
      throw new FacebookLoginError(401, invalidTokenMessage, code)
    }
    throw new FacebookLoginError(502, unavailableMessage, code)
  }
  return data
}

export async function getFacebookLogin(accessToken) {
  if (!APP_ID || !APP_SECRET) {
    throw new FacebookLoginError(503, 'Facebook sign-in is not configured.')
  }

  let userAccessToken
  try {
    const exchange = await requestFacebookLogin('oauth/access_token', {
      params: {
        grant_type: 'fb_exchange_token',
        client_id: APP_ID,
        client_secret: APP_SECRET,
        fb_exchange_token: accessToken,
      },
    })
    if (typeof exchange.access_token === 'string' && exchange.access_token.trim()) {
      userAccessToken = exchange.access_token
    }
  } catch (error) {
    console.warn('Facebook token exchange failed', { code: error.metaCode })
  }

  // /app identifies the issuing app of the supplied token. /me/permissions is a User edge.
  const tokenToVerify = userAccessToken || accessToken
  const [app, profile, permissions] = await Promise.all([
    requestFacebookLogin('app', { accessToken: tokenToVerify, params: { fields: 'id' } }),
    requestFacebookLogin('me', {
      accessToken: tokenToVerify,
      params: { fields: 'id,name,email,picture' },
    }),
    requestFacebookLogin('me/permissions', { accessToken: tokenToVerify }),
  ])
  const scopes = Array.isArray(permissions.data)
    ? permissions.data.filter(({ status }) => status === 'granted').map(({ permission }) => permission)
    : []
  if (app.id !== APP_ID || typeof profile.id !== 'string' || !/^\d+$/.test(profile.id) || !scopes.includes('public_profile')) {
    throw new FacebookLoginError(401, invalidTokenMessage)
  }

  // Preserve the stored Page credentials when sign-in uses a verified short-lived token.
  if (!userAccessToken) return { profile, scopes, facebookCredentials: {} }

  const facebookCredentials = { userAccessToken }
  if (scopes.includes('pages_show_list')) {
    try {
      const pages = await requestFacebookLogin('me/accounts', { accessToken: userAccessToken })
      if (Array.isArray(pages.data)) facebookCredentials.pages = pages.data
    } catch (error) {
      console.warn('Facebook Page list request failed', { code: error.metaCode })
    }
  } else {
    facebookCredentials.pages = []
  }
  return { profile, scopes, facebookCredentials }
}

//? https://developers.facebook.com/docs/facebook-login/guides/access-tokens (token การเข้าถึง Pages)
//TODO: (3)
export const postPageOnToken = async (pageId, message, userAccessToken) => {
  try {
    const url = `${FACEBOOK_GRAPH_API}/${pageId}/feed?message=${encodeURIComponent(
      message
    )}&access_token=${userAccessToken}`

    const response = await fetch(url, { method: 'POST' })
    const data = await response.json()

    if (response.ok) {
      console.log('โพสต์สำเร็จ:', data)
      return data.id
    } else {
      console.error('เกิดข้อผิดพลาด:', data.error)
      throw data.error
    }
  } catch (error) {
    console.error('ข้อผิดพลาดจากการโพสต์:', error)
  }
}

//? https://developers.facebook.com/docs/live-video-api/ (API วิดีโอถ่ายทอดสด)
// ฟังก์ชัน เปิด Live Video โดยที่ /me คือ ID สำหรับ User หรือ Page
export const openLiveVideo = async (me, title, description, accessToken) => {
  try {
    const response = await fetch(
      `${FACEBOOK_GRAPH_API}/${me}/live_videos?status=LIVE_NOW&title=${title}&description=${description}&access_token=${accessToken}`,
      {
        method: 'POST',
      }
    )

    const data = await response.json()

    if (response.ok) {
      return data
    } else {
      throw data.error
    }
  } catch (error) {
    throw error
  }
}

export const getLiveVideos = async (useAccessToken) => {
  try {
    const response = await fetch(
      `${FACEBOOK_GRAPH_API}/me/live_videos?access_token=${useAccessToken}`
    )

    const data = await response.json()

    if (response.ok) {
      return data
    } else {
      throw data.error
    }
  } catch (error) {
    throw error
  }
}
