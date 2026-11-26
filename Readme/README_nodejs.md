# Express.JS with ES Module

## ตั้งค่า Facebook Messenger

ผู้ดูแลระบบเปิด **การเชื่อมต่อ → ตั้งค่า Facebook** เพื่อเลือกเพจที่เชื่อมกับบัญชี หรือกรอก Page ID และ Page Access Token ระบบใช้เพจสำหรับแชทบอทได้ครั้งละหนึ่งเพจ

บันทึกข้อความและสถานะเปิดหรือปิดบอทในส่วน **แชทบอท Messenger** ได้ก่อนเชื่อมเพจ ระบบจะใช้ค่าจาก MongoDB ในการส่งครั้งถัดไป ข้อความออเดอร์จากไลฟ์จะแสดงพร้อมยอดรวมและปุ่มเปิดออเดอร์

ก่อนเปิดใช้งาน ให้ตั้ง `FACEBOOK_SETTINGS_ENCRYPTION_KEY` ฝั่ง backend เป็นกุญแจสุ่ม 32 ไบต์ที่เข้ารหัส Base64 ใช้กุญแจเดียวกันทุก instance ที่ใช้ฐานข้อมูลเดียวกันและเก็บไว้ในระบบจัดการ secrets ของ deployment กุญแจนี้ใช้ถอดรหัสโทเคนที่บันทึกแล้ว

ก่อนบันทึกการเชื่อมต่อเพจครั้งแรก ระบบอ่าน `PAGE_ACCESS_TOKEN` และ `WEBHOOKS_VERIFY_TOKEN` จาก environment เพื่อให้การเชื่อมต่อเดิมทำงานต่อได้ หลังบันทึกการเชื่อมต่อ ระบบใช้โทเคนใน MongoDB ค่า `APP_ID`, `APP_SECRET`, `JWT_SECRET` และ `MONGODB_URL` จัดการผ่าน backend deployment

ตั้ง callback ใน Meta เป็น `https://<backend>/webhooks/chatbot` และสมัครรับเหตุการณ์ `messages` และ `messaging_postbacks` สำหรับเพจที่เลือก ใช้ Page Access Token ที่มีสิทธิ์ `pages_messaging` และตั้ง Webhook Verify Token ให้ตรงกันทั้งสองฝั่ง

https://www.npmjs.com/package/express

```sh
# create a folder for web server
npm init
npm install express
touch index.js .gitignore .env
node --print "http.STATUS_CODES"
```

default: run app `node app.js` or `node --watch app.js`

if setting to package.json: run scripts start to `npm start`

```json
{
  "main": "index.js",
  "engines": {
    "node": "26.x"
  },
  "type": "module",
  "scripts": {
    "start": "nodemon index.js",
    "start:prod": "node --input-type=module -e \"process.env.NODE_ENV = 'production'; await import('./index.js')\""
  }
}
```

# Deployment

https://nodejs.org/en/learn/getting-started/nodejs-the-difference-between-development-and-production

```js
if (process.env.NODE_ENV != 'production') {
  app.use(morgan('dev'))
  app.get('/', (req, res) => res.redirect('api-docs'))
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swagger))
} else {
  app.get('/', (req, res) => {
    res.status(200).send(`<h1>${os.hostname()}</h1>`)
  })
}
```

- settings file hosting to vercel.json

```json
{
  "version": 2,
  "builds": [
    {
      "src": "index.js",
      "use": "@vercel/node"
    }
  ],
  "routes": [
    {
      "src": "/(.*)",
      "dest": "/"
    }
  ]
}
```
