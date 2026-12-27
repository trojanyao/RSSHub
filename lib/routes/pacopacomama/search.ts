import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { buildMovieItems, fetchFtsMovies, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/search/:keyword',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/pacopacomama/search/働く地方のお母さん',
    parameters: {
        keyword: 'Search keyword from `www.pacopacomama.com/search/?s=:keyword`',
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
    name: 'Search',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const keyword = ctx.req.param('keyword')?.trim();
    if (!keyword) {
        throw new InvalidParameterError('Missing search keyword.');
    }

    const limit = getLimit(ctx, 20);
    const rows = await fetchFtsMovies(keyword, limit);
    const items = await buildMovieItems(rows.slice(0, limit));

    return {
        title: `パコパコママ | ${keyword}`,
        link: `${SITE_URL}/search/?s=${encodeURIComponent(keyword)}`,
        language: 'ja',
        item: items,
    };
}
