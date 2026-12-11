require('dotenv').config();   // .env'deki bilgileri en başta yükle
const http = require('http');
const app = require('./app');
const { attachChatSocket } = require('./realtime/chatSocket');
const { checkEnv } = require('./config/checkEnv');
const { isEmailConfigured } = require('./lib/mailer');

// Yanlis anahtar gibi ayar hatalarini sunucu acilirken goster
for (const problem of checkEnv(process.env)) {
  console.warn(`⚠️  ${problem}`);
}
// Invoices, discount and refund emails need SMTP settings (see .env.example)
if (!isEmailConfigured()) {
  console.warn('⚠️  Email is not set up (SMTP_HOST, SMTP_USER, SMTP_PASS in backend/.env): no invoice, discount or refund emails will be sent.');
}

const PORT = process.env.PORT || 5001;
// Ayni port uzerinde hem REST API hem de canli sohbet icin Socket.IO calisir (DP-77)
const server = http.createServer(app);
attachChatSocket(server);
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
