import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildSceneItems, extractSceneUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: '/pornstar/:slug',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/dorcelclub/pornstar/clemence-audiard',
    parameters: {
        slug: 'Pornstar slug from `www.dorcelclub.com/en/pornstar/:slug`, e.g. `clemence-audiard`',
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
            source: ['www.dorcelclub.com/en/pornstar/:slug', 'www.dorcelclub.com/fr/pornstar/:slug', 'www.dorcelclub.com/pornstar/:slug'],
            target: '/pornstar/:slug',
        },
    ],
    name: 'Pornstar Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const slug = ctx.req.param('slug');
    if (!slug || !/^[\w-]+$/.test(slug)) {
        throw new InvalidParameterError(`Invalid pornstar slug: ${slug ?? ''}`);
    }

    const limit = getRouteLimit(ctx, 20);
    const pornstarUrl = `${SITE_URL}/en/pornstar/${slug}`;
    const html = await ofetch<string>(pornstarUrl);
    const { pageTitle, sceneUrls } = extractSceneUrls(html, limit);
    const items = await buildSceneItems(sceneUrls);

    return {
        title: `${pageTitle || slug} - DorcelClub`,
        link: pornstarUrl,
        language: 'en',
        item: items,
    };
}
