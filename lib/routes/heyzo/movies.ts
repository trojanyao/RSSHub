import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { buildMovieItems, extractMovieIds, fetchHeyzoHtml, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: ['/movies', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/heyzo/movies',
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
            source: ['www.heyzo.com/', 'www.heyzo.com/listpages/all_1'],
            target: '/movies',
        },
        {
            source: ['en.heyzo.com/', 'en.heyzo.com/listpages/all_1'],
            target: '/movies',
        },
    ],
    name: 'Latest Movies',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const limit = getLimit(ctx, 20);
    const listUrl = `${SITE_URL}/listpages/all_1`;
    const html = await fetchHeyzoHtml(listUrl);
    const { pageTitle, movieIds } = extractMovieIds(html, limit);
    const items = await buildMovieItems(movieIds);

    return {
        title: pageTitle || 'HEYZO - 新着動画',
        link: listUrl,
        language: 'ja',
        item: items,
    };
}
