const express = require('express');
const cors = require('cors');
const http = require('http');
const https = require('https');
const { URL } = require('url');

const app = express();
const PORT = process.env.PORT || 5175;

app.use(cors());
app.use(express.static(__dirname));

function isPrivateHost(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local')) return true;
  const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(lower);
  if (!isIpv4) return false;
  const parts = lower.split('.').map(Number);
  if (parts[0] === 10) return true;
  if (parts[0] === 127) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

app.get('/proxy', (req, res) => {
  const target = req.query.url;
  if (!target) {
    return res.status(400).send('Missing url parameter');
  }

  let targetUrl;
  try {
    targetUrl = new URL(target);
  } catch (error) {
    return res.status(400).send('Invalid url');
  }

  if (!['http:', 'https:'].includes(targetUrl.protocol)) {
    return res.status(400).send('Unsupported protocol');
  }

  if (isPrivateHost(targetUrl.hostname)) {
    return res.status(403).send('Private hosts are blocked');
  }

  const options = {
    hostname: targetUrl.hostname,
    port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
    path: targetUrl.pathname + targetUrl.search,
    method: 'GET',
    headers: {
      'User-Agent': 'LiveTVProxy/1.0',
      'Accept': '*/*'
    },
    timeout: 30000
  };

  const protocol = targetUrl.protocol === 'https:' ? https : http;
  const proxyReq = protocol.request(options, (proxyRes) => {
    res.status(proxyRes.statusCode);
    proxyRes.headers && Object.keys(proxyRes.headers).forEach((key) => {
      if (key.toLowerCase() !== 'content-encoding' && key.toLowerCase() !== 'content-length' && key.toLowerCase() !== 'transfer-encoding') {
        res.setHeader(key, proxyRes.headers[key]);
      }
    });

    proxyRes.pipe(res);
  });

  proxyReq.on('error', (error) => {
    console.error('Proxy error:', error.message);
    res.status(502).send('Proxy error: ' + error.message);
  });

  proxyReq.on('timeout', () => {
    proxyReq.destroy();
    res.status(504).send('Proxy timeout');
  });

  proxyReq.end();
});

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

app.get('/', (req, res) => {
  res.sendFile(`${__dirname}/index.html`);
});

app.listen(PORT, () => {
  console.log(`Proxy running on http://localhost:${PORT}/`);
  console.log(`Load playlist at http://localhost:${PORT}/proxy?url=<encoded-url>`);
});
