import { mkdir } from 'node:fs'
import multer from 'multer'

const uploadDirectory = './uploads'
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    mkdir(uploadDirectory, { recursive: true }, (error) => cb(error, uploadDirectory))
  },
  filename: function (req, file, cb) {
    cb(null, 'PAID-' + Date.now() + '-' + file.originalname)
  },
})

export const upload = multer({ storage: storage })
