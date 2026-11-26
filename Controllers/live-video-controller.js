import LiveVideo from '../Models/LiveVideo.js'

export const createLiveVideo = async (req, res) => {
  const form = req.body
  if (!form) return res.status(400).json(false)

  const facebookPageId = typeof form.facebookPageId === 'string' && /^[1-9]\d*$/.test(form.facebookPageId)
    ? form.facebookPageId
    : undefined

  try {
    const data = {
      ...(facebookPageId && { facebookPageId }),
      facebook_id: form.facebook_id || '',
      facebook_name: form.facebook_name || '',
      title: form.title || '',
      status: form.status || 'LIVE',
      embed_html: form.embed_html || '',
      live_video_id: form.live_video_id || '',
      comments: form.comments || [],
      keyword: form.keyword || '',
    }

    if (facebookPageId && form._id) {
      const video = { _id: form._id, live_video_id: data.live_video_id }
      const updated = await LiveVideo.findOneAndUpdate(
        { ...video, facebookPageId: { $in: [null, ''] } },
        { $set: { facebookPageId } },
        { returnDocument: 'after' },
      ).exec()
      const existing = updated ?? await LiveVideo.findOne(video).exec()
      return existing ? res.status(200).json(existing) : res.status(404).json({ message: 'Live history not found' })
    }

    const doc = await LiveVideo.create(data)
    res.status(200).json(doc)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

export const getAll = async (req, res) => {
  LiveVideo.find({})
    .exec()
    .then((docs) => res.status(200).json(docs))
    .catch((error) => res.status(500).json({ message: error.message }))
}

export const getById = async (req, res) => {
  const { id } = req.params
  LiveVideo.findById(id)
    .exec()
    .then((doc) => res.status(200).json(doc))
    .catch((error) => res.status(500).json({ message: error.message }))
}

export const updateComments = (req, res) => {
  let form = req.body
  let data = {
    status: 'VOD',
    comments: form.comments || [],
  }

  LiveVideo.findOneAndUpdate({ live_video_id: form.live_video_id }, data)
    .exec()
    .then(() => {
      LiveVideo.findOne({ live_video_id: form.live_video_id })
        .exec()
        .then((doc) => res.status(200).json(doc))
    })
    .catch((error) => res.status(500).json({ message: error.message }))
}

export const updateKeyword = (req, res) => {
  let form = req.body
  let data = {
    keyword: form.keyword || '',
  }

  LiveVideo.findByIdAndUpdate(form._id, data)
    .exec()
    .then(() => {
      LiveVideo.find({})
        .exec()
        .then((docs) => res.status(200).json(docs))
    })
    .catch((error) => res.status(500).json({ message: error.message }))
}
