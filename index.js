import 'dotenv/config'
import express from 'express'
import os from 'os'
import fs from 'fs'

import connectDB from './Data/db.js'
import cors from 'cors'
import swaggerJsdoc from 'swagger-jsdoc'
import swaggerUi from 'swagger-ui-express'

import morgan from 'morgan'
import cookieParser from 'cookie-parser'

import webhooks from './services/webhooks.js'

const app = express()
app.set('query parser', 'extended')

/* --- API Spec --- */
const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Express API with Swagger',
      version: '1.0.11',
      description:
        'Swagger Tools - [Swagger Editor](https://editor.swagger.io/?_gl=1*mogv8*_gcl_au*MzA2ODUyMTczLjE3MTQzOTk2MTA.&_ga=2.177703841.582691157.1717503507-1575908821.1714399610)',
    },
    servers: [
      {
        url: process.env.SERVER_URL || 'http://localhost:8000',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  },
  apis: ['./Routes/*.js'], // ระบุ path ไปยังไฟล์ที่มี API documentation
}
const swagger = swaggerJsdoc(options)

/* --- Middleware --- */
app.use(cors())
app.use(express.urlencoded({ extended: true })) // body-parser
app.use(express.json({
  limit: '1mb',
  verify(req, _res, body) {
    if (/^\/webhooks\/chatbot\/?$/i.test(req.path)) req.facebookWebhookBody = body
  },
}))
app.use((req, res, next) => {
  if (req.body === undefined) {
    req.body = {}
  }
  next()
})
app.use(cookieParser())

if (process.env.NODE_ENV != 'production') {
  morgan.token('url', (req) => {
    const url = req.originalUrl || req.url
    const [path] = url.split('?', 1)
    return /^(?:\/api\/fb-sdk|\/webhooks\/chatbot)\/?$/i.test(path) ? path : url
  })
  app.use(morgan('dev'))
  app.get('/', (req, res) => res.redirect('api-docs'))
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swagger))
} else {
  app.get('/', (req, res) => {
    res.status(200).send(`<h1>${os.hostname()}</h1>`)
  })
}
app.use('/webhooks', webhooks)

/* --- API Endpoints --- */
const files = fs.readdirSync('./Routes')
for (const file of files) {
  let fs = await import(`./Routes/${file}`)
  app.use('/api', fs.default)
}

app.use((req, res) => {
  // กรณีที่กำหนด URL ไม่ตรงกับพาธ
  res.status(404).type('text/plain').send('404 Not Found')
})

/* --- Server --- */
const port = process.env.PORT || 8000
const runApp = () => {
  const onListen = (error) => {
    if (error) {
      console.log(error)
      process.exit(1)
    } else {
      console.log('Server running at http://localhost:%s', port)
    }
  }

  try {
    app.listen(port, onListen)
  } catch (error) {
    onListen(error)
  }
}

runApp()
connectDB()
