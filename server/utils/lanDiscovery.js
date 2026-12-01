const os = require('os');
const dgram = require('dgram');

function getLanIPv4Addresses() {
  const nets = os.networkInterfaces();
  const addrs = [];
  for (const name of Object.keys(nets)) {
    // Skip common virtual/loopback adapters
    if (/virtual|vmware|vbox|vethernet|wsl|hyper-v|bluetooth/i.test(name)) continue;
    for (const net of nets[name] || []) {
      const familyV4 = net.family === 'IPv4' || net.family === 4;
      if (familyV4 && !net.internal && !net.address.startsWith('169.254.')) {
        addrs.push({
          iface: name,
          address: net.address,
          netmask: net.netmask
        });
      }
    }
  }
  // Prefer typical private LAN subnets (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  addrs.sort((a, b) => {
    const score = (ip) => (ip.startsWith('192.168.') ? 3 : ip.startsWith('10.') ? 2 : 1);
    return score(b.address) - score(a.address);
  });
  return addrs;
}

function getMdnsHostname() {
  const clean = os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'saucybite-pos';
  return `${clean}.local`;
}

function encodeDnsName(name) {
  const parts = name.split('.').filter(Boolean);
  const bufs = parts.map((p) => {
    const b = Buffer.from(p, 'utf8');
    return Buffer.concat([Buffer.from([b.length]), b]);
  });
  return Buffer.concat([...bufs, Buffer.from([0])]);
}

function startMdnsResponder() {
  const mdnsHost = getMdnsHostname();
  try {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => {
      // Non-fatal: Windows 10/11 / macOS often already answer <hostname>.local on port 5353
      try { socket.close(); } catch (_) {}
    });
    socket.on('message', (msg, rinfo) => {
      try {
        if (msg.length < 12) return;
        const flags = msg.readUInt16BE(2);
        if ((flags & 0x8000) !== 0) return; // Ignore responses
        const qdcount = msg.readUInt16BE(4);
        if (qdcount < 1) return;

        // Parse first question QNAME
        let offset = 12;
        const labels = [];
        while (offset < msg.length && msg[offset] !== 0) {
          const len = msg[offset];
          if (len > 63 || offset + 1 + len > msg.length) return;
          labels.push(msg.slice(offset + 1, offset + 1 + len).toString('utf8'));
          offset += 1 + len;
        }
        const qname = labels.join('.').toLowerCase();
        if (qname !== mdnsHost) return;

        const addrs = getLanIPv4Addresses();
        if (!addrs.length) return;
        const ipParts = addrs[0].address.split('.').map(Number);
        if (ipParts.length !== 4) return;

        const nameBuf = encodeDnsName(mdnsHost);
        const header = Buffer.alloc(12);
        header.writeUInt16BE(0, 0);
        header.writeUInt16BE(0x8400, 2); // Standard query response, authoritative
        header.writeUInt16BE(0, 4);
        header.writeUInt16BE(1, 6); // 1 answer
        header.writeUInt16BE(0, 8);
        header.writeUInt16BE(0, 10);

        const rrMeta = Buffer.alloc(10);
        rrMeta.writeUInt16BE(1, 0);      // Type A
        rrMeta.writeUInt16BE(0x8001, 2); // Class IN, cache flush
        rrMeta.writeUInt32BE(120, 4);    // TTL 120s
        rrMeta.writeUInt16BE(4, 8);      // RDLENGTH 4
        const rdata = Buffer.from(ipParts);

        const packet = Buffer.concat([header, nameBuf, rrMeta, rdata]);
        socket.send(packet, 0, packet.length, rinfo.port === 5353 ? 5353 : rinfo.port, rinfo.port === 5353 ? '224.0.0.251' : rinfo.address);
      } catch (_) {}
    });

    socket.bind(5353, () => {
      try { socket.addMembership('224.0.0.251'); } catch (_) {}
    });
    return socket;
  } catch (_) {
    return null;
  }
}

module.exports = {
  getLanIPv4Addresses,
  getMdnsHostname,
  startMdnsResponder
};
