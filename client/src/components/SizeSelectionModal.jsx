import React, { useState, useEffect } from 'react';

const SizeSelectionModal = React.memo(function SizeSelectionModal({
  item,
  showMenuImages,
  resolveProductImage,
  currency,
  onClose,
  onAddToCart,
}) {
  const [selectedSize, setSelectedSize] = useState(
    () => item?.sizeOptionsParsed?.[0]?.name ?? null
  );

  useEffect(() => {
    setSelectedSize(item?.sizeOptionsParsed?.[0]?.name ?? null);
  }, [item]);

  if (!item) return null;

  const activeSize = item.sizeOptionsParsed.find(s => s.name === selectedSize);

  return (
    <div
      className="modal-overlay modal-overlay--instant"
      onClick={e => {
        if (e.target.classList.contains('modal-overlay')) onClose();
      }}
    >
      <div className="modal modal--instant" style={{ maxWidth: 440, padding: 24 }}>
        <div className="modal-header" style={{ marginBottom: 16 }}>
          <h3 style={{ fontSize: 18 }}>Select Size</h3>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 24 }}>
          {showMenuImages && item.image_url && (
            <img
              src={resolveProductImage(item.image_url)}
              alt={item.name}
              style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover' }}
              onError={e => { e.target.style.display = 'none'; }}
            />
          )}
          <div>
            <h4 style={{ fontSize: 16, margin: 0, color: 'var(--text-primary)' }}>{item.name}</h4>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 0' }}>
              Choose your preferred option
            </p>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: 12,
            marginBottom: 28,
          }}
        >
          {item.sizeOptionsParsed.map(sz => {
            const isSelected = selectedSize === sz.name;
            return (
              <div
                key={sz.name}
                onClick={() => setSelectedSize(sz.name)}
                style={{
                  border: isSelected ? '2px solid var(--red)' : '2px solid var(--surface-2)',
                  background: isSelected ? 'rgba(227,24,55,0.04)' : 'white',
                  borderRadius: 10,
                  padding: '14px 16px',
                  cursor: 'pointer',
                  textAlign: 'center',
                  boxShadow: isSelected ? '0 4px 12px rgba(227,24,55,0.1)' : 'none',
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 15,
                    marginBottom: 6,
                    color: isSelected ? 'var(--red)' : 'var(--text-primary)',
                  }}
                >
                  {sz.name}
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>
                  {currency}{parseFloat(sz.price).toFixed(2)}
                </div>
              </div>
            );
          })}
        </div>

        {activeSize && (
          <button
            className="btn btn-primary"
            style={{ width: '100%', padding: '16px', fontSize: 16, justifyContent: 'center', borderRadius: 10 }}
            onClick={() => {
              onAddToCart(item, { name: activeSize.name, price: activeSize.price });
              onClose();
            }}
          >
            <span>Add <span style={{ fontWeight: 800 }}>{activeSize.name}</span> to Cart</span>
            <span style={{ margin: '0 8px', opacity: 0.5 }}>|</span>
            <span>{currency}{parseFloat(activeSize.price).toFixed(2)}</span>
          </button>
        )}
      </div>
    </div>
  );
});

export default SizeSelectionModal;
