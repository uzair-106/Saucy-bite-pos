const express = require('express');
const router = express.Router();
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const syncService = require('../services/syncService');

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Cloudinary storage for Online Sync Mode / Web
const cloudStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'pizza-shop-items',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp', 'gif']
  }
});

// Dedicated local disk storage for Desktop-Only Local Mode
const localDiskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, syncService.getLocalImagesDir());
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(ext) ? ext : '.jpg';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  }
});

const uploadCloud = multer({ storage: cloudStorage }).single('image');
const uploadLocal = multer({ storage: localDiskStorage }).single('image');

// POST /api/upload
router.post('/', async (req, res) => {
  await syncService.init().catch(() => {});
  const isDesktop = process.env.ELECTRON_DESKTOP === 'true';
  const useLocalOnly = isDesktop && !syncService.isOnlineSyncEnabled();

  if (useLocalOnly) {
    return uploadLocal(req, res, (err) => {
      if (err) {
        console.error('Local image upload error:', err);
        return res.status(500).json({ error: 'Failed to save local image' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'No image file provided' });
      }
      return res.json({ url: `/api/local-images/${req.file.filename}`, mode: 'local' });
    });
  }

  return uploadCloud(req, res, (err) => {
    if (err) {
      console.error('Cloudinary image upload error:', err);
      return res.status(500).json({ error: 'Failed to upload image to Cloudinary' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }
    const cloudUrl = req.file.path;
    // Immediately cache Cloudinary image locally for offline availability
    if (cloudUrl && /^https?:\/\//i.test(cloudUrl)) {
      syncService.downloadImageToCache(cloudUrl).catch(() => {});
    }
    return res.json({ url: cloudUrl, mode: 'cloudinary' });
  });
});

module.exports = router;
