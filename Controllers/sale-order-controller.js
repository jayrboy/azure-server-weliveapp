import { validationResult } from 'express-validator'
import Order from '../Models/Order.js'
import Customer from '../Models/Customer.js'
import Product from '../Models/Product.js'
import DailyStock from '../Models/DailyStock.js'

import {
  ccOrderByComment,
  facebookPageScope,
  sendExpressMessage,
  sendMessageInFacebookLive,
  usesLegacyFacebookPage,
} from '../services/webhooks.js'
import { getFacebookRuntimeSettings } from '../services/facebook-settings.js'

import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import bwipjs from 'bwip-js'

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

// สร้าง __filename และ __dirname
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Download / Printer PDF ขนาด "A6"
export const downloadPDF = async (req, res) => {
  const id = req.params.id

  try {
    // ค้นหาออเดอร์จากฐานข้อมูล
    const order = await Order.findById(id).exec()
    if (!order) {
      return res.status(404).json({ message: 'Order not found' })
    }

    // สร้างเอกสาร PDF ขนาด A6
    const doc = new PDFDocument({ size: 'A6', margin: 18 })

    // กำหนด headers เพื่อดาวน์โหลดไฟล์ PDF
    res.setHeader('Content-Disposition', `attachment; filename=order-${id}.pdf`)
    res.setHeader('Content-Type', 'application/pdf')

    // ส่ง PDF กลับไปยังฝั่งไคลเอนต์
    doc.pipe(res)

    // กำหนดฟอนต์สำหรับใบเสร็จ
    const fontPath = path.join(__dirname, '../fonts/THSarabunNew.ttf')
    doc.font(fontPath)

    // ส่วนหัว
    doc.fontSize(20).text('ใบเสร็จรับเงิน', { align: 'start' })
    doc.moveDown()

    // สร้างบาร์โค้ด
    bwipjs.toBuffer(
      {
        bcid: 'code128', // Barcode type
        text: order._id.toString(), // ข้อความที่ต้องการแสดงในบาร์โค้ด
        scale: 3, // ปรับขนาด
        height: 10, // ความสูงของบาร์โค้ด
        includetext: true, // รวมข้อความด้านล่างบาร์โค้ด
        textxalign: 'center', // จัดตำแหน่งข้อความให้ตรงกลาง
      },
      (err, png) => {
        if (err) {
          console.error(err)
          return res.status(500).json({ message: 'Error generating barcode' })
        }
        doc.image(png, 95, doc.y - 60, { width: 200, align: 'center' }) // แสดงบาร์โค้ดใน PDF

        // ข้อมูลร้านค้า
        doc.fontSize(12).text('ร้านค้า: WE Live App', { align: 'center' })
        doc.text(order.address, { align: 'center' })
        doc.text(order.email, { align: 'center' })
        doc.text(
          `วันที่: ${new Date(order.createdAt).toLocaleDateString('th-TH')}`,
          { align: 'center' }
        )
        doc.text(`หมายเลขออเดอร์: ${order._id}`, { align: 'center' })

        // สร้าง QR Code
        const qrCodeData = `https://weliveapp.netlify.app/order/${id}`
        QRCode.toDataURL(qrCodeData)
          .then((qrCodeImage) => {
            doc.image(qrCodeImage, 100, doc.y + 180, { width: 100 }) // แสดง QR Code ใน PDF
            doc.moveDown()

            // รายละเอียดลูกค้า
            doc.text('ผู้รับสินค้า:', { underline: true })
            doc.text(`ชื่อ: ${order.name}`)
            doc.text(`ที่อยู่: ${order.address}`)
            doc.moveDown()

            // รายการสินค้า
            doc.text('รายการสินค้า:', { underline: true })
            order.orders.forEach((product) => {
              doc.text(
                `${product.name} - จำนวน: ${
                  product.quantity
                } ราคา: ${product.price
                  .toFixed(2)
                  .replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1,')} บาท`
              )
            })

            // สรุปยอดรวม
            doc.text(
              '-------------------------------------------------------------------------------------------------'
            )
            let grandTotal = order.orders.reduce(
              (sum, product) => sum + product.price * product.quantity,
              0
            )
            grandTotal += 50 // ค่าขนส่ง
            doc.text('ค่าขนส่ง 50.00', { align: 'right' })
            doc.text(
              `ยอดรวม: ${grandTotal
                .toFixed(2)
                .replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1,')}`,
              { align: 'right' }
            )
            doc.text('ขอบคุณที่ใช้บริการ!', { align: 'right' })

            doc.end() // สิ้นสุดการสร้าง PDF
          })
          .catch((err) => {
            console.error(err)
            res.status(500).json({ message: 'Error generating QR Code' })
          })
      }
    )
  } catch (err) {
    console.error(err) // Log error to console
    res.status(500).json({ message: err.message })
  }
}
export const printPDF = async (req, res) => {
  const id = req.params.id

  try {
    // ค้นหาออเดอร์จากฐานข้อมูล
    const order = await Order.findById(id).exec()
    if (!order) {
      return res.status(404).json({ message: 'Order not found' })
    }

    // สร้างเอกสาร PDF ขนาด A6
    const doc = new PDFDocument({ size: 'A6', margin: 18 })

    // กำหนด headers เพื่อเปิด PDF ในเบราว์เซอร์ (แทนที่จะดาวน์โหลด)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', 'inline') // เปลี่ยนจาก 'attachment' เป็น 'inline'

    // ส่ง PDF กลับไปยังฝั่งไคลเอนต์
    doc.pipe(res)

    // กำหนดฟอนต์สำหรับใบเสร็จ
    const fontPath = path.join(__dirname, '../fonts/THSarabunNew.ttf')
    doc.font(fontPath)

    // ส่วนหัว
    doc.fontSize(20).text('ใบเสร็จรับเงิน', { align: 'start' })
    doc.moveDown()

    // สร้างบาร์โค้ดด้วย bwip-js
    const barcodeBuffer = await bwipjs.toBuffer({
      bcid: 'code128', // Barcode type
      text: order._id.toString(), // ข้อความที่ต้องการแสดงในบาร์โค้ด
      scale: 3, // ปรับขนาด
      height: 10, // ความสูงของบาร์โค้ด
      includetext: true, // รวมข้อความด้านล่างบาร์โค้ด
      textxalign: 'center', // จัดตำแหน่งข้อความให้ตรงกลาง
    })

    doc.image(barcodeBuffer, 95, doc.y - 60, { width: 200, align: 'center' }) // แสดงบาร์โค้ดใน PDF

    // ข้อมูลร้านค้า
    doc.fontSize(12).text('ร้านค้า: WE Live App', { align: 'center' })
    doc.text(order.address, { align: 'center' })
    doc.text(order.email, { align: 'center' })
    doc.text(
      'วันที่: ' + new Date(order.createdAt).toLocaleDateString('th-TH'),
      { align: 'center' }
    )
    doc.text(`หมายเลขออเดอร์: ${order._id}`, { align: 'center' })

    // สร้าง QR Code
    const qrCodeData = `https://weliveapp.netlify.app/order/${id}`
    const qrCodeImage = await QRCode.toDataURL(qrCodeData) // สร้าง QR Code เป็น Data URL
    doc.image(qrCodeImage, 100, doc.y + 180, { width: 100 }) // แสดง QR Code ใน PDF
    doc.moveDown()

    // รายละเอียดลูกค้า
    doc.text('ผู้รับสินค้า:', { underline: true })
    doc.text(`ชื่อ: ${order.name}`)
    doc.text(`ที่อยู่: ${order.address}`)
    doc.moveDown()

    // รายการสินค้า
    doc.text('รายการสินค้า:', { underline: true })
    order.orders.forEach((product) => {
      doc.text(
        `${product.name} - จำนวน: ${product.quantity} ราคา: ${product.price
          .toFixed(2)
          .replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1,')} บาท`
      )
    })

    // สรุปยอดรวม
    doc.text(
      '-------------------------------------------------------------------------------------------------'
    )
    let grandTotal = order.orders.reduce(
      (sum, product) => sum + product.price * product.quantity,
      0
    )
    grandTotal += 50 // ค่าขนส่ง
    doc.text('ค่าขนส่ง ฿ 50.00', { align: 'right' })
    doc.text(
      `ยอดรวม: ฿ ${grandTotal
        .toFixed(2)
        .replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1,')}`,
      { align: 'right' }
    )
    doc.text('ขอบคุณที่ใช้บริการ!', { align: 'right' })

    doc.end() // สิ้นสุดการสร้าง PDF
  } catch (err) {
    console.error(err) // Log error to console
    res.status(500).json({ message: err.message })
  }
}

