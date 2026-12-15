import { jsonResponse, requireAdmin, requireFamily } from '../../_lib/auth';
import type { Env } from '../../_lib/types';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const [familyAuthenticated, adminAuthenticated] = await Promise.all([
    requireFamily(context.request, context.env),
    requireAdmin(context.request, context.env),
  ]);

  return jsonResponse({
    cloudMode: true,
    familyAuthenticated,
    adminAuthenticated,
    youtubeKeyConfigured: Boolean(context.env.YOUTUBE_API_KEY?.trim()),
  });
};
