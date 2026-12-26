import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { buildWorkItems, extractWorkUrls, fetchNaturalHighHtml, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: ['/works', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/naturalhigh/works',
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
            source: ['www.naturalhigh.co.jp/', 'www.naturalhigh.co.jp/all'],
            target: '/works',
        },
    ],
    name: 'Latest Works',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const limit = getRouteLimit(ctx, 20);
    const listUrl = `${SITE_URL}/all/`;
    const html = await fetchNaturalHighHtml(listUrl);
    const workUrls = extractWorkUrls(html, limit);
    const items = await buildWorkItems(workUrls);

    return {
        title: 'NATURAL HIGH - 作品一覧',
        link: listUrl,
        language: 'ja',
        item: items,
    };
}