async function orderPageContext(value) {
  const pageId = typeof value === 'string' && /^[1-9]\d{0,29}$/.test(value) ? value : ''
  const settings = await getFacebookRuntimeSettings().catch(() => null)
  const recipientPageId = pageId || (
    settings?.pageId && usesLegacyFacebookPage(settings, settings.pageId) ? settings.pageId : ''
  )
  return {
    pageId,
    orderScope: facebookPageScope('facebookPageId', pageId, !pageId || usesLegacyFacebookPage(settings, pageId)),
    customerScope: facebookPageScope('messengerPageId', recipientPageId, !recipientPageId || usesLegacyFacebookPage(settings, recipientPageId)),
  }
}

//TODO: สร้างออเดอร์อัตโนมัติจาก GetComment.jsx ส่งข้อมูลมาให้
export const create = async (req, res) => {
  try {
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() })
    }

    let form = req.body
    let productToAdd = form.orders[0] // สินค้าที่ต้องการเพิ่ม
    const { pageId, orderScope, customerScope } = await orderPageContext(form.facebookPageId)

    // console.log(form)

    // ค้นหาลูกค้าที่มีอยู่แล้ว
    let existingCustomer = await Customer.findOne({
      nameFb: form.nameFb,
      ...customerScope,
      ...(form.idFb ? { idFb: { $in: [form.idFb, null, ''] } } : {}),
    }).exec()

    if (!existingCustomer) {
      let customer = {
        idFb: form.idFb || '',
        nameFb: form.nameFb || '',
        name: form.name || '',
        email: form.email || '',
        picture_profile: form.picture_profile || '',
        psidFb: '',
        messengerPageId: pageId,
      }
      existingCustomer = await Customer.create(customer)
    } else {
      let customer = {
        idFb: form.idFb || '',
        picture_profile: form.picture_profile || '',
      }
      existingCustomer = await Customer.findByIdAndUpdate(
        existingCustomer._id,
        customer
      )
    }

    // สร้างข้อมูลออเดอร์เริ่มต้น
    let data = {
      idFb: form.idFb || '',
      nameFb: form.nameFb || '',
      name: form.name || '',
      orders: form.orders || [],
      vendorId: form.vendorId || '668a6523db79f886466bce46', // ID ผู้ขายสินค้ารายการนั้นๆ
      email: '',
      picture_profile: [],
      picture_payment: '',
      address: '',
      province: '',
      amphure: '',
      district: '',
      postcode: '',
      tel: '',
      express: '',
      isPayment: false,
      complete: false,
      sended: false,
      isDelete: false,
      isRestore: false,
      updateBy: '',
      date_added: new Date(),
      psidFb: existingCustomer.psidFb || '',
      facebookPageId: pageId,
      messengerPageId: existingCustomer.messengerPageId || '',
    }

    // ค้นหาออเดอร์ที่ยังไม่ไม่ได้ส่งสลิปการชำระเงิน
    let existingOrder = await Order.findOne({
      idFb: form.idFb,
      isPayment: false,
      isDelete: false,
      complete: false,
      sended: false,
      ...orderScope,
    }).exec()

    if (!existingOrder) {
      // ถ้าไม่มีออเดอร์ที่ยังไม่ได้ส่งสลิปชำระเงิน ให้สร้างออเดอร์ใหม่
      const order = await Order.create(data)
      void sendMessageInFacebookLive(order)
      return res.status(200).json(order)
    } else {
      // ตรวจสอบว่าสินค้ารหัสเดิมมีอยู่ในออเดอร์แล้วหรือไม่
      let existingProduct = existingOrder.orders.find(
        (o) => o.id === productToAdd.id
      )

      const orderFields = pageId ? { facebookPageId: pageId } : {}
      if (!existingOrder.psidFb && existingCustomer.psidFb) {
        orderFields.psidFb = existingCustomer.psidFb
        orderFields.messengerPageId = existingCustomer.messengerPageId || ''
      }
      const orderUpdate = Object.keys(orderFields).length ? { $set: orderFields } : {}

      if (existingProduct) {
        // ถ้ามีสินค้ารหัสเดิมอยู่แล้ว ให้อัปเดต quantity ของสินค้านั้น
        await Order.updateOne(
          {
            _id: existingOrder._id,
            'orders.id': productToAdd.id,
          },
          { ...orderUpdate, $inc: { 'orders.$.quantity': productToAdd.quantity } }
        )
      } else {
        // ถ้าไม่มีสินค้ารหัสเดิม ให้เพิ่มสินค้าลงในออเดอร์
        await Order.updateOne(
          { _id: existingOrder._id },
          { ...orderUpdate, $push: { orders: productToAdd } }
        )
      }

      //  คืนค่าออเดอร์ที่อัปเดตแล้ว
      let updatedOrder = await Order.findById(existingOrder._id).exec()

      void sendMessageInFacebookLive(updatedOrder)
      return res.status(200).json(updatedOrder)
    }
  } catch (error) {
    // console.error('Error processing request :', error)
    res.status(500).json({ message: '500 Internal Server Error' })
  }
}

