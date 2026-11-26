import User from '../Models/User.js'
import { nanoid } from 'nanoid'
import mongoose from 'mongoose'

export const checkUser = (req, res) => {
  // console.log('currentUser', req.user)

  User.findOne({ username: req.user.username })
    .select('-password')
    .exec()
    .then((user) => {
      if (!user) {
        return res.status(404).send({ message: 'User not found' })
      }
      res.send(user)
    })
    .catch((err) => res.status(500).send('Server Error'))
}

export const getAll = (req, res) => {
  User.find()
    .select('-password -userAccessToken -pages')
    .exec()
    .then((docs) => {
      //   console.log(docs)
      res.json(docs)
    })
}

export const getById = (req, res) => {
  let { id } = req.params
  // console.log(id)

  User.findById(id)
    .select('-password -userAccessToken -pages')
    .exec()
    .then((doc) => {
      //   console.log(docs)
      res.json(doc)
    })
}

export const updateRole = async (req, res) => {
  const { id, role } = req.body?.data ?? {}
  if (!mongoose.isObjectIdOrHexString(id) || !['admin', 'user'].includes(role)) {
    return res.status(400).json({ message: 'A valid user ID and role are required.' })
  }

  try {
    const user = await User.findByIdAndUpdate(id, { $set: { role } }, { returnDocument: 'after' })
      .select('-password -userAccessToken -pages')
      .exec()
    if (!user) return res.status(404).json({ message: 'User not found.' })
    res.json(user)
  } catch {
    res.status(500).json({ message: 'Unable to change the user role.' })
  }
}

export const createBankAccount = (req, res) => {
  // console.log('Body :', req.body)
  // console.log('Query :', req.query.username)

  let form = req.body

  let data = {
    id: nanoid(),
    bankID: form.bankID || '',
    bank: form.bank || '',
    bankName: form.bankName || '',
    promptPay: form.promptPay || '',
    qrCode: form.qrCode || '',
    isActive: false,
  }
  // console.log('Data :', data)

  User.findOneAndUpdate(
    { username: req.query.username },
    { $push: { bank_account: data } }
  )
    .exec()
    .then(() => res.status(200).json(true))
}

export const updateBankAccount = (req, res) => {
  // console.log('Body :', req.body.bank_account)
  // console.log('Query :', req.query.username)

  let data = {
    bank_account: req.body.bank_account,
  }

  User.findOneAndUpdate({ username: req.query.username }, data)
    .exec()
    .then(() => res.status(200).json(true))
}

export const getBankAccount = (req, res) => {
  try {
    let id = req.params.id

    // ตรวจสอบว่ามี id หรือไม่
    if (!id) {
      return res.status(400).json({ message: 'ID is required' })
    }

    User.findById(id)
      .select('-password')
      .exec()
      .then((doc) => {
        if (!doc) {
          return res
            .status(404)
            .json({ message: 'User is Vendor ID not found' })
        }
        res.status(200).json(doc.bank_account)
      })
      .catch((error) => {
        res.status(500).json({ message: error.message })
      })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}
