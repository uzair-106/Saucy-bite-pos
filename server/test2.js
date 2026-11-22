require('dotenv').config();
const cloudinary = require('cloudinary').v2;
const fs = require('fs');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

fs.writeFileSync('test.txt', 'test');

cloudinary.uploader.upload('test.txt', {resource_type: 'raw'}, function(error, result) {
  if (error) {
    console.error("Upload Error:", error);
  } else {
    console.log("Upload Success:", result.secure_url);
  }
});