export const getAll = (req, res) => {
  // Order.find({ complete: false }) // กรองข้อมูลเฉพาะที่ complete เป็น false
  Order.find({}) // กรองข้อมูลเฉพาะที่ complete เป็น false
    .sort({ date_added: 1 }) // -1 เรียงข้อมูลตามวันที่เพิ่มข้อมูลล่าสุดก่อน, 1 เรียงข้อมูลจากวันที่เก่าสุดไปล่าสุด
    .exec()
    .then((docs) => {
      res.json(docs)
    })
    .catch((err) => {
      console.error('Error reading sale orders:', err)
      res.status(500).send(false)
    })
}

export const getById = (req, res) => {
  let id = req.params.id
  Order.findById(id)
    .exec()
    .then((docs) => {
      if (!docs) {
        return res.status(404).json({ message: 'ไม่พบออเดอร์นี้' }) // ถ้าไม่เจอออเดอร์
      }
      res.json(docs) // ถ้าเจอออเดอร์
    })
    .catch((error) => {
      res.status(500).json({ message: 'เกิดข้อผิดพลาดในการดึงข้อมูล', error })
    })
}

// Update Order V1 "multiple/form-data"
export const update = async (req, res) => {
  // console.log(req.body)
  try {
    let form = req.body

    if (req.file) {
      form.picture_payment = req.file.filename
    }

    // console.log(form) // ตรวจสอบข้อมูลที่ได้รับจาก form-data

    // อัปเดตข้อมูล products ภายใน Order
    let updatedOrder = await Order.findByIdAndUpdate(form._id, form)

    console.log('Document updated sale order')
    res.json(updatedOrder)
  } catch (err) {
    console.error('Error updating order: ', err)
    res.status(400).json({ error: 'เกิดข้อผิดพลาดในการอัปเดตข้อมูล Order' })
  }
}

