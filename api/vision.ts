import { handleChatOrVisionRequest } from '../server/routes/handlers.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' });
    return;
  }
  const result = await handleChatOrVisionRequest(req.headers?.authorization, req.body, true);
  res.status(result.status).json(result.body);
}
