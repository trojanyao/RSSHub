import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildEpisodeItems, extractEpisodeUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: '/model/:slug',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/5kporn/model/lalie-fox',
    parameters: {
        slug: 'Model slug from `www.5kporn.com/models/:slug`, e.g. `lalie-fox`',
    },
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        supportRadar: true,
        nsfw: true,
    },
    radar: [
        {
            source: ['www.5kporn.com/models/:slug'],
            target: '/model/:slug',
        },
    ],
    name: 'Model Episodes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const slug = ctx.req.param('slug');
    if (!slug || !/^[\w-]+$/.test(slug)) {
        throw new InvalidParameterError(`Invalid model slug: ${slug ?? ''}`);
    }

    const limit = getRouteLimit(ctx, 12);
    const modelUrl = `${SITE_URL}/models/${slug}`;
    const html = await ofetch<string>(modelUrl);
    const { pageTitle, episodeUrls } = extractEpisodeUrls(html, limit);
    const items = await buildEpisodeItems(episodeUrls);

    return {
        title: `${pageTitle || slug} - 5Kporn`,
        link: modelUrl,
        language: 'en',
        item: items,
    };
}
