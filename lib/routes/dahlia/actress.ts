import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildWorkItems, extractWorkUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: '/actress/:slug',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/dahlia/actress/suzume_mino',
    parameters: {
        slug: 'Actress slug from `dahlia-av.jp/actress/:slug/`, e.g. `suzume_mino`',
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
            source: ['dahlia-av.jp/actress/:slug/', 'dahlia-av.jp/actress/:slug'],
            target: '/actress/:slug',
        },
    ],
    name: 'Actress Works',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const slug = ctx.req.param('slug');
    if (!slug || !/^[\w-]+$/.test(slug)) {
        throw new InvalidParameterError(`Invalid actress slug: ${slug ?? ''}`);
    }

    const limit = getRouteLimit(ctx, 20);
    const actressUrl = `${SITE_URL}/actress/${slug}/`;
    const html = await ofetch<string>(actressUrl);
    const { pageTitle, workUrls } = extractWorkUrls(html, limit);
    const items = await buildWorkItems(workUrls);

    return {
        title: pageTitle ? `${pageTitle} - DAHLIA` : `${slug} - DAHLIA`,
        link: actressUrl,
        language: 'ja',
        item: items,
    };
}
