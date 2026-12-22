/**
 * 4-tier Telegram notification policy (#33):
 * - EDITOR_DM: Editor action needed or deploy/rollback result (with deep link)
 * - DEV_URGENT: WAITING_DEV_APPROVAL, ESCALATED, 3x build/test failure, auto-rollback, restart abort
 * - DEV_INFO: Path 2 non-destructive auto-deploy complete (1-line summary)
 * - SILENT: Path 0/1 normal auto-deploy complete (audit log only)
 */

export class TelegramNotifier {
  constructor({
    botToken = process.env.TELEGRAM_BOT_TOKEN || '',
    editorChatId = process.env.TELEGRAM_EDITOR_CHAT_ID || '',
    devChatId = process.env.TELEGRAM_DEV_CHAT_ID || '',
    publicUrl = process.env.STUDIO_PUBLIC_URL || 'https://studio.twiiiins.com'
  } = {}) {
    this.botToken = botToken;
    this.editorChatId = editorChatId;
    this.devChatId = devChatId;
    this.publicUrl = publicUrl.replace(/\/$/, '');
    this.sentLog = [];
  }

  async send(tier, { jobId, title, body }) {
    if (tier === 'SILENT') return { delivered: false, tier, skipped: true };

    const chatId = tier === 'EDITOR_DM' ? this.editorChatId : this.devChatId;
    const deepLink = jobId ? `${this.publicUrl}/?job=${encodeURIComponent(jobId)}` : this.publicUrl;
    const text = `[Twiiiins Studio] ${title}\n${body}\n${deepLink}`;
    const entry = { at: new Date().toISOString(), tier, chatId: chatId || 'unconfigured', text };
    this.sentLog.push(entry);

    if (!this.botToken || !chatId) {
      return { delivered: false, tier, localLogged: true, entry };
    }

    const res = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true
      })
    });
    return { delivered: res.ok, tier, status: res.status };
  }
}
