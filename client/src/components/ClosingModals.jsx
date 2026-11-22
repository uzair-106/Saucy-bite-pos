import React, { useState, useEffect } from 'react';
import axios from '../api';
import { X, Calendar, Clock, DollarSign, Receipt, CreditCard, Printer } from 'lucide-react';
import { CURRENCY } from '../config';
import { BRAND_LOGO as logo, BRAND_NAME, BRAND_PHONE_DISPLAY } from '../branding';

const doPrint = (title, dataLines) => {
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${title}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; font-weight: bold; }
    body {
      width: 100%;
      font-family: Tahoma, Geneva, sans-serif;
      font-size: 12px;
      color: #000;
      background: #fff;
      padding: 2px 10px 6px 15px;
    }
    .center { text-align: center; }
    .sub { font-size: 11px; color: #000; margin-bottom: 2px; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; padding: 2px 0; font-size: 12px; }
  </style>
</head>
<body>
  <div class="center">
    <img src="${logo}" style="width: 50%; max-height: 100px; object-fit: contain; margin-top: 1px; margin-bottom: 2px;" />
    <div style="margin: 4px 0; font-size: 16px; font-weight: 900;">${title}</div>
    <p class="sub">${new Date().toLocaleString()}</p>
  </div>
  <div class="divider"></div>
  ${dataLines.map(line => `
    <div class="row">
      <span>${line.label}</span>
      <span>${line.value}</span>
    </div>
  `).join('')}
  <div class="divider"></div>
  <div class="center" style="margin-top: 10px;">
    <p class="sub">Thank You! <span style="text-transform: capitalize; margin-left: 5px;">${dataLines.find(l => l.label === 'Operator' || l.label === 'Closed By')?.value || ''}</span></p>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = 'none';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1000);
    }, 300);
  } catch (err) {
    console.warn('Iframe printing failed:', err);
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
  }
};


