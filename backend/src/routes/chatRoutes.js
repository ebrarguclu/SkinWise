const express = require('express');
const { MAX_FILE_BYTES } = require('../lib/chatFiles');
const chat = require('../controllers/chatController');

// Live chat (Madde 13). Sozlesme: docs/chat-api.md
const router = express.Router();
router.use(chat.chatCaller); // giris yapmis kullanici (token) ya da misafir (X-Guest-Token)

// Temsilci (support_agent)
router.get('/queue', chat.agentOnly, chat.getQueue);
router.get('/conversations', chat.agentOnly, chat.getMyChats);
router.post('/conversations/:id/claim', chat.agentOnly, chat.claimConversation);
router.post('/conversations/:id/close', chat.agentOnly, chat.closeConversation);
router.get('/conversations/:id/customer', chat.agentOnly, chat.getCustomerContext); // profil, sepet, siparis, wishlist

// Musteri, misafir ve temsilci
router.post('/conversations', chat.startConversation);
router.get('/conversations/:id', chat.getConversation);
router.get('/conversations/:id/messages', chat.getMessages);
router.post('/conversations/:id/messages', chat.sendMessage);
// Dosya eki (PDF, resim, video): istek govdesi dosyanin kendisi (Madde 13)
router.post('/conversations/:id/attachments',
  express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
  chat.uploadAttachment);
router.get('/conversations/:id/messages/:messageId/attachment', chat.downloadAttachment);

module.exports = router;
