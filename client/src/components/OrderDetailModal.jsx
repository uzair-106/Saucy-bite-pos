import { useState, useEffect } from 'react'
import { Printer, X, Edit } from 'lucide-react'
import axios from 'axios'
import { CURRENCY } from '../config'
import {
  BRAND_LOGO as logo,
  BRAND_NAME,
  BRAND_RECEIPT_FOOTER,
  BRAND_PHONE_DISPLAY,
  BRAND_PHONE_DISPLAY1
} from '../branding'

export default function OrderDetailModal({ order, onClose, onEdit }) {
  const [fullOrder, setFullOrder] = useState(order)
  const [loading, setLoading] = useState(!order?.items)

  const [posSettings, setPosSettings] = useState(() => {
    try {
      const s = localStorage.getItem('pos_discount_settings')
      return s ? JSON.parse(s) : {}
    } catch {
      return {}
    }
  })
  const [printSlipSettings, setPrintSlipSettings] = useState(() => {
    try {
      const s = localStorage.getItem('print_slip_settings')
      return s ? JSON.parse(s) : {}
    } catch {
      return {}
    }
  })
  const showSlipNum = posSettings?.enableSlipNumber !== false

  useEffect(() => {
    axios.get('/api/settings/pos_discount')
      .then(res => {
        if (res.data?.value) {
          setPosSettings(res.data.value)
          localStorage.setItem('pos_discount_settings', JSON.stringify(res.data.value))
        }
      })
      .catch(err => console.error(err))

    axios.get('/api/settings/print_slip_settings')
      .then(res => {
        if (res.data?.value) {
          setPrintSlipSettings(res.data.value)
          localStorage.setItem('print_slip_settings', JSON.stringify(res.data.value))
        }
      })
      .catch(err => console.error(err))
  }, [])

  useEffect(() => {
    if (order && !order.items) {
      setLoading(true)
      axios.get(`/api/orders/${order.id}`)
        .then(res => {
          setFullOrder(res.data)
          setLoading(false)
        })
        .catch(err => {
          console.error(err)
          setLoading(false)
        })
    } else {
      setFullOrder(order)
    }
  }, [order])

  if (!order || loading) return (
    <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) onClose() }}>
      <div className="modal" style={{ maxWidth: 400, padding: 20, textAlign: 'center' }}>
        Loading order details...
      </div>
    </div>
  )

  const handlePrint = () => {
    const now = new Date(fullOrder.created_at)
    const itemRows = fullOrder.items.map((item, index) => `
      <div class="row">
        <span class="item-name">${index + 1}. ${item.item_name}</span>
        <span class="item-qty">${item.qty}</span>
        <span class="item-price">${CURRENCY}${parseFloat(item.unit_price * item.qty).toFixed(2)}</span>
      </div>`).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${BRAND_NAME} Receipt</title>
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
    h2 { font-size: 14px; font-weight: bold; margin-bottom: 4px; }
    .sub { font-size: 11px; color: #000; margin-bottom: 2px; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; padding: 2px 0; font-size: 12px; }
    .item-name { flex: 2; margin-right: 2px; word-break: break-word; }
    .item-qty { width: 30px; text-align: center; margin-right: 2px; }
    .item-price { flex: 1.2; text-align: right; white-space: nowrap; overflow: hidden; }
    .total-row { display: flex; justify-content: space-between; padding: 2px 0; }
    .grand { font-size: 16px; font-weight: bold; border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 4px 0; margin: 4px 0; }
    .footer { margin-top: 8px; font-size: 11px; color: #000; }
    .dotted { border-top: 1px dotted #000; margin: 6px 0; }
  </style>
</head>
<body>
  <div class="center">
    ${printSlipSettings?.show_logo !== false ? `<img src="${logo}" style="width: 50%; max-height: 90px; object-fit: contain; margin-top: 1px; margin-bottom: 2px;" />` : ''}
    ${printSlipSettings?.show_name_top !== false ? `<div style="font-size: 16px; font-weight: 900; letter-spacing: 0.5px; margin-bottom: 2px;">${printSlipSettings?.restaurant_name || BRAND_NAME}</div>` : ''}
    ${printSlipSettings?.show_tagline && printSlipSettings?.restaurant_tagline ? `<div style="font-size: 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 2px;">${printSlipSettings.restaurant_tagline}</div>` : ''}
    ${printSlipSettings?.show_opening_time && printSlipSettings?.opening_time ? `<p class="sub">Open: ${printSlipSettings.opening_time}</p>` : ''}
    ${printSlipSettings?.show_address_top && printSlipSettings?.restaurant_address ? `<p class="sub">${printSlipSettings.restaurant_address}</p>` : ''}
    ${showSlipNum ? `
    <div style="margin: 4px 0; font-size: 18px; font-weight: 900;">
      Order #${order.slip_number || order.id}
    </div>
    ` : ''}
    ${order.order_type === 'Dine-in' && order.table_number ? `<div style="font-size: 16px; font-weight: 900; margin-bottom: 2px;">Table: ${order.table_number}</div>` : ''}
    <p class="sub" style="margin-bottom: 2px;">${now.toLocaleDateString()} ${now.toLocaleTimeString()}</p>
    <div style="font-size: 12px; font-weight: bold; margin-top: 2px; margin-bottom: 2px; text-transform: uppercase;">
      ${order.order_type}
    </div>
  </div>
  ${order.customer_name || order.customer_phone || order.customer_address || order.order_taker || order.delivery_boy || order.order_note ? `
  <div class="divider"></div>
  <div style="text-align: left; font-size: 11px;">
    ${order.customer_name ? `<p style="margin: 2px 0;"><strong>Customer:</strong> ${order.customer_name}</p>` : ''}
    ${order.customer_phone ? `<p style="margin: 2px 0;"><strong>Phone:</strong> ${order.customer_phone}</p>` : ''}
    ${order.customer_address ? `<p style="margin: 2px 0;"><strong>Address:</strong> ${order.customer_address}</p>` : ''}
    ${order.order_taker ? `<p style="margin: 2px 0;"><strong>Order Taker:</strong> ${order.order_taker}</p>` : ''}
    ${order.delivery_boy ? `<p style="margin: 2px 0;"><strong>Delivery Boy:</strong> ${order.delivery_boy}</p>` : ''}
    ${order.order_note ? `<p style="margin: 2px 0;"><strong>Notes:</strong> ${order.order_note}</p>` : ''}
  </div>
  ` : ''}
  <div class="divider"></div>
  <div class="row" style="font-weight:bold;">
    <span class="item-name">Item</span>
    <span class="item-qty">QTY</span>
    <span class="item-price">Amount</span>
  </div>
  <div class="divider"></div>
  ${itemRows}
  <div class="divider"></div>
  <div class="total-row"><span>Total Items</span><span>${order.items.reduce((s, c) => s + c.qty, 0)}</span></div>
  <div class="total-row"><span>Subtotal</span><span>${CURRENCY}${parseFloat(order.subtotal).toFixed(2)}</span></div>
  ${parseFloat(order.discount || 0) > 0 ? `<div class="total-row"><span>Discount ${parseFloat(order.subtotal || 0) > 0 ? `(${parseFloat(((parseFloat(order.discount) / parseFloat(order.subtotal)) * 100).toFixed(2))}%)` : ''}</span><span>-${CURRENCY}${parseFloat(order.discount).toFixed(2)}</span></div>` : ''}
  <div class="total-row grand"><span>TOTAL</span><span>${CURRENCY}${parseFloat(order.grand_total).toFixed(2)}</span></div>
  <div class="total-row"><span>Payment Status</span><span>${order.status}</span></div>
  <div class="dotted"></div>
  <div class="center footer">
    <p>Thank you for your order!</p>
    <p>Come back soon 🍕</p>
    ${printSlipSettings?.show_name_bottom !== false && printSlipSettings?.restaurant_name ? `<p style="margin-top: 4px; font-weight: bold;">${printSlipSettings.restaurant_name}</p>` : ''}
    ${printSlipSettings?.show_address_bottom && printSlipSettings?.restaurant_address ? `<p class="sub">${printSlipSettings.restaurant_address}</p>` : ''}
    ${printSlipSettings?.show_contact_number && printSlipSettings?.restaurant_phone ? `<p class="sub">Tel: ${printSlipSettings.restaurant_phone}</p>` : ''}
    ${printSlipSettings?.show_additional_contact && printSlipSettings?.additional_contact ? `<p class="sub">Mobile: ${printSlipSettings.additional_contact}</p>` : ''}
    ${(printSlipSettings?.show_company_website || printSlipSettings?.show_company_phone) ? `
      <div style="margin-top: 8px; padding-top: 4px; border-top: 1px dotted #888; font-size: 10px; color: #444;">
        ${printSlipSettings.show_company_website && printSlipSettings.company_website ? `<div>Powered by: ${printSlipSettings.company_website}</div>` : ''}
        ${printSlipSettings.show_company_phone && printSlipSettings.company_phone ? `<div>Support: ${printSlipSettings.company_phone}</div>` : ''}
      </div>
    ` : ''}
  </div>
</body>
</html>`

    // Check printer connection mode
    let printerCfg = { printer_type: 'usb' }
    try {
      const savedP = localStorage.getItem('printer_settings')
      if (savedP) printerCfg = JSON.parse(savedP)
    } catch (e) {}

    const triggerIframePrint = () => {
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
        }, 500);
      } catch (err) {
        console.warn('Iframe printing failed:', err);
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }
    };

    if (printerCfg.printer_type === 'network' && printerCfg.printer_ip) {
      const rawLines = []
      const center = (str) => ' '.repeat(Math.max(0, Math.floor((32 - str.length) / 2))) + str
      const row = (l, r) => l + ' '.repeat(Math.max(1, 32 - l.length - r.length)) + r

      if (printSlipSettings?.show_name_top !== false) rawLines.push(center(printSlipSettings?.restaurant_name || BRAND_NAME))
      if (printSlipSettings?.show_tagline && printSlipSettings?.restaurant_tagline) rawLines.push(center(printSlipSettings.restaurant_tagline))
      if (printSlipSettings?.show_opening_time && printSlipSettings?.opening_time) rawLines.push(center('Open: ' + printSlipSettings.opening_time))
      if (printSlipSettings?.show_address_top && printSlipSettings?.restaurant_address) rawLines.push(center(printSlipSettings.restaurant_address))
      rawLines.push('-'.repeat(32))
      rawLines.push(row('Order #' + (order.slip_number || order.id), order.order_type || ''))
      if (order.table_number) rawLines.push('Table: ' + order.table_number)
      rawLines.push(now.toLocaleDateString() + ' ' + now.toLocaleTimeString())
      if (order.customer_name) rawLines.push('Customer: ' + order.customer_name)
      if (order.customer_phone) rawLines.push('Phone: ' + order.customer_phone)
      rawLines.push('-'.repeat(32))
      rawLines.push(row('Item', 'Qty   Amount'))
      rawLines.push('-'.repeat(32))
      fullOrder.items.forEach((it, idx) => {
        const iName = `${idx + 1}. ${it.item_name}`.slice(0, 18)
        const iAmt = `${it.qty}  ${parseFloat(it.unit_price * it.qty).toFixed(0)}`
        rawLines.push(row(iName, iAmt))
      })
      rawLines.push('-'.repeat(32))
      rawLines.push(row('Subtotal:', CURRENCY + parseFloat(order.subtotal).toFixed(2)))
      if (parseFloat(order.discount || 0) > 0) rawLines.push(row('Discount:', '-' + CURRENCY + parseFloat(order.discount).toFixed(2)))
      rawLines.push(row('TOTAL:', CURRENCY + parseFloat(order.grand_total).toFixed(2)))
      rawLines.push(row('Payment:', order.status || 'Paid'))
      rawLines.push('-'.repeat(32))
      rawLines.push(center('Thank you for your order!'))
      if (printSlipSettings?.show_name_bottom !== false && printSlipSettings?.restaurant_name) rawLines.push(center(printSlipSettings.restaurant_name))
      if (printSlipSettings?.show_contact_number && printSlipSettings?.restaurant_phone) rawLines.push(center('Tel: ' + printSlipSettings.restaurant_phone))
      if (printSlipSettings?.show_company_website && printSlipSettings?.company_website) rawLines.push(center(printSlipSettings.company_website))

      axios.post('/api/settings/print/network', {
        ip: printerCfg.printer_ip,
        port: printerCfg.printer_port || 9100,
        text: rawLines.join('\n')
      }).then(() => {
        // Printed successfully
      }).catch(err => {
        console.warn('Network printing failed in modal, falling back to USB print:', err)
        triggerIframePrint()
      })
    } else {
      triggerIframePrint();
    }
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) onClose() }}>
      <div className="modal" style={{ maxWidth: 400, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '95vh' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'white', flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Order Details</h3>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#666' }}><X size={20} /></button>
        </div>

        <div style={{ padding: 20, overflowY: 'auto', background: '#fcfcfc', flex: 1 }}>
          {/* Thermal Style Receipt Content */}
          <div style={{ background: 'white', padding: '2px 20px 6px 5px', boxShadow: '0 4px 12px rgba(0,0,0,0.05)', fontFamily: 'monospace', color: '#333', fontSize: 13, width: '70mm', margin: '0 auto' }}>
            <div style={{ textAlign: 'center', marginBottom: 20 }}>
              {printSlipSettings?.show_logo !== false && (
                <img src={logo} alt="Logo" style={{ width: '50%', maxHeight: 80, objectFit: 'contain', marginTop: 0, marginBottom: 2 }} />
              )}
              {printSlipSettings?.show_name_top !== false && (
                <div style={{ fontSize: 16, fontWeight: 900, marginBottom: 2 }}>{printSlipSettings?.restaurant_name || BRAND_NAME}</div>
              )}
              {printSlipSettings?.show_opening_time && printSlipSettings?.opening_time && (
                <p style={{ margin: '2px 0', fontSize: 11 }}>Open: {printSlipSettings.opening_time}</p>
              )}
              {printSlipSettings?.show_address_top && printSlipSettings?.restaurant_address && (
                <p style={{ margin: '2px 0', fontSize: 11 }}>{printSlipSettings.restaurant_address}</p>
              )}
              {showSlipNum && (
                <div style={{ margin: '4px 0', fontSize: 18, fontWeight: 900 }}>
                  Order #{fullOrder.slip_number || fullOrder.id}
                </div>
              )}
              {fullOrder.order_type === 'Dine-in' && fullOrder.table_number && (
                <div style={{ fontSize: 16, fontWeight: 900, marginBottom: 2 }}>Table: {fullOrder.table_number}</div>
              )}
              <p style={{ margin: '2px 0', fontSize: 11, color: '#666' }}>{new Date(fullOrder.created_at).toLocaleString()}</p>
              <div style={{ fontSize: 12, fontWeight: 'bold', marginTop: 2, marginBottom: 2, textTransform: 'uppercase' }}>
                {fullOrder.order_type}
              </div>
            </div>

            {/* Customer Info */}
            {(fullOrder.customer_name || fullOrder.customer_phone || fullOrder.customer_address || fullOrder.order_taker || fullOrder.delivery_boy || fullOrder.order_note) && (
              <div style={{ marginBottom: 10, borderTop: '1px dashed #ddd', paddingTop: 6 }}>
                {fullOrder.customer_name && <p style={{ margin: '2px 0' }}><b>Customer:</b> {fullOrder.customer_name}</p>}
                {fullOrder.customer_phone && <p style={{ margin: '2px 0' }}><b>Phone:</b> {fullOrder.customer_phone}</p>}
                {fullOrder.customer_address && <p style={{ margin: '2px 0' }}><b>Address:</b> {fullOrder.customer_address}</p>}
                {fullOrder.order_taker && <p style={{ margin: '2px 0' }}><b>Order Taker:</b> {fullOrder.order_taker}</p>}
                {fullOrder.delivery_boy && <p style={{ margin: '2px 0' }}><b>Delivery Boy:</b> {fullOrder.delivery_boy}</p>}
                {fullOrder.order_note && <p style={{ margin: '2px 0' }}><b>Notes:</b> {fullOrder.order_note}</p>}
              </div>
            )}

            <div style={{ borderTop: '1px solid #333', borderBottom: '1px solid #333', padding: '8px 0', display: 'flex', fontWeight: 'bold', marginBottom: 10 }}>
              <span style={{ flex: 2 }}>Item</span>
              <span style={{ width: 30, textAlign: 'center' }}>QTY</span>
              <span style={{ flex: 1.2, textAlign: 'right' }}>Amount</span>
            </div>

            {fullOrder.items?.map((item, i) => (
              <div key={i} style={{ display: 'flex', marginBottom: 8 }}>
                <span style={{ flex: 2, wordBreak: 'break-word' }}>{i + 1}. {item.item_name}</span>
                <span style={{ width: 30, textAlign: 'center' }}>{item.qty}</span>
                <span style={{ flex: 1.2, textAlign: 'right' }}>{CURRENCY}{parseFloat(item.unit_price * item.qty).toFixed(2)}</span>
              </div>
            ))}

            <div style={{ borderTop: '1px dashed #ccc', margin: '15px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <span>Subtotal</span>
              <span>{CURRENCY}{parseFloat(fullOrder.subtotal).toFixed(2)}</span>
            </div>
            {parseFloat(fullOrder.discount || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--red)', marginBottom: 4 }}>
                <span>Discount {parseFloat(fullOrder.subtotal || 0) > 0 ? `(${parseFloat(((parseFloat(fullOrder.discount) / parseFloat(fullOrder.subtotal)) * 100).toFixed(2))}%)` : ''}</span>
                <span>-{CURRENCY}{parseFloat(fullOrder.discount).toFixed(2)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: 16, borderTop: '2px solid #333', marginTop: 10, paddingTop: 10 }}>
              <span>TOTAL</span>
              <span>{CURRENCY}{parseFloat(fullOrder.grand_total).toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: '#666' }}>
              <span>Payment Status</span>
              <span style={{ fontWeight: 'bold', color: fullOrder.status === 'Hold' ? 'orange' : 'green' }}>{fullOrder.status}</span>
            </div>
          </div>
        </div>

        <div style={{ padding: '16px 20px', borderTop: '1px solid var(--surface-2)', display: 'flex', gap: 10, background: 'white' }}>
          {onEdit && (
            <button className="btn btn-primary" onClick={onEdit} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Edit size={18} /> Edit
            </button>
          )}
          <button className="btn btn-primary" onClick={handlePrint} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Printer size={18} /> Print Receipt
          </button>
          <button className="btn btn-secondary" onClick={onClose} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 15px' }} title="Close">
            <X size={18} />
          </button>
        </div>
      </div>
    </div >
  )
}