export function ShiftCloseModal({ isOpen, onClose }) {
  const [loading, setLoading] = useState(false);
  const [closingData, setClosingData] = useState(null);
  const [successMessage, setSuccessMessage] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      setSuccessMessage(false);
      axios.get('/api/closings/shift/preview')
        .then(res => setClosingData(res.data.preview))
        .catch(err => console.error(err))
        .finally(() => setLoading(false));
    } else {
      setClosingData(null);
      setSuccessMessage(false);
    }
  }, [isOpen]);

  const handleCloseShift = async () => {
    try {
      setLoading(true);
      await axios.post('/api/closings/shift');
      return true;
    } catch (err) {
      alert('Error closing shift.');
      console.error(err);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAndPrint = async () => {
    const success = await handleCloseShift();
    if (success) {
      const startTime = new Date(closingData.start_time);
      const endTime = new Date();
      const diffMs = endTime - startTime;
      const diffHrs = Math.floor(diffMs / 3600000);
      const diffMins = Math.floor((diffMs % 3600000) / 60000);
      const durationStr = `${diffHrs}h ${diffMins}m`;

      doPrint('SHIFT CLOSE', [
        { label: 'Operator', value: closingData.username },
        { label: 'Start Time', value: startTime.toLocaleString() },
        { label: 'End Time', value: endTime.toLocaleString() },
        { label: 'Total Duration', value: durationStr },
        { label: 'Total Sales', value: `${CURRENCY}${Number(closingData.total_sales).toFixed(2)}` },
        { label: 'Total Orders', value: `${closingData.total_orders} ${(closingData.min_slip && closingData.max_slip) ? `(${closingData.min_slip}-${closingData.max_slip})` : ''}` },
        { label: 'Cash Sales', value: `${CURRENCY}${Number(closingData.cash_sales).toFixed(2)}` },
        { label: 'Online Sales', value: `${CURRENCY}${Number(closingData.online_sales).toFixed(2)}` },
      ]);
      setSuccessMessage(true);
      setTimeout(() => {
        onClose();
        setSuccessMessage(false);
      }, 2000);
    }
  };

  const handleConfirmOnly = async () => {
    const success = await handleCloseShift();
    if (success) {
      setSuccessMessage(true);
      setTimeout(() => {
        onClose();
        setSuccessMessage(false);
      }, 2000);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ maxWidth: 500, background: 'var(--surface, #ffffff)', padding: '24px', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
        {successMessage ? (
          <div style={{ textAlign: 'center', padding: '40px 20px' }}>
            <div style={{ width: '60px', height: '60px', borderRadius: '50%', background: '#4BB543', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px auto' }}>
              <svg width="30" height="30" fill="none" stroke="currentColor" strokeWidth="4" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg>
            </div>
            <h2 style={{ color: '#4BB543', marginBottom: '10px' }}>Shift Closed Successfully!</h2>
            <p style={{ color: 'var(--text-secondary)' }}>Closing modal...</p>
          </div>
        ) : (
          <>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0 }}>Shift Close</h2>
              <button onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
            </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {loading ? (
            <p>Loading shift data...</p>
          ) : closingData ? (
            <>
              <div style={{ background: 'var(--surface-color)', padding: 15, borderRadius: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 15 }}>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Operator</div>
                  <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{closingData.username}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Start Time</div>
                  <div style={{ fontWeight: 600 }}>{new Date(closingData.start_time).toLocaleString()}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Sales</div>
                  <div style={{ fontWeight: 600, fontSize: 18, color: 'var(--primary-color)' }}>{CURRENCY}{Number(closingData.total_sales).toFixed(2)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Orders</div>
                  <div style={{ fontWeight: 600 }}>
                    {closingData.total_orders} 
                    {(closingData.min_slip && closingData.max_slip) ? ` (${closingData.min_slip}-${closingData.max_slip})` : ''}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Cash Sales</div>
                  <div style={{ fontWeight: 600 }}>{CURRENCY}{Number(closingData.cash_sales).toFixed(2)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Online Sales</div>
                  <div style={{ fontWeight: 600 }}>{CURRENCY}{Number(closingData.online_sales).toFixed(2)}</div>
                </div>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Closing the shift will record these sales and reset your current shift counters. Pending and Hold orders are not affected.
              </p>
            </>
          ) : (
            <p>Could not load data.</p>
          )}
        </div>
        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleConfirmAndPrint} disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Printer size={16} /> Confirm & Print</button>
          <button className="btn btn-primary" onClick={handleConfirmOnly} disabled={loading}>Confirm Only</button>
        </div>
          </>
        )}
      </div>
    </div>
  );
}

export function DailyCloseModal({ isOpen, onClose }) {
  const [loading, setLoading] = useState(false);
  const [closingData, setClosingData] = useState(null);
  const [successMessage, setSuccessMessage] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      setSuccessMessage(false);
      axios.get('/api/closings/daily/preview')
        .then(res => setClosingData(res.data.preview))
        .catch(err => console.error(err))
        .finally(() => setLoading(false));
    } else {
      setClosingData(null);
      setSuccessMessage(false);
    }
  }, [isOpen]);

  const handleCloseDaily = async () => {
    try {
      setLoading(true);
      await axios.post('/api/closings/daily');
      return true;
    } catch (err) {
      alert('Error performing daily close.');
      console.error(err);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAndPrint = async () => {
    const success = await handleCloseDaily();
    if (success) {
      const startTime = new Date(closingData.start_time);
      const endTime = new Date();
      const diffMs = endTime - startTime;
      const diffHrs = Math.floor(diffMs / 3600000);
      const diffMins = Math.floor((diffMs % 3600000) / 60000);
      const durationStr = `${diffHrs}h ${diffMins}m`;

      doPrint('DAILY CLOSE', [
        { label: 'Closed By', value: closingData.closed_by },
        { label: 'Start Time', value: startTime.toLocaleString() },
        { label: 'End Time', value: endTime.toLocaleString() },
        { label: 'Total Duration', value: durationStr },
        { label: 'Total Orders', value: `${closingData.total_orders} ${(closingData.min_slip && closingData.max_slip) ? `(${closingData.min_slip}-${closingData.max_slip})` : ''}` },
        { label: 'Total Sales Since Last Close', value: `${CURRENCY}${Number(closingData.total_sales).toFixed(2)}` },
      ]);
      setSuccessMessage(true);
      setTimeout(() => {
        onClose();
        setSuccessMessage(false);
      }, 2000);
    }
  };

  const handleConfirmOnly = async () => {
    const success = await handleCloseDaily();
    if (success) {
      setSuccessMessage(true);
      setTimeout(() => {
        onClose();
        setSuccessMessage(false);
      }, 2000);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ maxWidth: 500, background: 'var(--surface, #ffffff)', padding: '24px', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
        {successMessage ? (
          <div style={{ textAlign: 'center', padding: '40px 20px' }}>
            <div style={{ width: '60px', height: '60px', borderRadius: '50%', background: '#4BB543', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px auto' }}>
              <svg width="30" height="30" fill="none" stroke="currentColor" strokeWidth="4" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg>
            </div>
            <h2 style={{ color: '#4BB543', marginBottom: '10px' }}>Daily Closed Successfully!</h2>
            <p style={{ color: 'var(--text-secondary)' }}>Closing modal...</p>
          </div>
        ) : (
          <>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0 }}>Daily Close</h2>
              <button onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
            </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {loading ? (
            <p>Loading daily data...</p>
          ) : closingData ? (
            <>
              <div style={{ background: 'var(--surface-color)', padding: 15, borderRadius: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 15 }}>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Closed By</div>
                  <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{closingData.closed_by}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Last Close</div>
                  <div style={{ fontWeight: 600 }}>{new Date(closingData.start_time).toLocaleString()}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Orders</div>
                  <div style={{ fontWeight: 600 }}>
                    {closingData.total_orders} 
                    {(closingData.min_slip && closingData.max_slip) ? ` (${closingData.min_slip}-${closingData.max_slip})` : ''}
                  </div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Sales Since Last Close</div>
                  <div style={{ fontWeight: 600, fontSize: 18, color: 'var(--primary-color)' }}>{CURRENCY}{Number(closingData.total_sales).toFixed(2)}</div>
                </div>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Performing a daily close will reset the order slip numbers to 1. Hold payments and pending orders are not deleted.
              </p>
            </>
          ) : (
            <p>Could not load data.</p>
          )}
        </div>
        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleConfirmAndPrint} disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Printer size={16} /> Confirm & Print</button>
          <button className="btn btn-primary" onClick={handleConfirmOnly} disabled={loading}>Confirm Only</button>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
