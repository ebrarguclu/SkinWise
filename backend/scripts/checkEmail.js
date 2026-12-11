// Checks the SMTP settings in backend/.env and sends one test email.
// Usage: npm run email:check -- you@example.com
require('dotenv').config();
const nodemailer = require('nodemailer');
const { isEmailConfigured, smtpOptions, sendMail } = require('../src/lib/mailer');

async function main() {
  const to = process.argv[2] || process.env.SMTP_USER;
  if (!isEmailConfigured()) {
    console.error('Email is not set up: fill in SMTP_HOST, SMTP_USER and SMTP_PASS in backend/.env (see .env.example).');
    process.exit(1);
  }
  const options = smtpOptions();
  console.log(`Connecting to ${options.host}:${options.port} as ${options.auth.user} ...`);
  try {
    await nodemailer.createTransport(options).verify();
    console.log('Login OK.');
    await sendMail({
      to,
      subject: 'SkinWise test email',
      text: 'Email works. Invoices, discount and refund emails will now be sent.',
    });
    console.log(`Test email sent to ${to}. Check the inbox (and the spam folder).`);
  } catch (error) {
    console.error(`Failed: ${error.message}`);
    if (error.code === 'EAUTH') {
      console.error('Gmail refused the login. Use a 16-letter app password, not your normal password, and turn on 2-Step Verification first.');
    }
    process.exit(1);
  }
}

main();
