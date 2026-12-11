// Email sending (Jira DP-57). The account details come only from .env,
// which is in .gitignore, so passwords are never committed. See .env.example.
const nodemailer = require('nodemailer');

const REQUIRED = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];

// true when all SMTP settings needed to send email are filled in
function isEmailConfigured(env = process.env) {
  return REQUIRED.every((key) => typeof env[key] === 'string' && env[key].trim() !== '');
}

// Nodemailer settings built from .env. Port 465 uses SSL; 587 (or anything else) uses STARTTLS.
function smtpOptions(env = process.env) {
  const port = Number(env.SMTP_PORT) || 465;
  return {
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    // Gmail shows app passwords in groups of four ("abcd efgh ..."); the spaces are not part of it
    auth: { user: env.SMTP_USER, pass: String(env.SMTP_PASS || '').replace(/\s+/g, '') },
    // Give up quickly if the mail server does not answer, so checkout never hangs
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  };
}

// "SkinWise <skinwise.team@gmail.com>". Falls back to the SMTP user.
function fromAddress(env = process.env) {
  return env.MAIL_FROM && env.MAIL_FROM.trim() ? env.MAIL_FROM.trim() : `SkinWise <${env.SMTP_USER}>`;
}

let transport = null;
function getTransport() {
  if (!transport) transport = nodemailer.createTransport(smtpOptions());
  return transport;
}

// Sends one email. Throws if email is not set up or the mail server refuses it.
async function sendMail({ to, subject, text, html, attachments }) {
  if (!isEmailConfigured()) {
    const error = new Error('Email is not configured: fill in SMTP_HOST, SMTP_USER and SMTP_PASS in backend/.env');
    error.code = 'EMAIL_NOT_CONFIGURED';
    throw error;
  }
  return getTransport().sendMail({ from: fromAddress(), to, subject, text, html, attachments });
}

// Only for tests: forget the cached transport so new settings are used
function resetTransport() {
  transport = null;
}

module.exports = { isEmailConfigured, smtpOptions, fromAddress, sendMail, resetTransport };
