const multer = require('multer');
const sharp = require('sharp');
const path = require('path');

// Configure multer for memory storage to process the image before saving
// S13: hard limits so one request can't fill the 512 MB PM2 heap before auth
// even runs. Multipart bodies are NOT covered by the body-parser 20 MB cap.
const storage = multer.memoryStorage();
// Never stored/served as-is: HTML/SVG/JS and executables must not reach disk.
const BLOCKED_MIME = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'text/javascript',
  'application/javascript',
  'application/x-sh',
  'application/x-msdownload',
  'application/x-executable',
]);
const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
    if (BLOCKED_MIME.has(mime)) return cb(new Error('File type not allowed'), false);
    cb(null, true);
  },
});

const resizeAndSave = (targetDir, prefix, maxDim = 800) => {
  return async (req, res, next) => {
    if (!req.file) {
      return next();
    }

    const filename = `${prefix}-${Date.now()}.webp`;
    const outputPath = path.join(targetDir, filename);

    try {
      await sharp(req.file.buffer)
        .resize(maxDim, maxDim, {
          fit: sharp.fit.inside,
          withoutEnlargement: true,
        })
        .toFormat('webp', { quality: 80 })
        .toFile(outputPath);

      // Attach the new filename to the request body for the controller
      req.body.imageFilename = filename;
      next();
    } catch (error) {
      console.error('Image processing error:', error);
      next(error);
    }
  };
};

module.exports = {
  upload,
  resizeAndSave,
};