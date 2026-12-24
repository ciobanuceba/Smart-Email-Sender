# Smart Email Sender

Responsive SMTP email sender.

Set Render environment variables: ADMIN_KEY, SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, REPLY_TO. MAIL_FROM must be a sender identity authorized by the mail provider. For Gmail SMTP, use a Google App Password. A Render subdomain is website hosting, not an email domain. Attachments: maximum 5 files, 10 MB each. Messages and attachments are not stored.