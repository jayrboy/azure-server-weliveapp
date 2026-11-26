import mongoose from 'mongoose'
import User from '../Models/User.js'

export async function requireAdmin(req, res, next) {
  const identity = req.user
  if (!identity || typeof identity.username !== 'string' || !identity.username.trim()) {
    return res.status(401).json({ message: 'A signed-in user is required.' })
  }

  const filter = { username: identity.username }
  if (identity._id !== undefined) {
    if (!mongoose.isObjectIdOrHexString(identity._id)) {
      return res.status(401).json({ message: 'A signed-in user is required.' })
    }
    filter._id = identity._id
  }

  let administrator
  try {
    administrator = await User.findOne(filter).select('role pages').lean().exec()
  } catch {
    return res.status(503).json({ message: 'Unable to check administrator access.' })
  }

  if (administrator?.role !== 'admin') {
    return res.status(403).json({ message: 'Administrator access is required.' })
  }

  req.administrator = administrator
  next()
}