//! ลบข้อมูลถาวร
export const remove = (req, res) => {
  let _id = req.body._id

  Order.findOneAndDelete(_id)
    .exec()
    .then(() => {
      Order.find()
        .exec()
        .then((docs) => res.json(docs))
    })
    .catch((err) => res.json({ message: err.message }))
}

//! ปฏิเสธออเดอร์ { isDelete: true } : ปฏิเสธ/หมดเวลา
export const reject = async (req, res) => {
  try {
    let form = req.body
    let data = {
      isDelete: true,
      isRestore: form.isRestore || false,
      updateBy: form.updateBy,
    }

    let productsInOrder = form.orders
    // Find the DailyStock with status 'new'
    DailyStock.findOne({ status: 'new' })
      .exec()
      .then(async (dailyStock) => {
        if (!dailyStock) {
          return res.status(404).json({ message: 'Daily Stock not found' })
        }

        // Loop through the products in the order and update the remaining_cf
        dailyStock.products = dailyStock.products.map((product) => {
          let productInOrder = productsInOrder.find(
            (p) => p.id === product._id.toString()
          )
          if (productInOrder) {
            // Update the remaining_cf for the matching product
            product.remaining_cf += productInOrder.quantity
            console.log(
              `Updated remaining_cf for product ${product.name}: ${product.remaining_cf}`
            )
          }
          return product // Return the product with updated remaining_cf
        })

        // Update the DailyStock document using findByIdAndUpdate
        await DailyStock.findByIdAndUpdate(
          dailyStock._id, // The ID of the DailyStock to update
          { products: dailyStock.products }, // The updated products array
          { returnDocument: 'after' }
        )
      })

    // Update the order with isDelete = true
    await Order.findByIdAndUpdate(form._id, data)

    // Retrieve the updated order and respond
    let updatedOrder = await Order.findById(form._id).exec()
    res.status(200).json(updatedOrder)
  } catch (err) {
    console.error(err)
    res.status(500).json({ success: false, error: err.message })
  }
}

