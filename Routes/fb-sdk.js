import express from 'express'
import jwt from 'jsonwebtoken'

import { FacebookLoginError, getFacebookLogin, postPageOnToken, openLiveVideo } from '../services/fb.js'

import User from '../Models/User.js'
import LiveVideo from '../Models/LiveVideo.js'

// http://localhost:8000/api/fb-sdk
//

const router = express.Router()

/**
 * @swagger
 * /api/fb-sdk:
 *   post:
 *     tags: [Facebook SDK]
 *     summary: Handle Facebook login and fetch user data
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [accessToken]
 *             properties:
 *               accessToken:
 *                 type: string
 *                 description: User access token returned by Facebook Login
 *     responses:
 *       200:
 *         description: Successful operation
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 token:
 *                   type: string
 *                   description: JWT token
 *                 payload:
 *                   type: object
 *                   properties:
 *                     user:
 *                       type: object
 *                       description: User object
 *                     scopes:
 *                       type: array
 *                       items:
 *                         type: string
 *                       description: List of user scopes
 */
router.post('/fb-sdk', async (req, res) => {
  const accessToken = req.body?.accessToken ?? req.query.token
  if (typeof accessToken !== 'string' || !accessToken.trim()) {
    return res.status(400).json({ message: 'Facebook access token is required.' })
  }

  try {
    const { profile, scopes, facebookCredentials } = await getFacebookLogin(accessToken.trim())
    const user = await User.findOneAndUpdate(
      { username: profile.id },
      {
        $set: {
          username: profile.id,
          name: profile.name ?? '',
          picture: profile.picture ?? [],
          email: profile.email ?? '',
          ...facebookCredentials,
        },
      },
      { returnDocument: 'after', upsert: true }
    )

    const payload = {
      user: {
        _id: user._id,
        username: user.username,
        name: user.name || '',
        email: user.email || '',
        picture: user.picture || [],
        role: user.role || '',
        userAccessToken: user.userAccessToken || '',
        pages: user.pages || [],
      },
      scopes,
    }

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1d' })
    return res.json({ token, payload })
  } catch (error) {
    if (error instanceof FacebookLoginError) {
      return res.status(error.status).json({ message: error.message })
    }
    console.error('Unable to create the Facebook sign-in session.')
    return res.status(500).json({ message: 'Unable to complete Facebook sign-in.' })
  }
})

/**
 * @swagger
 * /api/fb-page-post:
 *   post:
 *     tags: [Facebook SDK]
 *     summary: โพสต์ข้อความไปยัง Facebook Page
 *     description: โพสต์ข้อความไปยัง Facebook Page โดยใช้ pageId, message และ accessToken
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               pageId:
 *                 type: string
 *                 description: Facebook Page ID
 *                 example: '123456789012345'
 *               message:
 *                 type: string
 *                 description: ข้อความที่ต้องการโพสต์
 *                 example: 'Hello, this is a test post!'
 *               accessToken:
 *                 type: string
 *                 description: Facebook access token
 *                 example: 'your-access-token'
 *     responses:
 *       200:
 *         description: Success
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id:
 *                   type: string
 *                   description: Facebook post ID
 *                   example: '349127668282384_122111581298360332'
 */
router.post('/fb-page-post', async (req, res) => {
  let { pageId, message, accessToken } = req.body

  const postId = await postPageOnToken(pageId, message, accessToken)

  res.status(200).json(postId) // "349127668282384_122111581298360332"
})

/**
 * @swagger
 * /api/fb-live-video:
 *   post:
 *     tags: [Facebook SDK]
 *     summary: Start a live video on Facebook
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               pageId:
 *                 type: string
 *                 description: The ID of the Facebook page
 *                 example: "123456789012345"
 *               title:
 *                 type: string
 *                 description: The title of the live video
 *                 example: "My Live Video"
 *               description:
 *                 type: string
 *                 description: The description of the live video
 *                 example: "This is a live video description."
 *               accessToken:
 *                 type: string
 *                 description: The access token for the Facebook page
 *                 example: "<meta-user-access-token>"
 *     responses:
 *       200:
 *         description: The response from the Facebook API
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id:
 *                   type: string
 *                   description: The ID of the live video
 *                   example: "349127668282384_122111581298360332"
 *       400:
 *         description: Bad Request - Permissions error
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: object
 *                   properties:
 *                     message:
 *                       type: string
 *                       example: "Permissions error"
 *                     type:
 *                       type: string
 *                       example: "OAuthException"
 *                     code:
 *                       type: integer
 *                       example: 200
 *                     error_subcode:
 *                       type: integer
 *                       example: 1363120
 *                     is_transient:
 *                       type: boolean
 *                       example: false
 *                     error_user_title:
 *                       type: string
 *                       example: "คุณไม่มีสิทธิ์เริ่มถ่ายทอดสด"
 *                     error_user_msg:
 *                       type: string
 *                       example: "โปรไฟล์ของคุณต้องมีอายุอย่างน้อย 60 วันจึงจะสามารถเริ่มถ่ายทอดสดบน Facebook ได้ เรียนรู้เพิ่มเติมที่ https://www.facebook.com/business/help/216491699144904"
 *                     fbtrace_id:
 *                       type: string
 *                       example: "A385w0SaV9K6SrflkwHfGFI"
 */
router.post('/fb-live-video', async (req, res) => {
  let { pageId, title, description, accessToken } = req.body

  try {
    const response = await openLiveVideo(
      pageId,
      title,
      description,
      accessToken
    )
    res.status(200).json(response)
  } catch (error) {
    // res.status(400).json(error)
    res.status(400).json(false)
  }
})

export default router

/**
 * @swagger
 * components:
 *   schemas:
 *     FacebookSDK:
 *       type: string
 *       properties:
 *         token:
 *           type: string
 *           description: user access token
 *           example: "<meta-user-access-token>"
 */
