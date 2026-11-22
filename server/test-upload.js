const axios = require('axios');
const fs = require('fs');
const FormData = require('form-data');
const path = require('path');

async function testUpload() {
  try {
    // Create a dummy image
    const dummyPath = path.join(__dirname, 'dummy.png');
    fs.writeFileSync(dummyPath, 'fake image data');

    const formData = new FormData();
    formData.append('image', fs.createReadStream(dummyPath));

    console.log('Sending request...');
    const res = await axios.post('http://localhost:5000/api/upload', formData, {
      headers: formData.getHeaders()
    });
    console.log('Success:', res.data);
  } catch (err) {
    console.error('Error:', err.response ? err.response.data : err.message);
  }
}

testUpload();
