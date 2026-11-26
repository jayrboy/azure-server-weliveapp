import mongoose from 'mongoose'

const facebookSettingsSchema = new mongoose.Schema(
  {
    _id: String,
    revision: { type: Number, required: true, min: 1 },
    pageId: String,
    pageName: String,
    encryptedPageAccessToken: String,
    encryptedWebhookVerifyToken: String,
    legacyPageId: String,
    botEnabled: Boolean,
    welcomeMessage: String,
    noOrderMessage: String,
    shippingMessage: String,
    liveOrderMessage: String,
    cancelledOrderMessage: String,
    confirmedReply: String,
    cancelledReply: String,
    attachmentOrderMessage: String,
  },
  { timestamps: true, versionKey: false }
)

export default mongoose.model('FacebookSettings', facebookSettingsSchema)
