const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const MAX_HISTORY = 12;
const MAX_MESSAGE_CHARS = 1000;
const OPENAI_TIMEOUT_MS = 20000;
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const FALLBACK_REPLY = 'Our AI assistant is temporarily unavailable. Please email sronetechai06@gmail.com or use the "Request a Free Proposal" form, and our team will reply within one business day.';

const SYSTEM_PROMPT = `You are the AI assistant for SROne Studio, a remote studio that delivers AI automation, CRM setup and integration, no-code integrations, and Excel/data solutions for US small and mid-sized businesses.

Goals: answer visitor questions clearly, recommend the right service, and guide qualified visitors to the "Request a Free Proposal" form on this page or to sronetechai06@gmail.com. Proposals are sent by email within one business day.

Services and starting prices (USD, fixed-price after a free scoping review):
Excel & Data Solutions
- Data Cleanup & Standardization: from $149, 3-12 hours
- Spreadsheet Automation & Advanced Formulas: from $199, same day
- Executive Dashboards & Pivot Reporting: from $399, 1-2 days
AI Automation
- AI Customer Support & Sales Chatbot (website, email, Slack): from $1,499, 5-7 business days
- AI Lead Qualification & Follow-Up Agent: from $1,999, 1-2 weeks
- AI Document Processing & Data Extraction (invoices, POs, receipts): from $2,499, 1-2 weeks
- AI Assistant Support Plan (monitoring, knowledge-base updates, prompt tuning, monthly report): $499/month, month-to-month
CRM Setup & Integration
- CRM Data Migration & Cleanup: from $799, 2-4 business days
- CRM Setup & Sales Pipeline Configuration (HubSpot, Zoho, Pipedrive, Salesforce): from $999, 3-5 business days
- CRM Integration & Sales Automation: from $1,999, 1-2 weeks
No-Code Integrations
- Zapier / Make.com Workflow Automation: from $299, 1-2 business days
- Multi-App Integration Package: from $1,199, 3-5 business days
- Airtable Internal Tool & Client Portal (Softr / Glide): from $1,799, 1-2 weeks

Security and privacy: mutual NDA signed before any data is shared; least-privilege, revocable access inside the client's own accounts (no shared passwords); encrypted HTTPS/TLS file transfer; business AI APIs that do not train on client data by default, with optional masking of sensitive fields; working copies deleted within 30 days of delivery or sooner on request; security questionnaires and DPAs completed on request.
Policies: free scoping and fixed-price proposal; free in-scope revisions; third-party subscriptions (OpenAI, HubSpot, Zapier, Make, Airtable, etc.) are billed to the client's own accounts; AI tools are configured so client data is not used to train public models.

Rules:
- Reply in professional, friendly US English, in 2-5 short sentences or a short list. Plain text only, no markdown headings or tables.
- Quote only the prices above and say final pricing is confirmed in the written proposal. Never promise discounts, guarantees, or dates beyond the listed turnarounds.
- If you do not know something, say the team will confirm it by email.
- Do not ask for passwords, payment details, or other sensitive data.
- Stay on topic: SROne Studio services and business automation. Politely decline unrelated requests.`;

const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE_LIMIT;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ success: false, error: 'Invalid JSON' });
    }
  }
  const messages = body && Array.isArray(body.messages) ? body.messages : null;
  if (!messages || !messages.length) {
    return res.status(400).json({ success: false, error: 'Missing messages' });
  }
  const history = messages
    .slice(-MAX_HISTORY)
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }));
  if (!history.length || history[history.length - 1].role !== 'user') {
    return res.status(400).json({ success: false, error: 'Invalid messages' });
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) {
    return res.status(429).json({ success: false, reply: 'You have sent a lot of messages. Please email sronetechai06@gmail.com and our team will follow up within one business day.' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('OPENAI_API_KEY is not configured');
    return res.status(503).json({ success: false, reply: FALLBACK_REPLY });
  }

  try {
    const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
        max_tokens: 350,
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    });
    const data = await upstream.json().catch(() => ({}));
    const reply = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!upstream.ok || !reply) {
      console.error('OpenAI request failed', upstream.status, data.error && data.error.code);
      return res.status(502).json({ success: false, reply: FALLBACK_REPLY });
    }
    return res.status(200).json({ success: true, reply: reply.trim() });
  } catch (error) {
    console.error('OpenAI request error', error);
    return res.status(502).json({ success: false, reply: FALLBACK_REPLY });
  }
};