// อัปเดตข้อมูลออเดอร์ลูกค้าที่สั่งซื้อ Order V2 "application/json" { isPayment: true }
export const payment = (req, res) => {
  let form = req.body
  let data = {
    name: form.name || '',
    address: form.address || '',
    province: form.province || '',
    amphure: form.amphure || '',
    district: form.district || '',
    postcode: form.postcode || '',
    tel: form.tel || '',
    picture_payment: form.picture_payment || '',
    isPayment: form.isPayment || true,
  }

  // บันทึกเป็นไฟล์
  // const base64Data = picture_payment.replace(/^data:image\/\w+;base64,/, '')
  // const buffer = Buffer.from(base64Data, 'base64')
  // fs.writeFile(`./uploads/payment_${_id}.png`, buffer, (err) => {
  //   if (err) {
  //     return res.status(500).send('Error saving image')
  //   }
  // })

  Order.findByIdAndUpdate(form._id, data)
    .exec()
    .then(() => {
      Order.findById(form._id)
        .exec()
        .then((docs) => res.status(200).json(docs))
    })
    .catch((err) => res.status(404).json({ message: err.message }))
}

//TODO: ยืนยันการชำระเงิน { complete: true } --------> " ตัดสต็อก "
export const setOrderComplete = (req, res) => {
  console.log('Endpoint for changing a status completed')
  const { id } = req.params
  let productsInOrder = req.body.orders
  let data = {
    complete: true,
    updateBy: req.body.updateBy,
  }

  // อัปเดตสถานะออเดอร์เป็น complete
  Order.findByIdAndUpdate(id, data)
    .exec()
    .then(() => {
      console.log('REQ Body Come : ', productsInOrder)

      // ใช้ Promise.all เพื่อรอให้คำสั่ง async ทุกคำสั่งเสร็จสมบูรณ์
      productsInOrder.map((productInOrder) =>
        Product.findById(productInOrder.id)
          .exec()
          .then((p) => {
            if (!p) new Error(`Product with id ${productInOrder.id} not found`)

            // ตัดสต็อกสินค้า และเพิ่ม paid ตามจำนวนสินค้าในออเดอร์
            const quantityOrdered = productInOrder.quantity // ใช้ quantity ของสินค้าในออเดอร์
            p.paid += quantityOrdered
            p.cf += quantityOrdered
            p.remaining_cf -= quantityOrdered
            p.remaining -= quantityOrdered

            // บันทึกการเปลี่ยนแปลง
            p.save()
          })
      )
    })
    .then(() => {
      // อัปเดตสต็อกใน DailyStock
      return Promise.all(
        productsInOrder.map((productInOrder) =>
          DailyStock.findOneAndUpdate(
            { 'products._id': productInOrder.id, status: 'new' },
            {
              $inc: {
                'products.$.paid': productInOrder.quantity,
                'products.$.remaining': -productInOrder.quantity,
              },
            },
            { returnDocument: 'after' }
          )
            .exec()
            .then((doc) => {
              if (!doc)
                throw new Error(
                  `Daily stock with product id ${productInOrder.id} not found`
                )
            })
        )
      )
    })
    .then((doc) => {
      res.status(200).json({
        message: 'Order completed and stock updated successfully',
        doc,
      })
    })
    .catch((error) => res.status(500).json({ message: error }))
}

