import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import { buildMovieItems, extractMovieIds, fetchEucJpHtml, SITE_URL } from './utils';

export const route: Route = {
    path: ['/movies/:category?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/caribbeancom/movies',
    parameters: {
        category: 'Category list slug from `listpages/{category}1.htm`, defaults to `all` (e.g. `all`, `original`, `creampie`)',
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
            source: ['www.caribbeancom.com/', 'www.caribbeancom.com/listpages/all1.htm'],
            target: '/movies',
        },
    ],
    name: 'Movies',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const category = ctx.req.param('category') ?? 'all';
    if (!/^[\w-]+$/.test(category)) {
        throw new InvalidParameterError(`Invalid Caribbeancom category: ${category}`);
    }

    const limit = getRouteLimit(ctx, 20);
    const listUrl = `${SITE_URL}/listpages/${category}1.htm`;
    const html = await fetchEucJpHtml(listUrl);
    const { pageTitle, movieIds } = extractMovieIds(html, limit);
    const items = await buildMovieItems(movieIds);

    return {
        title: pageTitle || `カリビアンコム - ${category}`,
        link: listUrl,
        language: 'ja',
        item: items,
    };
}
