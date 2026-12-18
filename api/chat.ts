import { handleChatOrVisionRequest } from '../server/routes/handlers.ts';

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' });
    return;
  }
  const result = await handleChatOrVisionRequest(req.headers?.authorization, req.body, false);
  res.status(result.status).json(result.body);
}