//TODO: ยืนยัน การส่งสินค้า { sended: true } : "ส่งสินค้าแล้ว"
export const setOrderSended = async (req, res) => {
  try {
    console.log('Endpoint for changing status Sended :', req.params.id)
    const { id } = req.params

    const order = await Order.findById(id).exec()
    if (!order) return res.status(404).json({ message: 'Order not found' })

    // Toggle the sended status
    order.sended = !order.sended

    if (order.sended === false) {
      order.express = ''
    } else if (req.body.express) {
      order.express = req.body.express
    }

    // Save the updated order
    await order.save()
    if (order.sended && req.body.express) void sendExpressMessage(order)
    return res.status(200).json(order)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}

// แสดงรายงานกราฟแต่ละรายการสินค้า * สินค้าที่ตัดสต็อกเรียบร้อย * สินค้าในออเดอร์ที่ยืนยันการชำระเงินเรียบร้อยแล้ว *
export const getOrderForReport = async (req, res) => {
  console.log('Endpoint for create report')
  const { id, date, month, year } = req.params // Receive id, date, month, and year from request parameters

  try {
    // ค้นหาเอกสารที่เกี่ยวข้องกับ order
    const docs = await Order.find({
      complete: { $in: true },
    }).exec()

    if (docs.length === 0) {
      return res.status(404).json({ error: 'No orders found' })
    }

    let dailySales = 0
    let monthlySales = 0
    let yearlySales = 0
    let totalQuantity = 0
    let totalPrice = 0
    let productName = ''
    const dailySalesData = Array(30).fill(0) // Array to hold sales data for the past 30 days

    // คำนวณวันที่ย้อนหลัง 30 วัน
    const last30Days = Array.from({ length: 30 }, (_, i) => {
      const Localdate = new Date(`${year}-${month}-${date}`)
      Localdate.setDate(Localdate.getDate() - i)
      return Localdate
    })

    // ค้นหาข้อมูลสินค้า
    const product = await Product.findById(id).exec()
    if (!product) {
      return res.status(404).json({ message: 'Product not found' })
    }

    let cost = product.cost
    productName = product.name

    // ประมวลผลข้อมูล orders
    docs.forEach((doc) => {
      doc.orders.forEach((order) => {
        if (order.id === id) {
          const orderDate = new Date(doc.date_added)

          const orderYear = orderDate.getFullYear()
          const orderMonth = orderDate.getMonth() + 1 // Months are 0-indexed
          const orderDay = orderDate.getDate()

          totalQuantity += order.quantity
          totalPrice += order.quantity * order.price

          // คำนวณยอดขายย้อนหลัง 30 วัน
          last30Days.forEach((date, index) => {
            if (
              orderDate.getFullYear() === date.getFullYear() &&
              orderDate.getMonth() === date.getMonth() &&
              orderDate.getDate() === date.getDate()
            ) {
              dailySalesData[index] += order.quantity * order.price
            }
          })

          // คำนวณยอดขายรายวัน รายเดือน และรายปี
          if (orderYear === parseInt(year)) {
            yearlySales += order.quantity * order.price
            if (orderMonth === parseInt(month)) {
              monthlySales += order.quantity * order.price
              if (orderDay === parseInt(date)) {
                dailySales += order.quantity * order.price
              }
            }
          }
        }
      })
    })

    // คำนวณกำไร
    let profit = totalPrice - cost * totalQuantity

    // ส่งข้อมูลกลับไปยัง client
    res.status(200).json({
      profit,
      productName,
      totalQuantity,
      totalPrice,
      dailySales,
      monthlySales,
      yearlySales,
      dailySalesData: dailySalesData.reverse(), // Reverse the data to start from the oldest date
      last30Days: last30Days
        .map((date) => date.toISOString().split('T')[0])
        .reverse(), // ส่งข้อมูลวันที่กลับไป
    })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}

export const ccOrder = async (req, res) => {
  const { idFb, facebookPageId } = req.body
  if (typeof idFb !== 'string' || !idFb.trim()) {
    return res.status(400).json({ message: 'Facebook customer ID is required.' })
  }
  try {
    const { pageId, orderScope } = await orderPageContext(facebookPageId)
    const order = await Order.findOneAndUpdate(
      { idFb, isPayment: false, ...orderScope },
      { isDelete: true, ...(pageId ? { facebookPageId: pageId } : {}) },
      { returnDocument: 'after' }
    ).exec()
    if (!order) return res.status(404).json({ message: 'Order not found' })

    void ccOrderByComment(order)
    return res.status(200).json(order)
  } catch {
    return res.status(500).json({ message: 'Unable to cancel the order.' })
  }
}

export const ccOrderV2 = (req, res) => {
  // console.log(req.body)
  let form = req.body

  Order.findOneAndDelete({ idFb: form.idFb })
    .exec()
    .then(() => {
      Customer.findOneAndDelete({ idFb: form.idFb })
        .exec()
        .then(() => res.status(200).send(true))
    })
    .catch((error) => res.status(500).json({ message: error }))
}
