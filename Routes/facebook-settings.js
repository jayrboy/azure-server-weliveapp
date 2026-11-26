import express from 'express'
import { auth } from '../middleware/auth.js'
import { requireAdmin } from '../middleware/admin.js'
import {
  FacebookSettingsError,
  getAdminFacebookSettings,
  saveAdminChatbotSettings,
  saveAdminFacebookSettings,
} from '../services/facebook-settings.js'

const router = express.Router()

function respondWithSettings(handler) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      res.json(await handler(req))
    } catch (error) {
      if (error instanceof FacebookSettingsError) {
        return res.status(error.status).json({ message: error.message })
      }
      res.status(503).json({ message: 'Facebook settings are temporarily unavailable.' })
    }
  }
}

router.get(
  '/admin/facebook-settings',
  auth,
  requireAdmin,
  respondWithSettings((req) => getAdminFacebookSettings(req.administrator.pages))
)

router.put(
  '/admin/facebook-settings',
  auth,
  requireAdmin,
  respondWithSettings((req) => saveAdminFacebookSettings(req.body, req.administrator.pages))
)

router.put(
  '/admin/facebook-settings/chatbot',
  auth,
  requireAdmin,
  respondWithSettings((req) => saveAdminChatbotSettings(req.body, req.administrator.pages))
)

export default router
