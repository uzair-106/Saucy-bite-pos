const pool = require('./db');

const categoryImages = {
  'Appetizer': 'https://images.unsplash.com/photo-1562967914-608f82629710?w=300', // Fried chicken/wings
  'Sandwich': 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?w=300', // Sandwich
  'Pasta': 'https://images.unsplash.com/photo-1621996311239-5a9e33464522?w=300', // Pasta
  'Midnight Deals': 'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?w=300', // Pizza/Deals
  'Burgers': 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=300', // Burger
  'Fries': 'https://images.unsplash.com/photo-1576107232684-1279f390859f?w=300', // Fries
  'Cold Drink': 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?w=300' // Coke
};

async function updateImages() {
  try {
    console.log('Updating item images based on categories...');
    
    // Get all categories that we need to update
    const res = await pool.query('SELECT id, name FROM categories WHERE name = ANY($1)', [Object.keys(categoryImages)]);
    
    for (const row of res.rows) {
      const catId = row.id;
      const catName = row.name;
      const imageUrl = categoryImages[catName];
      
      // Update items belonging to this category that don't have an image set (or just overwrite them all for these categories)
      const updateRes = await pool.query(
        "UPDATE items SET image_url = $1 WHERE category_id = $2 AND (image_url IS NULL OR image_url = '')",
        [imageUrl, catId]
      );
      
      console.log(`Updated ${updateRes.rowCount} items in category: ${catName}`);
    }

    console.log('Images updated successfully!');
  } catch (error) {
    console.error('Error updating images:', error);
  } finally {
    pool.end();
  }
}

updateImages();
