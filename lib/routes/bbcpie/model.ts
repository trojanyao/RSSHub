import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';
import { getRouteLimit } from '@/utils/route-limit';

import { buildVideoItems, extractVideoPaths, SITE_URL } from './utils';

export const route: Route = {
    path: '/model/:slug',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/bbcpie/model/skylar-valentine',
    parameters: {
        slug: 'Model slug from `bbcpie.com/models/:slug`, e.g. `skylar-valentine`',
    },
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        nsfw: true,
    },
    radar: [
        {
            source: ['bbcpie.com/models/:slug'],
            target: '/model/:slug',
        },
    ],
    name: 'Model Videos',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const slug = ctx.req.param('slug');
    if (!slug || !/^[\w-]+$/.test(slug)) {
        throw new InvalidParameterError(`Invalid model slug: ${slug ?? ''}`);
    }

    const limit = getRouteLimit(ctx, 20);
    const modelUrl = `${SITE_URL}/models/${slug}`;
    const html = await ofetch(modelUrl);
    const { pageTitle, videoPaths } = extractVideoPaths(html, limit);
    const items = await buildVideoItems(videoPaths);

    return {
        title: `${pageTitle || slug} - BBC Pie`,
        link: modelUrl,
        language: 'en',
        item: items,
    };
}
