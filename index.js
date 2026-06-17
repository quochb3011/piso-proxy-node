const http = require('http');
const https = require('https');
const { URL } = require('url');

// Render sẽ tự động cấp một cổng mạng qua biến môi trường process.env.PORT
const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  const method = req.method;

  // 🚀 GET METHOD: Kiểm tra IP Outbound của Render
  if (method === 'GET') {
    https.get('https://icanhazip.com', (ipRes) => {
      let data = '';
      ipRes.on('data', (chunk) => data += chunk);
      ipRes.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          message: "Render Node.js Proxy đang chạy cực tốt!",
          server_outbound_ip: data.trim(),
          note: "IP tĩnh, sạch từ cụm server Render."
        }, null, 2));
      });
    }).on('error', (err) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    });
    return;
  }

  // 🛑 POST METHOD: Nhận lệnh cào từ C#
  if (method !== 'POST') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  let bodyChunks = [];
  req.on('data', chunk => bodyChunks.push(chunk));
  req.on('end', () => {
    try {
      const payload = JSON.parse(Buffer.concat(bodyChunks).toString());
      const targetUrl = payload.url;
      const targetMethod = (payload.method || 'GET').toUpperCase();
      const targetHeaders = payload.headers || {};
      const targetBody = payload.body || null;

      if (!targetUrl) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: "Missing Target URL" }));
        return;
      }

      const parsedUrl = new URL(targetUrl);
      const clientModule = parsedUrl.protocol === 'https:' ? https : http;

      const options = {
        hostname: parsedUrl.hostname,
        path: parsedUrl.pathname + parsedUrl.search,
        method: targetMethod,
        headers: {
          ...targetHeaders,
          'Accept-Encoding': 'gzip, deflate, br' // Ép nhận nén tiết kiệm băng thông
        }
      };

      const googleReq = clientModule.request(options, (googleRes) => {
        const responseHeaders = {
          'Content-Type': googleRes.headers['content-type'] || 'text/plain; charset=utf-8',
          'X-Accel-Buffering': 'no' // Tắt đệm trên Render (Bắt buộc để Stream chạy luôn)
        };

        if (googleRes.headers['content-encoding']) {
          responseHeaders['content-encoding'] = googleRes.headers['content-encoding'];
        }
        
        // Chuyển tiếp mã HTTP thực tế sang X-Google-Status
        responseHeaders['X-Google-Status'] = googleRes.statusCode.toString();

        res.writeHead(200, responseHeaders);

        // 🔥 STREAMING: Tuồn thẳng data từ Google về C# theo thời gian thực
        googleRes.pipe(res);
      });

      googleReq.on('error', (err) => {
        res.writeHead(500);
        res.end("Node.js Proxy Error: " + err.message);
      });

      if (targetBody && targetMethod !== 'GET' && targetMethod !== 'HEAD') {
        googleReq.write(targetBody);
      }
      googleReq.end();

    } catch (err) {
      res.writeHead(500);
      res.end("JSON Parse Error: " + err.message);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Proxy server is running on port ${PORT}`);
});